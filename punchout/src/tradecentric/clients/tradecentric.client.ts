import { ErrorBadGateway } from '@core/libs/errors/app.error.js';
import type {
  OrderConfirmationRequest,
  OrderConfirmationResponse,
} from '@tradecentric/clients/types/order-confirmation.type.js';
import type { ReturnCartRequest, ReturnCartResponse } from '@tradecentric/clients/types/return-cart.type.js';

export type TradeCentricClientOptions = {
  /**
   * TradeCentric's API, such as `https://connect.tradecentric.com`.
   */
  apiUrl: string;

  /**
   * How long a call may take before it is abandoned.
   */
  timeoutMs: number;
};

/**
 * The calls the connector makes to TradeCentric, in TradeCentric's format. Converting from and to the connector's
 * types is `TradeCentricService`'s job.
 */
export class TradeCentricClient {
  /**
   * @param options TradeCentric's API URL and the timeout of each call.
   */
  constructor(private readonly options: TradeCentricClientOptions) {}

  /**
   * Posts a return cart to the session's return path, handing the cart back to the buyer's e-procurement system.
   *
   * @param returnPath the path of the `return_url` TradeCentric sent in the session request.
   * @param request the cart, in TradeCentric's format.
   * @throws ErrorBadGateway when TradeCentric cannot be reached or answers with an error status.
   */
  async sendReturnCart(returnPath: string, request: ReturnCartRequest): Promise<ReturnCartResponse> {
    return this.post<ReturnCartResponse>(this.resourceUrl(returnPath), request);
  }

  /**
   * Posts a purchase order acknowledgment to `/gateway/order/confirm`.
   *
   * @param request the acknowledgment, in TradeCentric's format, with the `apikey` TradeCentric issued.
   * @throws ErrorBadGateway when TradeCentric cannot be reached or answers with an error status.
   */
  async sendOrderConfirmation(request: OrderConfirmationRequest): Promise<OrderConfirmationResponse> {
    return this.post<OrderConfirmationResponse>(this.resourceUrl('/gateway/order/confirm'), request);
  }

  /**
   * Posts a JSON body and answers the JSON TradeCentric replies with.
   */
  private async post<TResponse>(url: string, body: unknown): Promise<TResponse> {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.options.timeoutMs),
    }).catch((cause: unknown) => {
      throw new ErrorBadGateway('TradeCentric could not be reached', { cause, privateFields: { url } });
    });

    if (!response.ok) {
      throw new ErrorBadGateway('TradeCentric failed', {
        privateFields: { url, status: response.status, body: await response.text() },
      });
    }

    return (await response.json()) as TResponse;
  }

  /**
   * The absolute URL of a TradeCentric resource.
   */
  private resourceUrl(path: string): string {
    return `${this.options.apiUrl.replace(/\/+$/, '')}${path}`;
  }
}
