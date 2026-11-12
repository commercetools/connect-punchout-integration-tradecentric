import { ErrorBadGateway, ErrorGeneral } from '@core/libs/errors/app.error.js';
import { fetchWithRetry, type RetryOpts } from '@core/libs/http/fetch-with-retry.js';
import type { ReturnCartRequest, ReturnCartResponse } from '@tradecentric/clients/types/return-cart.type.js';
import { TradeCentricRefusalError } from '@tradecentric/errors/tradecentric-refusal.error.js';

export type TradeCentricClientOpts = {
  /**
   * TradeCentric's API, such as `https://connect.tradecentric.com`.
   */
  apiUrl: string;

  /**
   * How long a call may take before it is abandoned.
   */
  timeoutMs: number;

  /**
   * How a call is sent again when TradeCentric answers 503. The defaults of `RetryOpts` when left out.
   */
  retry?: RetryOpts;
};

/**
 * The calls the connector makes to TradeCentric, in TradeCentric's format. Converting from and to the connector's
 * types is `TradeCentricService`'s job.
 */
export class TradeCentricClient {
  private readonly apiUrl: string;
  private readonly timeoutMs: number;
  private readonly retry: RetryOpts | undefined;

  /**
   * @param opts TradeCentric's API URL, the timeout of each call and how to retry a 503.
   */
  constructor(opts: TradeCentricClientOpts) {
    this.apiUrl = opts.apiUrl;
    this.timeoutMs = opts.timeoutMs;
    this.retry = opts.retry;
  }

  /**
   * Posts a return cart to the session's return path, handing the cart back to the buyer's e-procurement system.
   *
   * @param externalSessionId TradeCentric's own reference for the session, the last segment of the return path.
   * @param request the cart, in TradeCentric's format.
   * @throws TradeCentricRefusalError with the status and the body when TradeCentric refuses with a 4xx.
   * @throws ErrorBadGateway when TradeCentric cannot be reached.
   * @throws ErrorGeneral when TradeCentric answers any other error status, such as a 5xx, or still answers 503 after the
   * retries.
   */
  async sendReturnCart(externalSessionId: string, request: ReturnCartRequest): Promise<ReturnCartResponse> {
    const returnPath = `/gateway/link/api/id/${encodeURIComponent(externalSessionId)}`;

    return this.post<ReturnCartResponse>(this.resourceUrl(returnPath), request);
  }

  /**
   * Posts a JSON body and answers the JSON TradeCentric replies with. A 503 is sent again with an exponential backoff.
   */
  private async post<T>(url: string, body: unknown): Promise<T> {
    const response = await fetchWithRetry(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
      },
      this.timeoutMs,
      this.retry,
    ).catch((error: unknown) => {
      throw new ErrorBadGateway('There was a problem reaching TradeCentric', { cause: error, privateFields: { url } });
    });

    if (response.status >= 400 && response.status < 500) {
      throw new TradeCentricRefusalError(response.status, await this.readBody(response));
    }

    if (!response.ok) {
      throw new ErrorGeneral(`TradeCentric failed the call with ${response.status}`, {
        privateFields: { url, status: response.status, body: await response.text() },
      });
    }

    return (await response.json()) as T;
  }

  /**
   * The body of a response, parsed when it is JSON, else as text.
   */
  private async readBody(response: Response): Promise<unknown> {
    const text = await response.text();

    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  /**
   * The absolute URL of a TradeCentric resource.
   */
  private resourceUrl(path: string): string {
    return `${this.apiUrl.replace(/\/+$/, '')}${path}`;
  }
}
