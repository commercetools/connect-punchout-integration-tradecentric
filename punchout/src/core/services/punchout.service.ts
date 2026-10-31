import type { Cart } from '@commercetools/platform-sdk';
import type { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import type { MerchantClient } from '@core/clients/merchant.client.js';
import type { CoreConfig } from '@core/config/config.js';
import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import {
  ErrorInvalidInput,
  ErrorInvalidOperation,
  ErrorNotFound,
  ErrorNotImplemented,
  ErrorPunchoutRefused,
} from '@core/libs/errors/app.error.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { convertCartTransfer } from '@core/services/converters/cart-transfer.converter.js';
import { readCartFields } from '@core/services/readers/cart-fields.reader.js';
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
    const transfer = await this.buildCartTransfer(cart, request);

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
   * The cart transfer, with each line described by the request, else by what the field mapping finds in the cart, in
   * the locale its name resolves to.
   *
   * @throws ErrorInvalidOperation naming every line that has no classification, which the gateway requires.
   */
  private async buildCartTransfer(cart: Cart, request: CartTransferRequest): Promise<CartTransfer> {
    const { config, logger } = this.dependencies;

    const fieldValues = await readCartFields(cart, config.cartFieldMapping, logger);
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
   * Step 3: hands an approved purchase order to the merchant and answers the merchant's order id.
   */
  async createPurchaseOrder(_order: PurchaseOrder): Promise<{ orderId: string }> {
    throw new ErrorNotImplemented('purchase order');
  }
}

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
