import type { Cart, CartUpdateAction, CustomLineItem, LineItem, Money, Order } from '@commercetools/platform-sdk';
import type { CustomerSummary } from '@core/clients/commercetools/apis/customer.api.js';
import type { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import type { MerchantClient } from '@core/clients/merchant.client.js';
import { getConfig } from '@core/config/config.js';
import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import {
  ErrorBadGateway,
  ErrorInvalidInput,
  ErrorInvalidOperation,
  ErrorNotFound,
} from '@core/libs/errors/app.error.js';
import { getLogger } from '@core/libs/logger/get-logger.js';
import { convertPunchoutCart } from '@core/services/converters/punchout-cart.converter.js';
import {
  convertCustomLineItemMoneyAction,
  convertExternalPriceAction,
  convertPurchaseOrderCartDraft,
} from '@core/services/converters/purchase-order.converter.js';
import {
  findOrderLine,
  findPurchaseOrderLinesOutsideCart,
  matchLineItemExpectedPrice,
} from '@core/services/helpers/purchase-order.helper.js';
import type {
  Buyer,
  PunchoutCartDraft,
  PunchoutCartResult,
  PunchoutSession,
  PunchoutSessionDraft,
  PunchoutSessionResult,
  PurchaseOrder,
  PurchaseOrderResult,
} from '@core/services/types/punchout.type.js';

export type PunchoutServiceOpts = {
  commercetoolsClient: CommercetoolsClient;
  merchantClient: MerchantClient;
  punchoutGatewayService: PunchoutGatewayService;
};

/**
 * The PunchOut flow, whichever gateway is on the other side.
 */
export class PunchoutService {
  private readonly commercetoolsClient: CommercetoolsClient;
  private readonly merchantClient: MerchantClient;
  private readonly punchoutGatewayService: PunchoutGatewayService;

  constructor(opts: PunchoutServiceOpts) {
    this.commercetoolsClient = opts.commercetoolsClient;
    this.merchantClient = opts.merchantClient;
    this.punchoutGatewayService = opts.punchoutGatewayService;
  }

  /**
   * Finds the buyer's commercetools customer by id or email, keeps the session in the commercetools Session API,
   * where it expires within the hour, and answers the merchant's start URL with the session id.
   *
   * @throws ErrorInvalidInput when the buyer has no id and no email.
   * @throws ErrorNotFound when no customer matches the buyer's id or email.
   */
  async createPunchoutSession(draft: PunchoutSessionDraft): Promise<PunchoutSessionResult> {
    const customer = await this.findCustomer(draft.buyer);

    const session = await this.commercetoolsClient.session.create({
      metadata: { punchout: draft },
      customer: { customerRef: { id: customer.id } },
    });

    getLogger().info({ sessionId: session.id, externalSessionId: draft.externalSessionId }, 'Punchout session created');

    return { startUrl: this.buildStartUrl(session.id) };
  }

  /**
   * Gets the Punchout session
   *
   * @throws ErrorNotFound when the session does not exist.
   * @throws ErrorInvalidOperation when the session has expired, is not a punchout session or has no customer.
   */
  async getPunchoutSession(sessionId: string): Promise<PunchoutSession> {
    const session = await this.commercetoolsClient.session.get(sessionId);

    const draft = session.metadata.punchout;

    const customerId = session.customer?.customerRef.id;

    if (session.state !== 'ACTIVE') {
      throw new ErrorInvalidOperation(`The session is ${session.state}, and only an active session can be used`);
    }

    if (!isPunchoutSessionDraft(draft)) {
      throw new ErrorInvalidOperation('The session is not a punchout session');
    }

    if (!customerId) {
      throw new ErrorInvalidOperation('The punchout session has no customer');
    }

    return convertPunchoutSession(session, draft, customerId);
  }

  /**
   * Reads the buyer's cart, sends it to the gateway and answers where to send the browser. A session transfers
   * one cart: sending it again is refused, so it is never sent twice. The cart is frozen once the gateway has it, so
   * nobody changes it.
   *
   * @param draft the cart id and what the merchant says about its lines.
   * @throws ErrorNotFound when the session or the cart does not exist, or the cart is not the buyer's.
   * @throws ErrorInvalidOperation when the session has expired, is not a punchout session or has no customer, the
   * session already sent a cart, the cart is neither active nor frozen.
   * @throws ErrorBadGateway when the gateway refuses or fails.
   */
  async transferCart(sessionId: string, draft: PunchoutCartDraft): Promise<PunchoutCartResult> {
    const punchoutSession = await this.getPunchoutSession(sessionId);

    const cart = await this.getCartById(draft.id);
    this.validateCart(cart, punchoutSession);

    const punchoutCart = convertPunchoutCart(cart, draft);

    const result = await this.punchoutGatewayService.sendCart(punchoutSession, punchoutCart);

    if (cart.cartState !== 'Frozen') {
      await this.freezeCart(cart);
    }

    await this.saveCartInSession(sessionId, draft.id, result.redirectUrl);

    getLogger().info({ sessionId, cartId: draft.id }, 'Cart transferred to Punchout gateway');

    return result;
  }

  /**
   * Turns an approved purchase order into an order and answers its order number, or its id when it has none.
   * A purchase order delivered again answers the order the first delivery created. The purchase order must come from
   * a transferred cart, and every line of it from a line of that cart. The purchase order wins over that cart: the
   * connector builds a new cart from its lines and adjusts its prices to the purchase order's, unless the original cart
   * is older than its days. The order hook, if any, creates the order from the new cart, else the connector does. The
   * new cart is deleted when the order cannot be created.
   *
   * @throws ErrorInvalidOperation when the purchase order does not come from one transferred cart, has a line that is
   * not one of that cart, or comes from a cart older than its days whose prices have changed.
   * @throws ErrorInvalidInput with the merchant's message when the order hook refuses the order.
   * @throws ErrorBadGateway when the order hook fails.
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  async createPurchaseOrder(order: PurchaseOrder): Promise<PurchaseOrderResult> {
    const logContext = {
      poNumber: order.poNumber,
      externalId: order.externalId,
    };

    getLogger().info({ ...logContext, lines: order.lineItems.length }, 'Purchase order received');

    const existingOrder = await this.commercetoolsClient.order.findByPurchaseOrderNumber(order.poNumber);
    if (existingOrder) {
      getLogger().info({ ...logContext, orderId: existingOrder.id }, 'Purchase order already ordered');
      return { orderId: existingOrder.orderNumber ?? existingOrder.id };
    }

    const originalCart = await this.getOriginalCart(order);
    this.assertLinesBelongToOriginalCart(order, originalCart);

    const cart = await this.commercetoolsClient.cart.create(convertPurchaseOrderCartDraft(order, originalCart));

    getLogger().info(
      { ...logContext, cartId: cart.id, originalCartId: originalCart.id },
      'Purchase order cart created',
    );
    try {
      const adjustedCart = await this.adjustPrices(cart, originalCart, order);

      const hookOrder = await this.callOrderHook(originalCart.id, adjustedCart.id, order);

      const createdOrder = hookOrder ?? (await this.createOrderFromCart(adjustedCart));

      getLogger().info({ ...logContext, cartId: cart.id, orderId: createdOrder.id }, 'Purchase order ordered');

      return { orderId: createdOrder.orderNumber ?? createdOrder.id };
    } catch (error: unknown) {
      await this.deletePurchaseOrderCart(cart.id);

      throw error;
    }
  }

  /**
   * The merchant's start URL with the id of the session the buyer is signed in with.
   */
  private buildStartUrl(sessionId: string): string {
    const startUrl = new URL(getConfig().merchantStartUrl);
    startUrl.searchParams.set('session', sessionId);

    return startUrl.toString();
  }

  /**
   * The commercetools customer the buyer is: the one whose id or key is the buyer's id when it has one, else, or when
   * none has it, the one with the buyer's email.
   *
   * @throws ErrorInvalidInput when the buyer has no id and no email.
   * @throws ErrorNotFound when no customer matches the buyer's id or email.
   */
  private async findCustomer(buyer: Buyer): Promise<CustomerSummary> {
    const { customer: customerApi } = this.commercetoolsClient;

    if (!buyer.id && !buyer.email) {
      throw new ErrorInvalidInput('The buyer has no id and no email to find its customer with');
    }

    const customer =
      (buyer.id ? await customerApi.findByIdOrKey(buyer.id) : undefined) ??
      (buyer.email ? await customerApi.findByEmail(buyer.email) : undefined);

    if (!customer) {
      throw new ErrorNotFound('customer', buyer.id ?? buyer.email ?? '');
    }

    return customer;
  }

  /**
   * The commercetools cart with the id.
   *
   * @throws ErrorNotFound when the cart does not exist.
   */
  private async getCartById(cartId: string): Promise<Cart> {
    return this.commercetoolsClient.cart.get(cartId);
  }

  /**
   * Checks that the cart is the session customer's and can be transferred: the session has not sent a cart yet, and the
   * cart is active, or already frozen.
   *
   * @throws ErrorInvalidOperation when the session already sent this cart or another one, the cart is not the session
   * customer's, or is neither active nor frozen.
   */
  private validateCart(cart: Cart, punchoutSession: PunchoutSession): void {
    if (punchoutSession.cartId === cart.id) {
      throw new ErrorInvalidOperation('The cart was already transferred to the punchout gateway');
    }

    if (punchoutSession.cartId !== undefined) {
      throw new ErrorInvalidOperation('The punchout session has already transferred another cart');
    }

    if (cart.customerId === undefined) {
      throw new ErrorInvalidOperation(`Cart ${cart.id} is not associated to a customer`);
    }

    if (cart.customerId !== punchoutSession.customerId) {
      throw new ErrorInvalidOperation(
        `Cart ${cart.id} belongs to the customer ${cart.customerId} but the session customer is ${punchoutSession.customerId}`,
      );
    }

    if (cart.cartState !== 'Active' && cart.cartState !== 'Frozen') {
      throw new ErrorInvalidOperation(
        `The cart is ${cart.cartState}, and only an active or frozen cart can be transferred`,
      );
    }
  }

  /**
   * Freezes the cart once the gateway has it, so nobody changes it. A failure is logged and not thrown: the cart has
   * already reached the gateway.
   */
  private async freezeCart(cart: Cart): Promise<void> {
    try {
      await this.commercetoolsClient.cart.update({ id: cart.id, version: cart.version }, [{ action: 'freezeCart' }], {
        retryOnConflict: true,
      });
    } catch (error: unknown) {
      getLogger().warn({ cartId: cart.id, error }, 'The transferred cart could not be frozen');
    }
  }

  /**
   * Keeps the transferred cart as the session's cart and the sent transfer in its metadata. A failure is logged and
   * not answered: the cart has already reached the gateway.
   */
  private async saveCartInSession(sessionId: string, cartId: string, redirectUrl: string): Promise<void> {
    try {
      const session = await this.commercetoolsClient.session.get(sessionId);

      const transfer: SentTransfer = {
        cartId,
        status: 'sent',
        redirectUrl,
        sentAt: new Date().toISOString(),
      };

      await this.commercetoolsClient.session.update(sessionId, [
        { action: 'setCart', cartRef: { id: cartId } },
        { action: 'setMetadata', metadata: { ...session.metadata, transfer } },
      ]);
    } catch (error: unknown) {
      getLogger().warn({ sessionId, cartId, error }, 'The transferred cart could not be recorded on the session');
    }
  }

  /**
   * The cart the purchase order comes from, the one the gateway kept the lines of.
   *
   * @throws ErrorInvalidOperation when the purchase order names no transferred cart, or the cart no longer exists.
   */
  private async getOriginalCart(order: PurchaseOrder): Promise<Cart> {
    const { cartId } = order;

    if (!cartId) {
      throw new ErrorInvalidOperation(
        'The purchase order does not come from a transferred cart, as none of its lines carries the id of one',
      );
    }

    const cart = await this.commercetoolsClient.cart.get(cartId).catch((error: unknown) => {
      if (error instanceof ErrorNotFound) {
        throw new ErrorInvalidOperation(`The cart '${cartId}' the purchase order comes from no longer exists`, {
          cause: error,
        });
      }

      throw error;
    });

    return cart;
  }

  /**
   * Checks that every line of the purchase order is a line item or a custom line item of the original cart.
   *
   * @throws ErrorInvalidOperation naming the lines that are not.
   */
  private assertLinesBelongToOriginalCart(order: PurchaseOrder, originalCart: Cart): void {
    const lineNumbers = findPurchaseOrderLinesOutsideCart(order, originalCart).map((line) => line.externalLineNumber);

    if (lineNumbers.length > 0) {
      throw new ErrorInvalidOperation(
        `These purchase order lines are not lines of the cart '${originalCart.id}' the purchase order comes from: ${lineNumbers.join(', ')}`,
      );
    }
  }

  /**
   * Makes the prices of the new cart the purchase order's. Every line item and custom line item whose net unit price is
   * not the one of its purchase order line gets that price, as long as the original cart is not older than its days.
   *
   * @returns the cart as it was received when every price matches, else the cart updated with the purchase order's prices.
   * @throws ErrorInvalidOperation naming the SKUs whose price differs when the original cart is older than its days.
   */
  private async adjustPrices(cart: Cart, originalCart: Cart, order: PurchaseOrder): Promise<Cart> {
    const mismatchedLineItems = new Map<LineItem, Money>();
    const mismatchedCustomLineItems = new Map<CustomLineItem, Money>();

    for (const lineItem of cart.lineItems) {
      const orderLine = findOrderLine(order, lineItem.key);

      if (orderLine?.unitPrice && !matchLineItemExpectedPrice(lineItem, orderLine.unitPrice)) {
        mismatchedLineItems.set(lineItem, orderLine.unitPrice);

        getLogger().info(
          {
            poNumber: order.poNumber,
            cartId: cart.id,
            lineItemId: lineItem.id,
            expectedCents: orderLine.unitPrice.centAmount,
          },
          'Purchase order line item price differs from the cart',
        );
      }
    }

    for (const customLineItem of cart.customLineItems) {
      const orderLine = findOrderLine(order, customLineItem.key);

      if (orderLine?.unitPrice && !matchLineItemExpectedPrice(customLineItem, orderLine.unitPrice)) {
        mismatchedCustomLineItems.set(customLineItem, orderLine.unitPrice);

        getLogger().info(
          {
            poNumber: order.poNumber,
            cartId: cart.id,
            customLineItemId: customLineItem.id,
            expectedCents: orderLine.unitPrice.centAmount,
          },
          'Purchase order custom line item price differs from the cart',
        );
      }
    }

    if (mismatchedLineItems.size === 0 && mismatchedCustomLineItems.size === 0) {
      return cart;
    }

    const maxAgeDays = getPurchaseOrderMaxAgeDays(originalCart) ?? getConfig().purchaseOrderMaxCartAgeDays;

    if (isCartOlderThanMaxDate(originalCart, maxAgeDays)) {
      const skus = [
        ...[...mismatchedLineItems.keys()].map((lineItem) => lineItem.variant.sku ?? lineItem.productId),
        ...[...mismatchedCustomLineItems.keys()].map((customLineItem) => customLineItem.slug),
      ];

      throw new ErrorInvalidOperation(
        `The cart '${originalCart.id}' the purchase order comes from was created more than ${maxAgeDays} days ago and the price of these SKUs differs from the purchase order's: ${skus.join(', ')}`,
      );
    }

    const actions: CartUpdateAction[] = [];

    for (const [lineItem, unitPrice] of mismatchedLineItems) {
      actions.push(convertExternalPriceAction(lineItem, unitPrice));
    }

    for (const [customLineItem, unitPrice] of mismatchedCustomLineItems) {
      actions.push(convertCustomLineItemMoneyAction(customLineItem, unitPrice));
    }

    const adjustedCart = await this.commercetoolsClient.cart.update({ id: cart.id, version: cart.version }, actions);

    getLogger().info({ poNumber: order.poNumber, cartId: cart.id, lines: actions.length }, 'Purchase order prices set');

    return adjustedCart;
  }

  /**
   * Calls the order hook, when it is configured, with the original cart, the new cart and the purchase order. The hook
   * creates the order, and answers it.
   *
   * @returns the commercetools order the merchant created, or undefined when the hook is not configured.
   * @throws ErrorInvalidInput with the merchant's message when the merchant refuses the order.
   * @throws ErrorBadGateway when the merchant fails, or answers something that is not a commercetools order.
   */
  private async callOrderHook(
    originalCartId: string,
    cartId: string,
    order: PurchaseOrder,
  ): Promise<Order | undefined> {
    const { merchantOrderHookUrl } = getConfig();

    if (!merchantOrderHookUrl) {
      return undefined;
    }

    const answer = await this.merchantClient.post<unknown>(merchantOrderHookUrl, {
      originalCartId,
      cartId,
      purchaseOrder: order,
    });

    if (!isOrder(answer)) {
      throw new ErrorBadGateway('The merchant answered something that is not a commercetools order');
    }

    getLogger().info({ poNumber: order.poNumber, cartId, orderId: answer.id }, 'Order hook created the order');

    return answer;
  }

  /**
   * Creates the order from the new cart, at the version it has now.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  private async createOrderFromCart(cart: Cart): Promise<Order> {
    return this.commercetoolsClient.order.createFromCart({ id: cart.id, version: cart.version });
  }

  /**
   * Deletes the new cart of a purchase order that did not become an order. A cart that no longer exists needs nothing.
   * A failure is logged and not thrown, so the caller answers the failure that stopped the order.
   */
  private async deletePurchaseOrderCart(cartId: string): Promise<void> {
    try {
      const cart = await this.commercetoolsClient.cart.get(cartId);

      if (cart.cartState === 'Active') {
        await this.commercetoolsClient.cart.delete({
          id: cart.id,
          version: cart.version,
        });
      }
    } catch (error: unknown) {
      if (error instanceof ErrorNotFound) {
        return;
      }

      getLogger().warn({ cartId, error }, 'The cart built from the purchase order could not be deleted');
    }
  }
}

/**
 * Milliseconds in a day.
 */
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Whether a cart was created more than the given days ago.
 */
const isCartOlderThanMaxDate = (cart: Cart, maxAgeDays: number): boolean =>
  Date.now() - Date.parse(cart.createdAt) > maxAgeDays * MS_PER_DAY;

/**
 * The custom field of a transferred cart that sets how many days its purchase order can come after the cart's creation
 * before a different price refuses it.
 */
const MAX_AGE_FIELD = 'purchaseOrderMaxAgeDays';

/**
 * The number of days the cart's custom field `purchaseOrderMaxAgeDays` gives, so a merchant can set the limit per cart
 * over the connector's default.
 *
 * @param cart the transferred cart, as commercetools returns it.
 * @returns undefined when the cart has no such field or it is not a whole number of at least 1.
 */
const getPurchaseOrderMaxAgeDays = (cart: Cart): number | undefined => {
  const days = cart.custom?.fields[MAX_AGE_FIELD];

  return typeof days === 'number' && Number.isInteger(days) && days >= 1 ? days : undefined;
};

/**
 * Whether the order hook's answer is a commercetools order, which has at least its id.
 */
const isOrder = (answer: unknown): answer is Order =>
  typeof answer === 'object' && answer !== null && 'id' in answer && typeof answer.id === 'string';

/**
 * A cart transfer the gateway accepted, as the session's metadata keeps it.
 */
type SentTransfer = {
  cartId: string;
  status: 'sent';
  redirectUrl: string;
  sentAt: string;
};

/**
 * Whether the metadata of a session is the draft `createPunchoutSession` stored.
 */
const isPunchoutSessionDraft = (value: unknown): value is PunchoutSessionDraft => {
  if (typeof value !== 'object' || value === null || !('externalSessionId' in value)) {
    return false;
  }

  return typeof value.externalSessionId === 'string';
};

/**
 * The punchout session the merchant sees, from the commercetools session and the draft stored in it.
 */
const convertPunchoutSession = (
  session: Session,
  draft: PunchoutSessionDraft,
  customerId: string,
): PunchoutSession => ({
  id: session.id,
  operation: draft.operation,
  customerId,
  cartId: session.activeCart?.cartRef?.id,
  buyer: draft.buyer,
  shippingAddress: draft.shippingAddress,
  externalSessionId: draft.externalSessionId,
  expiresAt: session.expiryAt,
});
