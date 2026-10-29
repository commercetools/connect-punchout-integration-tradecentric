import type { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import type { MerchantClient } from '@core/clients/merchant.client.js';
import type { CoreConfig } from '@core/config/config.js';
import type { PurchaseOrderAckBody } from '@core/dtos/purchase-order.dto.js';
import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import { ErrorNotFound, ErrorNotImplemented, ErrorPunchoutRefused } from '@core/libs/errors/app.error.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import type {
  CartTransfer,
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
 * The PunchOut flow: the four steps of the README, whichever gateway is on the other side. The gateway's routes call
 * `createPunchoutSession` and `createPurchaseOrder`; the punchout session and purchase order routes call the rest.
 */
export class PunchoutService {
  /**
   * @param dependencies the systems the flow talks to.
   */
  constructor(protected readonly dependencies: PunchoutServiceDependencies) {}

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
    const session = await this.dependencies.commercetoolsClient.session.get(sessionId);
    const draft = session.metadata.punchout;

    const customerId = session.customer?.customerRef.id;

    if (session.state !== 'ACTIVE' || !isPunchoutSessionDraft(draft) || !customerId) {
      throw new ErrorNotFound('punchout session', sessionId);
    }

    return convertPunchoutSession(session, draft, customerId);
  }

  /**
   * Step 2: sends the cart back to the gateway and answers where to send the browser.
   *
   * @throws ErrorNotFound when the session does not exist or has expired.
   */
  async createCartTransfer(sessionId: string, cart: CartTransfer): Promise<{ redirectUrl: string }> {
    const session = await this.getPunchoutSession(sessionId);

    const answer = await this.dependencies.punchoutGatewayService.sendCartTransfer(session, cart);

    this.dependencies.logger.info({ sessionId, lines: cart.lines.length }, 'Cart transferred');

    return answer;
  }

  /**
   * Step 3: hands an approved purchase order to the merchant and answers the merchant's order id.
   */
  async createPurchaseOrder(_order: PurchaseOrder): Promise<{ orderId: string }> {
    throw new ErrorNotImplemented('purchase order');
  }

  /**
   * Step 4: sends the merchant's acknowledgment of a purchase order to the gateway.
   */
  async createPurchaseOrderAck(_purchaseOrderId: string, _ack: PurchaseOrderAckBody): Promise<void> {
    throw new ErrorNotImplemented('purchase order ack');
  }
}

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
