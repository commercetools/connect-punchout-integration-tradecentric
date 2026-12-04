import type { Cart, CartUpdateAction, Customer, Order } from '@commercetools/platform-sdk';
import type { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import { MerchantRefusalError } from '@core/clients/errors/merchant-refusal.error.js';
import type { MerchantClient } from '@core/clients/merchant.client.js';
import { getConfig } from '@core/config/config.js';
import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import {
  ErrorGeneral,
  ErrorInvalidInput,
  ErrorInvalidOperation,
  ErrorInvalidPunchoutSession,
  ErrorNotFound,
} from '@core/libs/errors/app.error.js';
import { getLogger } from '@core/libs/logger/get-logger.js';
import { maskEmail } from '@core/libs/logger/redact.js';
import { convertOrderHookRequest } from '@core/services/converters/order-hook.converter.js';
import { convertPunchoutCart } from '@core/services/converters/punchout-cart.converter.js';
import {
  convertCustomLineItemMoneyAction,
  convertExternalPriceAction,
  convertPurchaseOrderCartDraft,
  convertPurchaseOrderCustomFields,
} from '@core/services/converters/purchase-order.converter.js';
import { detectPurchaseOrderIssues, findPriceMismatches } from '@core/services/helpers/purchase-order.helper.js';
import type {
  OrderHookRequest,
  PunchoutCartDraft,
  PunchoutCartResult,
  PunchoutCustomerDraft,
  PunchoutSession,
  PunchoutSessionDraft,
  PunchoutSessionResult,
  PurchaseOrder,
  PurchaseOrderIssue,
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
   * Finds the commercetools customer by external id or email, or asks the customer hook for it when none matches,
   * keeps the session in the commercetools Session API, where it expires after six hours, and answers the merchant's
   * start URL with the session id.
   *
   * @throws ErrorInvalidInput when the customer has no external id and no email.
   * @throws ErrorNotFound when no commercetools customer matches and the customer hook is not configured or responds
   * without a customer id.
   * @throws ErrorInvalidOperation when the customer hook refuses the customer.
   * @throws ErrorBadGateway when the customer hook fails.
   */
  async createPunchoutSession(draft: PunchoutSessionDraft): Promise<PunchoutSessionResult> {
    const customerId = await this.resolveCustomerId(draft.customer);

    const session = await this.commercetoolsClient.session.create({
      metadata: { punchout: draft },
      expiresInSeconds: SESSION_EXPIRES_IN_SECONDS,
      customer: { customerRef: { id: customerId } },
    });

    getLogger().info({ sessionId: session.id, externalSessionId: draft.externalSessionId }, 'Punchout session created');

    return { startUrl: this.buildStartUrl(session.id) };
  }

  /**
   * Gets the Punchout session
   *
   * @throws ErrorNotFound when the session does not exist.
   * @throws ErrorInvalidPunchoutSession when the session is not active, is not a punchout session or has no customer.
   */
  async getPunchoutSession(sessionId: string): Promise<PunchoutSession> {
    const session = await this.commercetoolsClient.session.get(sessionId);

    const draft = session.metadata.punchout;

    const customerId = session.customer?.customerRef.id;

    if (session.state !== 'ACTIVE') {
      throw new ErrorInvalidPunchoutSession(`The session is ${session.state}, and only an active session can be used`);
    }

    if (!isPunchoutSessionDraft(draft)) {
      throw new ErrorInvalidPunchoutSession('The session is not a punchout session');
    }

    if (!customerId) {
      throw new ErrorInvalidPunchoutSession('The punchout session has no customer');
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
   * @throws ErrorInvalidPunchoutSession when the session is not active, is not a punchout session or has no customer.
   * @throws ErrorInvalidOperation when the session already sent a cart, the cart is neither active nor frozen.
   * @throws AppError when the gateway refuses the cart, with the code the gateway gives it.
   * @throws ErrorBadGateway when the gateway cannot be reached.
   * @throws ErrorGeneral when the gateway fails.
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
   * a transferred cart. The connector builds a new cart from its lines and detects its issues: a price, a quantity, a
   * line the purchase order removed or added, and a missing shipping address or method. The order hook, if any,
   * receives them and creates the order. Without it, the connector refuses the purchase order for any issue the
   * configuration does not accept. The prices of the new cart become the purchase order's, unless the original cart is
   * older than its days. The new cart is deleted when the order cannot be created.
   *
   * @throws ErrorInvalidOperation when the purchase order does not come from one transferred cart, comes from a cart
   * older than its days whose prices have changed, or has an issue the connector does not accept without an order
   * hook.
   * @throws ErrorInvalidInput when the order hook refuses the order.
   * @throws ErrorBadGateway when the order hook fails.
   * @throws ErrorGeneral when the order hook answers something that is not a commercetools order.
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

    const custom = convertPurchaseOrderCustomFields(order, getConfig().orderCustomTypeKey);

    const cart = await this.commercetoolsClient.cart.create(convertPurchaseOrderCartDraft(order, originalCart, custom));

    getLogger().info(
      { ...logContext, cartId: cart.id, originalCartId: originalCart.id },
      'Purchase order cart created',
    );
    try {
      const issues = detectPurchaseOrderIssues(order, originalCart, cart);

      if (issues.length > 0) {
        getLogger().info(
          { ...logContext, cartId: cart.id, issues: issues.map(({ code }) => code) },
          'Purchase order issues detected',
        );
      }

      const { merchantOrderHookUrl } = getConfig();

      if (!merchantOrderHookUrl) {
        this.assertIssuesAccepted(issues);
      }

      const adjustedCart = await this.adjustPrices(cart, originalCart, order);

      const createdOrder = merchantOrderHookUrl
        ? await this.callOrderHook(
            merchantOrderHookUrl,
            convertOrderHookRequest(originalCart, adjustedCart, issues, order),
          )
        : await this.createOrderFromCart(adjustedCart);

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
   * The commercetools customer of the session: the one the connector finds, else the one the customer hook picks.
   *
   * @throws ErrorInvalidInput when the customer has no external id and no email.
   * @throws ErrorNotFound when no commercetools customer matches and the customer hook is not configured or responds
   * without a customer id.
   * @throws ErrorInvalidOperation when the customer hook refuses the customer.
   * @throws ErrorBadGateway when the customer hook fails.
   */
  private async resolveCustomerId(customer: PunchoutCustomerDraft): Promise<string> {
    const foundCustomer = await this.findCustomer(customer);
    if (foundCustomer) {
      return foundCustomer.id;
    }

    const pickedCustomerId = await this.callCustomerHook(customer);
    if (!pickedCustomerId) {
      throw new ErrorNotFound('customer', customer.externalId ?? 'unknown');
    }

    return pickedCustomerId;
  }

  /**
   * The commercetools customer whose id or key is the customer's external id when it has one, else, or when none has
   * it, the one with the customer's email.
   *
   * @returns undefined when no commercetools customer matches.
   * @throws ErrorInvalidInput when the customer has no external id and no email.
   */
  private async findCustomer(customer: PunchoutCustomerDraft): Promise<Customer | undefined> {
    const { customer: customerApi } = this.commercetoolsClient;
    const { externalId, email } = customer;

    if (!externalId && !email) {
      throw new ErrorInvalidInput('The customer has no external id and no email to find it with');
    }

    if (externalId) {
      const customerByIdOrKey = await customerApi.findByIdOrKey(externalId);
      if (customerByIdOrKey) {
        return customerByIdOrKey;
      }
    }

    if (email) {
      return customerApi.findByEmail(email);
    }

    return undefined;
  }

  /**
   * Calls the customer hook, when it is configured, with the customer the connector could not find. The hook picks or
   * creates the commercetools customer, and responds with it, or at least its id. Of a refusal only the status, code and
   * message are logged; of a response without a customer id, nothing, since it can carry the customer's name, addresses
   * and phone. Neither is answered to the caller.
   *
   * @returns the id of the commercetools customer the merchant picked, or undefined when the hook is not configured or
   * responds without a customer id.
   * @throws ErrorInvalidOperation when the merchant refuses the customer with a 4xx.
   * @throws ErrorBadGateway when the merchant fails.
   */
  private async callCustomerHook(customer: PunchoutCustomerDraft): Promise<string | undefined> {
    const { merchantCustomerHookUrl } = getConfig();

    if (!merchantCustomerHookUrl) {
      return undefined;
    }

    const startedAt = Date.now();

    getLogger().info(
      { externalId: customer.externalId, email: customer.email ? maskEmail(customer.email) : undefined },
      'Calling the customer hook',
    );

    const merchantCustomer = await this.merchantClient
      .post<Customer>(merchantCustomerHookUrl, { customer })
      .catch((error: unknown) => {
        const durationMs = Date.now() - startedAt;

        if (error instanceof MerchantRefusalError) {
          getLogger().warn(
            { durationMs, status: error.status, refusal: error.summary },
            'The customer hook refused the customer',
          );

          throw new ErrorInvalidOperation('The merchant refused the customer', { cause: error });
        }

        getLogger().warn({ durationMs, error }, 'The customer hook failed');

        throw error;
      });

    const durationMs = Date.now() - startedAt;

    if (typeof merchantCustomer?.id !== 'string') {
      getLogger().warn({ durationMs }, 'The customer hook responded without a customer id');

      return undefined;
    }

    getLogger().info({ customerId: merchantCustomer.id, durationMs }, 'Customer hook picked the customer');

    return merchantCustomer.id;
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

    if (cart.customerId !== punchoutSession.customer.id) {
      throw new ErrorInvalidOperation(
        `Cart ${cart.id} belongs to the customer ${cart.customerId} but the session customer is ${punchoutSession.customer.id}`,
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
   * Checks that the connector accepts every issue of a purchase order it orders without an order hook, which are the
   * ones the configuration lists.
   *
   * @throws ErrorInvalidOperation naming the issues it does not accept.
   */
  private assertIssuesAccepted(issues: PurchaseOrderIssue[]): void {
    const { purchaseOrderAcceptedIssues } = getConfig();

    const refusedIssues = issues.filter(({ code }) => !purchaseOrderAcceptedIssues.includes(code));

    if (refusedIssues.length > 0) {
      throw new ErrorInvalidOperation(
        `The purchase order has issues the connector does not accept: ${refusedIssues.map(describeIssue).join('; ')}`,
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
    const { lineItems: mismatchedLineItems, customLineItems: mismatchedCustomLineItems } = findPriceMismatches(
      order,
      cart,
    );

    for (const [lineItem, unitPrice] of mismatchedLineItems) {
      getLogger().info(
        {
          poNumber: order.poNumber,
          cartId: cart.id,
          lineItemId: lineItem.id,
          expectedCents: unitPrice.centAmount,
        },
        'Purchase order line item price differs from the cart',
      );
    }

    for (const [customLineItem, unitPrice] of mismatchedCustomLineItems) {
      getLogger().info(
        {
          poNumber: order.poNumber,
          cartId: cart.id,
          customLineItemId: customLineItem.id,
          expectedCents: unitPrice.centAmount,
        },
        'Purchase order custom line item price differs from the cart',
      );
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
   * Calls the order hook with the request. The hook decides on the issues the request carries, creates the order, and
   * answers it.
   *
   * @param url the order hook URL.
   * @returns the commercetools order the merchant created.
   * @throws ErrorInvalidInput when the merchant refuses the order with a 4xx. Only the code and message of the merchant's
   * response are logged, and nothing of it is answered to the caller.
   * @throws ErrorBadGateway when the merchant fails.
   * @throws ErrorGeneral when the merchant answers something that is not a commercetools order, so the order may not
   * exist. The answer is neither logged, since it can carry the buyer's addresses, nor passed on.
   */
  private async callOrderHook(url: string, request: OrderHookRequest): Promise<Order> {
    const startedAt = Date.now();

    getLogger().info({ poNumber: request.purchaseOrder.poNumber, cartId: request.cartId }, 'Calling the order hook');

    const merchantOrder = await this.merchantClient.post<Order>(url, request).catch((error: unknown) => {
      const durationMs = Date.now() - startedAt;

      if (error instanceof MerchantRefusalError) {
        getLogger().warn(
          { durationMs, status: error.status, refusal: error.summary },
          'The order hook refused the purchase order',
        );

        throw new ErrorInvalidInput('The merchant refused the purchase order', { cause: error });
      }

      getLogger().warn({ durationMs, error }, 'The order hook failed');

      throw error;
    });

    const durationMs = Date.now() - startedAt;

    if (!isOrder(merchantOrder)) {
      getLogger().warn(
        { poNumber: request.purchaseOrder.poNumber, cartId: request.cartId, durationMs },
        'The order hook answered something that is not a commercetools order',
      );

      throw new ErrorGeneral('The order could not be created');
    }

    getLogger().info({ orderId: merchantOrder.id, durationMs }, 'Order hook created the order');

    return merchantOrder;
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
 * An issue as a text for an error: its code and the lines it is about, such as `lineItemAdded (lines 2, 3)`.
 */
const describeIssue = ({ code, lineItemIds, externalLineNumbers }: PurchaseOrderIssue): string => {
  if (externalLineNumbers) {
    return `${code} (purchase order lines ${externalLineNumbers.join(', ')})`;
  }

  return lineItemIds ? `${code} (cart lines ${lineItemIds.join(', ')})` : code;
};

/**
 * How long a PunchOut session lasts in the Session API: six hours.
 */
const SESSION_EXPIRES_IN_SECONDS = 6 * 60 * 60;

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
 * Whether what the order hook answered is a commercetools order, which has at least its id. The merchant is another
 * system, so its answer is checked even though the call is typed.
 */
const isOrder = (value: unknown): value is Order =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string';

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
  customer: { ...draft.customer, id: customerId },
  cartId: session.activeCart?.cartRef?.id,
  shippingAddress: draft.shippingAddress,
  externalSessionId: draft.externalSessionId,
  expiresAt: session.expiryAt,
});
