import type { Cart } from '@commercetools/platform-sdk';
import type { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import type { MerchantClient } from '@core/clients/merchant.client.js';
import type { CoreConfig } from '@core/config/config.js';
import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import {
  ErrorBadGateway,
  ErrorInvalidInput,
  ErrorInvalidOperation,
  ErrorNotFound,
  ErrorPunchoutRefused,
} from '@core/libs/errors/app.error.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { convertCartTransfer } from '@core/services/converters/cart-transfer.converter.js';
import { convertExternalLineIdToCartLine } from '@core/services/converters/external-line-id.converter.js';
import {
  convertExternalPriceActions,
  convertPurchaseOrderCartDraft,
  findChangedPriceSkus,
} from '@core/services/converters/purchase-order.converter.js';
import { readCartFields } from '@core/services/readers/cart-fields.reader.js';
import { readPurchaseOrderMaxAgeDays } from '@core/services/readers/purchase-order-max-age.reader.js';
import type {
  CartTransfer,
  CartTransferLineRequest,
  CartTransferRequest,
  PunchoutSession,
  PunchoutSessionDraft,
  PurchaseOrder,
} from '@core/services/types/punchout.type.js';

export type PunchoutServiceDependencies = {
  config: CoreConfig;
  commercetoolsClient: CommercetoolsClient;
  merchantClient: MerchantClient;
  punchoutGatewayService: PunchoutGatewayService;
  logger: Logger;
};

/**
 * The PunchOut flow: the three steps of the README, whichever gateway is on the other side. The gateway's routes call
 * `createPunchoutSession` and `createPurchaseOrder`; the punchout session routes call the rest.
 */
export class PunchoutService {
  protected readonly dependencies: PunchoutServiceDependencies;

  /**
   * @param dependencies the systems the flow talks to.
   */
  constructor(dependencies: PunchoutServiceDependencies) {
    this.dependencies = dependencies;
  }

  /**
   * Step 1: finds the buyer's commercetools customer by email, keeps the session in the commercetools Session API,
   * where it expires within the hour, and answers the merchant's start URL with the session id.
   *
   * @throws ErrorPunchoutRefused when the buyer has no email or no customer has it.
   */
  async createPunchoutSession(draft: PunchoutSessionDraft): Promise<{ startUrl: string }> {
    const { commercetoolsClient, config, logger } = this.dependencies;

    const customerId = await this.findBuyerCustomerId(draft);

    const session = await commercetoolsClient.session.create({
      metadata: { punchout: draft },
      customer: { customerRef: { id: customerId } },
    });

    const startUrl = new URL(config.merchantStartUrl);
    startUrl.searchParams.set('session', session.id);

    logger.info({ sessionId: session.id, externalSessionId: draft.externalSessionId }, 'Punchout session created');

    return { startUrl: startUrl.toString() };
  }

  /**
   * The id of the commercetools customer whose email the buyer has.
   *
   * @throws ErrorPunchoutRefused when the buyer has no email or no customer has it.
   */
  private async findBuyerCustomerId(draft: PunchoutSessionDraft): Promise<string> {
    const email = draft.buyer.email;

    if (!email) {
      throw new ErrorPunchoutRefused('The buyer has no email to sign in with', this.errorUrl('missing_buyer_email'));
    }

    const customer = await this.dependencies.commercetoolsClient.customer.findByEmail(email);

    if (!customer) {
      throw new ErrorPunchoutRefused('The buyer is not a customer of the merchant', this.errorUrl('unknown_buyer'), {
        privateFields: { externalSessionId: draft.externalSessionId },
      });
    }

    return customer.id;
  }

  /**
   * The merchant's error page for one kind of refusal, such as `unknown_buyer`.
   */
  private errorUrl(errorType: string): string {
    const errorUrl = new URL(this.dependencies.config.merchantErrorUrl);
    errorUrl.searchParams.set('error', errorType);

    return errorUrl.toString();
  }

  /**
   * Step 1, merchant side: the session the start URL names, for the merchant site to sign the buyer in.
   *
   * @throws ErrorNotFound when the session does not exist, has expired or is not a punchout session.
   */
  async getPunchoutSession(sessionId: string): Promise<PunchoutSession> {
    const { punchoutSession } = await this.readPunchoutSession(sessionId);

    return punchoutSession;
  }

  /**
   * The commercetools session behind a punchout session, and the punchout session the merchant sees.
   *
   * @throws ErrorNotFound when the session does not exist, has expired or is not a punchout session.
   */
  private async readPunchoutSession(
    sessionId: string,
  ): Promise<{ session: Session; punchoutSession: PunchoutSession }> {
    const session = await this.dependencies.commercetoolsClient.session.get(sessionId);
    const draft = session.metadata.punchout;

    const customerId = session.customer?.customerRef.id;

    if (session.state !== 'ACTIVE' || !isPunchoutSessionDraft(draft) || !customerId) {
      throw new ErrorNotFound('punchout session', sessionId);
    }

    return { session, punchoutSession: convertPunchoutSession(session, draft, customerId) };
  }

  /**
   * Step 2: reads the buyer's cart, sends it to the gateway and answers where to send the browser. A session transfers
   * one cart: sending the same cart again answers the same redirect URL without sending it twice.
   *
   * @param sessionId the punchout session.
   * @param request the cart id and what the merchant says about its lines, shipping and tax.
   * @throws ErrorNotFound when the session or the cart does not exist, or the cart is not the buyer's.
   * @throws ErrorInvalidOperation when the session already sent another cart, the cart is no longer active or a line has
   * no classification.
   * @throws ErrorInvalidInput when the request names a line the cart does not have.
   */
  async createCartTransfer(sessionId: string, request: CartTransferRequest): Promise<{ redirectUrl: string }> {
    const { logger, punchoutGatewayService } = this.dependencies;

    const { session, punchoutSession } = await this.readPunchoutSession(sessionId);
    const sentTransfer = readSentTransfer(session);

    if (sentTransfer?.cartId === request.cartId) {
      logger.info({ sessionId, cartId: request.cartId }, 'Cart already transferred');

      return { redirectUrl: sentTransfer.redirectUrl };
    }

    if (sentTransfer) {
      throw new ErrorInvalidOperation('The punchout session has already transferred another cart');
    }

    const cart = await this.readBuyerCart(request, punchoutSession.customerId);
    const transfer = this.buildCartTransfer(cart, request);

    const answer = await punchoutGatewayService.sendCartTransfer(punchoutSession, transfer);

    await this.recordSentTransfer(sessionId, request.cartId, answer.redirectUrl);

    logger.info({ sessionId, cartId: request.cartId, lines: transfer.lines.length }, 'Cart transferred');

    return answer;
  }

  /**
   * The cart the request names, when it is the buyer's, still active, and has every line the request names.
   *
   * @throws ErrorNotFound when the cart does not exist or is not the buyer's, without telling the two apart.
   * @throws ErrorInvalidOperation when the cart is no longer active.
   * @throws ErrorInvalidInput when the request names a line the cart does not have.
   */
  private async readBuyerCart(request: CartTransferRequest, customerId: string): Promise<Cart> {
    const cart = await this.dependencies.commercetoolsClient.cart.get(request.cartId);

    if (cart.customerId !== customerId) {
      throw new ErrorNotFound('cart', request.cartId);
    }

    if (cart.cartState !== 'Active') {
      throw new ErrorInvalidOperation(`The cart is ${cart.cartState}, and only an active cart can be transferred`);
    }

    const unknownLineItems = findUnknownLines(request.lineItems, cart.lineItems);
    const unknownCustomLineItems = findUnknownLines(request.customLineItems, cart.customLineItems);

    if (unknownLineItems.length > 0 || unknownCustomLineItems.length > 0) {
      throw new ErrorInvalidInput('The request names lines the cart does not have', {
        fields: { lineItems: unknownLineItems, customLineItems: unknownCustomLineItems },
      });
    }

    return cart;
  }

  /**
   * The cart transfer, with each line described by the request, else by what the cart holds in the places
   * `readCartFields` reads, in the locale its name resolves to.
   *
   * @throws ErrorInvalidOperation naming every line that has no classification, which the gateway requires.
   */
  private buildCartTransfer(cart: Cart, request: CartTransferRequest): CartTransfer {
    const fieldValues = readCartFields(cart);
    const transfer = convertCartTransfer(cart, request, { fieldValues });

    const lineNames = [
      ...cart.lineItems.map((lineItem) => `line item ${lineItem.id}`),
      ...cart.customLineItems.map((customLineItem) => `custom line item ${customLineItem.id}`),
    ];
    const unclassified = transfer.lines
      .map((line, index) => ({ line, name: lineNames[index] }))
      .filter(({ line }) => !line.classification)
      .map(({ line, name }) => `${line.sku} (${name})`);

    if (unclassified.length > 0) {
      throw new ErrorInvalidOperation(
        `Every line needs a classification, and these have none: ${unclassified.join(', ')}`,
      );
    }

    return transfer;
  }

  /**
   * Keeps the transferred cart as the session's cart and the sent transfer in its metadata, so a repeated request
   * answers the same redirect URL. A failure is logged and not answered: the cart has already reached the gateway.
   */
  private async recordSentTransfer(sessionId: string, cartId: string, redirectUrl: string): Promise<void> {
    const { commercetoolsClient, logger } = this.dependencies;

    try {
      const session = await commercetoolsClient.session.get(sessionId);
      const transfer: SentTransfer = { cartId, status: 'sent', redirectUrl, sentAt: new Date().toISOString() };

      await commercetoolsClient.session.update(sessionId, [
        { action: 'setCart', cartRef: { id: cartId } },
        { action: 'setMetadata', metadata: { ...session.metadata, transfer } },
      ]);
    } catch (cause: unknown) {
      logger.warn({ sessionId, cartId, cause }, 'The transferred cart could not be recorded on the session');
    }
  }

  /**
   * Step 3: turns an approved purchase order into an order and answers its order number, or its id when it has none.
   * A purchase order delivered again answers the order the first delivery created. The purchase order must come from
   * a transferred cart, and a cart older than its days passes only if the price of every product is the one it was
   * transferred with. The purchase order wins over that cart: the connector builds a new cart from its lines, at its
   * prices, and creates the order from it after the order hook, if any. The new cart is deleted when the order cannot be
   * created.
   *
   * @throws ErrorInvalidOperation when the purchase order does not come from one transferred cart, names a SKU that is
   * not a published product, or comes from a cart older than its days whose prices have changed.
   * @throws ErrorInvalidInput with the merchant's message when the order hook refuses the order.
   * @throws ErrorBadGateway when the order hook fails.
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  async createPurchaseOrder(order: PurchaseOrder): Promise<{ orderId: string }> {
    const { commercetoolsClient, logger } = this.dependencies;

    const logContext = { poNumber: order.poNumber, externalId: order.externalId };
    logger.info({ ...logContext, lines: order.lines.length }, 'Purchase order received');

    const existingOrder = await commercetoolsClient.order.findByPurchaseOrderNumber(order.poNumber);

    if (existingOrder) {
      logger.info({ ...logContext, orderId: existingOrder.id }, 'Purchase order already ordered');

      return { orderId: existingOrder.orderNumber ?? existingOrder.id };
    }

    const originalCart = await this.readOriginalCart(order);
    await this.checkPurchaseOrderSkus(order);

    const cart = await commercetoolsClient.cart.create(convertPurchaseOrderCartDraft(order, originalCart));
    logger.info({ ...logContext, cartId: cart.id, originalCartId: originalCart.id }, 'Purchase order cart created');

    try {
      this.checkStalePrices(originalCart, cart, order);
      await this.setPurchaseOrderPrices(cart, order);

      const orderNumber = await this.callOrderHook(cart.id, order);
      const cartToOrder = await this.readPurchaseOrderCart(cart.id);
      const createdOrder = await commercetoolsClient.order.createFromCart(
        { id: cartToOrder.id, version: cartToOrder.version },
        orderNumber,
      );

      logger.info({ ...logContext, cartId: cart.id, orderId: createdOrder.id }, 'Purchase order ordered');

      return { orderId: createdOrder.orderNumber ?? createdOrder.id };
    } catch (error: unknown) {
      await this.deletePurchaseOrderCart(cart.id);

      throw error;
    }
  }

  /**
   * The cart the purchase order comes from, found by the external line ids its lines carry.
   *
   * @throws ErrorInvalidOperation when no line carries the line id of a transferred cart, the lines come from
   * different carts, or the cart no longer exists.
   */
  private async readOriginalCart(order: PurchaseOrder): Promise<Cart> {
    const { commercetoolsClient } = this.dependencies;

    const cartIds = findOriginalCartIds(order);

    if (cartIds.length === 0) {
      throw new ErrorInvalidOperation(
        'The purchase order does not come from a transferred cart, as none of its lines carries a line id of one',
      );
    }

    if (cartIds.length > 1) {
      throw new ErrorInvalidOperation('The purchase order lines come from different carts');
    }

    const [cartId = ''] = cartIds;
    const cart = await commercetoolsClient.cart.get(cartId).catch((cause: unknown) => {
      if (cause instanceof ErrorNotFound) {
        throw new ErrorInvalidOperation(`The cart '${cartId}' the purchase order comes from no longer exists`, {
          cause,
        });
      }

      throw cause;
    });

    return cart;
  }

  /**
   * Refuses a purchase order whose original cart is older than its days, when the price of any product has changed
   * since. The days are the cart's custom field `purchaseOrderMaxAgeDays`, else the configured default. A cart that is
   * not older, or whose prices are the same, passes.
   *
   * @throws ErrorInvalidOperation naming the SKUs whose price has changed.
   */
  private checkStalePrices(originalCart: Cart, cart: Cart, order: PurchaseOrder): void {
    const { config } = this.dependencies;

    const maxAgeDays = readPurchaseOrderMaxAgeDays(originalCart) ?? config.purchaseOrderMaxCartAgeDays;

    if (Date.now() - Date.parse(originalCart.createdAt) <= maxAgeDays * MS_PER_DAY) {
      return;
    }

    const changedSkus = findChangedPriceSkus(originalCart, cart, order);

    if (changedSkus.length > 0) {
      throw new ErrorInvalidOperation(
        `The cart '${originalCart.id}' the purchase order comes from was created more than ${maxAgeDays} days ago and the price of these SKUs has changed since: ${changedSkus.join(', ')}`,
      );
    }
  }

  /**
   * Checks that every line of the purchase order names the SKU of a published product.
   *
   * @throws ErrorInvalidOperation naming the lines without a SKU, or the SKUs no published product has.
   */
  private async checkPurchaseOrderSkus(order: PurchaseOrder): Promise<void> {
    const linesWithoutSku = order.lines.filter((line) => !line.sku).map((line) => line.lineNumber);

    if (linesWithoutSku.length > 0) {
      throw new ErrorInvalidOperation(`These purchase order lines have no SKU: ${linesWithoutSku.join(', ')}`);
    }

    const skus = [...new Set(order.lines.map((line) => line.sku ?? ''))];
    const publishedSkus = await this.dependencies.commercetoolsClient.product.findPublishedSkus(skus);
    const unknownSkus = skus.filter((sku) => !publishedSkus.includes(sku));

    if (unknownSkus.length > 0) {
      throw new ErrorInvalidOperation(
        `These purchase order SKUs are not published products: ${unknownSkus.join(', ')}`,
      );
    }
  }

  /**
   * Gives every line item of the new cart the unit price of its purchase order line, as an external price, where
   * commercetools priced it differently.
   */
  private async setPurchaseOrderPrices(cart: Cart, order: PurchaseOrder): Promise<void> {
    const { commercetoolsClient, logger } = this.dependencies;

    const actions = convertExternalPriceActions(cart, order);

    if (actions.length === 0) {
      return;
    }

    await commercetoolsClient.cart.update({ id: cart.id, version: cart.version }, actions);

    logger.info({ poNumber: order.poNumber, cartId: cart.id, lines: actions.length }, 'Purchase order prices set');
  }

  /**
   * Calls the order hook, when it is configured, and answers the order number the merchant gives, if any.
   *
   * @throws ErrorInvalidInput with the merchant's message when the merchant refuses the order.
   * @throws ErrorBadGateway when the merchant fails, or answers an order number that is not a text.
   */
  private async callOrderHook(cartId: string, order: PurchaseOrder): Promise<string | undefined> {
    const { config, merchantClient, logger } = this.dependencies;

    if (!config.merchantOrderUrl) {
      return undefined;
    }

    const answer = await merchantClient.post<unknown>(config.merchantOrderUrl, { cartId, purchaseOrder: order });
    const orderNumber = readOrderNumber(answer);

    logger.info({ poNumber: order.poNumber, cartId, orderNumber }, 'Order hook accepted the purchase order');

    return orderNumber;
  }

  /**
   * The new cart as it is now, with any change the merchant made in the order hook.
   *
   * @throws ErrorInvalidOperation when the cart no longer exists.
   */
  private async readPurchaseOrderCart(cartId: string): Promise<Cart> {
    return this.dependencies.commercetoolsClient.cart.get(cartId).catch((cause: unknown) => {
      if (cause instanceof ErrorNotFound) {
        throw new ErrorInvalidOperation(`The cart '${cartId}' built from the purchase order no longer exists`, {
          cause,
        });
      }

      throw cause;
    });
  }

  /**
   * Deletes the new cart of a purchase order that did not become an order. A cart that no longer exists needs nothing.
   * A failure is logged and not thrown, so the caller answers the failure that stopped the order.
   */
  private async deletePurchaseOrderCart(cartId: string): Promise<void> {
    const { commercetoolsClient, logger } = this.dependencies;

    try {
      const cart = await commercetoolsClient.cart.get(cartId);

      if (cart.cartState === 'Active') {
        await commercetoolsClient.cart.delete({ id: cart.id, version: cart.version });
      }
    } catch (cause: unknown) {
      if (cause instanceof ErrorNotFound) {
        return;
      }

      logger.warn({ cartId, cause }, 'The cart built from the purchase order could not be deleted');
    }
  }
}

/**
 * Milliseconds in a day.
 */
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The ids of the carts the purchase order lines come from, read from their external line ids. Lines without one, or
 * with an id the connector did not build, are left out.
 */
const findOriginalCartIds = (order: PurchaseOrder): string[] => {
  const cartIds = order.lines.map((line) =>
    line.lineId ? convertExternalLineIdToCartLine(line.lineId)?.cartId : undefined,
  );

  return [...new Set(cartIds.filter((cartId) => cartId !== undefined))];
};

/**
 * The order number in the order hook's answer, if it gives one.
 *
 * @throws ErrorBadGateway when the order number is not a text.
 */
const readOrderNumber = (answer: unknown): string | undefined => {
  if (typeof answer !== 'object' || answer === null || !('orderNumber' in answer)) {
    return undefined;
  }

  const orderNumber = answer.orderNumber;

  if (orderNumber === undefined || orderNumber === null || orderNumber === '') {
    return undefined;
  }

  if (typeof orderNumber !== 'string') {
    throw new ErrorBadGateway('The merchant answered an order number that is not a text');
  }

  return orderNumber;
};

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
 * The transfer the session already sent, if any.
 */
const readSentTransfer = (session: Session): SentTransfer | undefined => {
  const transfer = session.metadata.transfer;

  if (typeof transfer !== 'object' || transfer === null) {
    return undefined;
  }

  if (!('status' in transfer) || !('cartId' in transfer) || !('redirectUrl' in transfer) || !('sentAt' in transfer)) {
    return undefined;
  }

  const { status, cartId, redirectUrl, sentAt } = transfer;

  if (
    status !== 'sent' ||
    typeof cartId !== 'string' ||
    typeof redirectUrl !== 'string' ||
    typeof sentAt !== 'string'
  ) {
    return undefined;
  }

  return { status, cartId, redirectUrl, sentAt };
};

/**
 * The ids of the requested lines that are not lines of the cart.
 */
const findUnknownLines = (requests: CartTransferLineRequest[] = [], lines: { id: string }[]): string[] =>
  requests.filter((request) => !lines.some((line) => line.id === request.id)).map((request) => request.id);

/**
 * Whether the metadata of a session is the draft `createPunchoutSession` stored.
 */
const isPunchoutSessionDraft = (value: unknown): value is PunchoutSessionDraft => {
  if (typeof value !== 'object' || value === null || !('returnUrl' in value) || !('externalSessionId' in value)) {
    return false;
  }

  return typeof value.returnUrl === 'string' && typeof value.externalSessionId === 'string';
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
  buyer: draft.buyer,
  shipTo: draft.shipTo,
  returnUrl: draft.returnUrl,
  externalSessionId: draft.externalSessionId,
  expiresAt: session.expiryAt,
});
