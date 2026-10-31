import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import { ErrorInvalidInput } from '@core/libs/errors/app.error.js';
import type { PunchoutService } from '@core/services/punchout.service.js';
import type { CartTransfer, PunchoutSession } from '@core/services/types/punchout.type.js';
import type { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { convertPunchoutSessionDraft } from '@tradecentric/converters/punchout-session.converter.js';
import { convertPurchaseOrder } from '@tradecentric/converters/purchase-order.converter.js';
import { convertReturnCart } from '@tradecentric/converters/return-cart.converter.js';
import type { PurchaseOrderDto, PurchaseOrderResponseDto } from '@tradecentric/dtos/purchase-order.dto.js';
import type { SetupRequestDto, SetupResponseDto } from '@tradecentric/dtos/setup-request.dto.js';

export type TradeCentricServiceOptions = {
  tradeCentricClient: TradeCentricClient;

  /**
   * Core's PunchOut service, which the requests TradeCentric sends are handed to. It is read when a request arrives,
   * because the PunchOut service is itself built on this one, as its gateway.
   */
  punchoutService: () => PunchoutService;
};

/**
 * The TradeCentric gateway, both ways: it converts what TradeCentric sends into the connector's types and hands it to
 * core, and converts what core sends back into TradeCentric's format and calls TradeCentric through the client.
 */
export class TradeCentricService implements PunchoutGatewayService {
  private readonly options: TradeCentricServiceOptions;

  /**
   * @param options the TradeCentric client and core's PunchOut service.
   */
  constructor(options: TradeCentricServiceOptions) {
    this.options = options;
  }

  /**
   * Opens a punchout session from TradeCentric's session request and answers the start URL.
   *
   * @throws ErrorInvalidInput when the return URL is not a URL.
   * @throws ErrorPunchoutRefused when core refuses the buyer.
   */
  async createPunchoutSession(request: SetupRequestDto): Promise<SetupResponseDto> {
    if (!URL.canParse(request.return_url)) {
      throw new ErrorInvalidInput('return_url is not a valid URL');
    }

    const draft = convertPunchoutSessionDraft(request);
    const { startUrl } = await this.options.punchoutService().createPunchoutSession(draft);

    return { start_url: startUrl };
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
  async createPurchaseOrder(request: PurchaseOrderDto): Promise<PurchaseOrderResponseDto> {
    const purchaseOrder = convertPurchaseOrder(request);
    const { orderId } = await this.options.punchoutService().createPurchaseOrder(purchaseOrder);

    return { order_id: orderId };
  }

  /**
   * Posts the cart as TradeCentric's return cart to the path of the session's return URL and answers TradeCentric's
   * redirect URL.
   */
  async sendCartTransfer(session: PunchoutSession, cart: CartTransfer): Promise<{ redirectUrl: string }> {
    const { pathname, search } = new URL(session.returnUrl);

    const response = await this.options.tradeCentricClient.sendReturnCart(
      `${pathname}${search}`,
      convertReturnCart(cart),
    );

    return { redirectUrl: response.redirect_url };
  }
}
