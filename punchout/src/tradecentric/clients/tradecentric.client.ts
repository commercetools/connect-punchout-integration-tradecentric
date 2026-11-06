import { ErrorBadGateway } from '@core/libs/errors/app.error.js';
import type { ReturnCartRequest, ReturnCartResponse } from '@tradecentric/clients/types/return-cart.type.js';

export type TradeCentricClientOpts = {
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
  private readonly apiUrl: string;
  private readonly timeoutMs: number;

  /**
   * @param opts TradeCentric's API URL and the timeout of each call.
   */
  constructor(opts: TradeCentricClientOpts) {
    this.apiUrl = opts.apiUrl;
    this.timeoutMs = opts.timeoutMs;
  }

  /**
   * Posts a return cart to the session's return path, handing the cart back to the buyer's e-procurement system.
   *
   * @param externalSessionId TradeCentric's own reference for the session, the last segment of the return path.
   * @param request the cart, in TradeCentric's format.
   * @throws ErrorBadGateway when TradeCentric cannot be reached or answers with an error status.
   */
  async sendReturnCart(externalSessionId: string, request: ReturnCartRequest): Promise<ReturnCartResponse> {
    const returnPath = `/gateway/link/api/id/${encodeURIComponent(externalSessionId)}`;

    return this.post<ReturnCartResponse>(this.resourceUrl(returnPath), request);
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
      signal: AbortSignal.timeout(this.timeoutMs),
    }).catch((error: unknown) => {
      throw new ErrorBadGateway('TradeCentric could not be reached', { cause: error, privateFields: { url } });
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
    return `${this.apiUrl.replace(/\/+$/, '')}${path}`;
  }
}
