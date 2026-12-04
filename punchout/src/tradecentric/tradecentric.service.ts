import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import { ErrorInvalidInput, ErrorInvalidOperation, ErrorNotFound } from '@core/libs/errors/app.error.js';
import type { PunchoutService } from '@core/services/punchout.service.js';
import type { PunchoutCart, PunchoutCartResult, PunchoutSession } from '@core/services/types/punchout.type.js';
import type { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { convertPunchoutSessionDraft } from '@tradecentric/converters/punchout-session.converter.js';
import { convertPurchaseOrder } from '@tradecentric/converters/purchase-order.converter.js';
import { convertReturnCart } from '@tradecentric/converters/return-cart.converter.js';
import type {
  TradeCentricPurchaseOrderDraft,
  TradeCentricPurchaseOrderDto,
} from '@tradecentric/dtos/purchase-order.dto.js';
import type {
  TradeCentricPunchoutSessionDraft,
  TradeCentricPunchoutSessionDto,
} from '@tradecentric/dtos/setup-request.dto.js';
import { ErrorCreatePunchoutSession } from '@tradecentric/errors/create-punchout-session.error.js';

/**
 * The message TradeCentric gets when a session cannot be created for a reason the connector does not know.
 */
const SESSION_NOT_CREATED_MESSAGE = 'The punchout session could not be created';

export type TradeCentricServiceOpts = {
  tradeCentricClient: TradeCentricClient;

  merchantErrorUrl: string;

  punchoutService: () => PunchoutService;
};

/**
 * The TradeCentric gateway, both ways: it converts what TradeCentric sends into the connector's types and hands it to
 * core, and converts what core sends back into TradeCentric's format and calls TradeCentric through the client.
 */
export class TradeCentricService implements PunchoutGatewayService {
  private readonly tradeCentricClient: TradeCentricClient;
  private readonly merchantErrorUrl: string;
  private readonly punchoutService: () => PunchoutService;

  /**
   * @param opts the TradeCentric client, the merchant's error page and core's PunchOut service.
   */
  constructor(opts: TradeCentricServiceOpts) {
    this.tradeCentricClient = opts.tradeCentricClient;
    this.merchantErrorUrl = opts.merchantErrorUrl;
    this.punchoutService = opts.punchoutService;
  }

  /**
   * Opens a punchout session from TradeCentric's session request and answers the start URL.
   *
   * @throws ErrorInvalidInput when the return URL is not a URL.
   * @throws ErrorCreatePunchoutSession when the session cannot be created, such as when no customer matches the buyer
   * or the merchant refuses it.
   */
  async createPunchoutSession(request: TradeCentricPunchoutSessionDraft): Promise<TradeCentricPunchoutSessionDto> {
    if (!URL.canParse(request.return_url)) {
      throw new ErrorInvalidInput('return_url is not a valid URL');
    }

    const draft = convertPunchoutSessionDraft(request);

    try {
      const { startUrl } = await this.punchoutService().createPunchoutSession(draft);

      return { start_url: startUrl };
    } catch (error: unknown) {
      throw this.convertCreatePunchoutSessionError(error, draft.externalSessionId);
    }
  }

  /**
   * Hands TradeCentric's purchase order to core and answers the order number, or the order id when it has none, as
   * TradeCentric's `order_id`.
   *
   * @throws ErrorInvalidOperation or ErrorInvalidInput when core or the merchant refuses the purchase order, which the
   * route answers as a 400 with TradeCentric's `{ error }`.
   * @throws ErrorBadGateway when the merchant fails, which the route answers as a 502.
   * @throws CommercetoolsApiError when commercetools answers an error, which the route answers with commercetools' status.
   */
  async createPurchaseOrder(request: TradeCentricPurchaseOrderDraft): Promise<TradeCentricPurchaseOrderDto> {
    const purchaseOrder = convertPurchaseOrder(request);

    const { orderId } = await this.punchoutService().createPurchaseOrder(purchaseOrder);

    return { order_id: orderId };
  }

  /**
   * Posts the cart as TradeCentric's return cart to the session's return path and answers TradeCentric's redirect URL.
   *
   * @throws TradeCentricRefusalError, answered as a TradeCentricRefusal, when TradeCentric refuses the cart with a 4xx.
   * @throws ErrorBadGateway when TradeCentric cannot be reached.
   * @throws ErrorGeneral when TradeCentric fails.
   */
  async sendCart(session: PunchoutSession, cart: PunchoutCart): Promise<PunchoutCartResult> {
    const returnCart = convertReturnCart(cart);
    const response = await this.tradeCentricClient.sendReturnCart(session.externalSessionId, returnCart);

    return { redirectUrl: response.redirect_url };
  }

  /**
   * The error TradeCentric expects when a session cannot be created: a known reason for an error about the buyer, else
   * a fixed message. The original error is kept only as the logged cause, since its message can come from commercetools,
   * from the network or from a response the connector could not read.
   */
  private convertCreatePunchoutSessionError(error: unknown, tradecentricSessionId: string): ErrorCreatePunchoutSession {
    if (error instanceof ErrorInvalidInput) {
      return new ErrorCreatePunchoutSession(error.message, this.buildErrorUrl('missing_buyer_identity'), {
        privateFields: { tradecentricSessionId },
        cause: error,
      });
    }

    if (error instanceof ErrorNotFound) {
      return new ErrorCreatePunchoutSession(
        'The buyer is not a customer of the merchant',
        this.buildErrorUrl('unknown_buyer'),
        { privateFields: { tradecentricSessionId }, cause: error },
      );
    }

    if (error instanceof ErrorInvalidOperation) {
      return new ErrorCreatePunchoutSession(error.message, this.buildErrorUrl('buyer_refused'), {
        privateFields: { tradecentricSessionId },
        cause: error,
      });
    }

    return new ErrorCreatePunchoutSession(SESSION_NOT_CREATED_MESSAGE, this.buildErrorUrl('unknown_error'), {
      privateFields: { tradecentricSessionId },
      cause: error,
    });
  }

  /**
   * The merchant's error page for one kind of failure, such as `unknown_buyer`.
   */
  private buildErrorUrl(errorType: string): string {
    const errorUrl = new URL(this.merchantErrorUrl);
    errorUrl.searchParams.set('error', errorType);

    return errorUrl.toString();
  }
}
