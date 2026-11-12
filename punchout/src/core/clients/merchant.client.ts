import { randomUUID } from 'node:crypto';
import { MerchantRefusalError } from '@core/clients/errors/merchant-refusal.error.js';
import { ErrorBadGateway } from '@core/libs/errors/app.error.js';
import { CORRELATION_ID_HEADER } from '@core/libs/fastify/context/correlation-id.plugin.js';
import { fetchWithRetry, type RetryOpts } from '@core/libs/http/fetch-with-retry.js';
import { SIGNATURE_HEADER, signBody } from '@core/libs/security/authentication/hmac.js';

/**
 * The statuses with which a merchant says it did not accept the call itself, such as a signature it does not trust or a
 * URL it does not serve, and not that it refuses what the call asks. They point at the configuration, so they fail the
 * call instead of refusing the buyer or the purchase order.
 */
const UNACCEPTED_CALL_STATUSES = [401, 403, 404, 405];

export type MerchantClientOpts = {
  hmacKey: string;
  timeoutMs: number;
  /**
   * The correlation id of the request being served, if any. A new one is generated otherwise.
   */
  correlationId: () => string | undefined;
  /**
   * Current time in milliseconds.
   */
  now?: () => number;
  /**
   * How a call is sent again when the merchant answers 503. The defaults of `RetryOpts` when left out.
   */
  retry?: RetryOpts;
};

/**
 * Calls the merchant's endpoints. Every call is a JSON POST signed with the shared HMAC key, so the merchant knows it
 * comes from the connector and was not altered, and always carries a correlation id: the one of the request being
 * served, else a new one.
 */
export class MerchantClient {
  private readonly hmacKey: string;
  private readonly timeoutMs: number;
  private readonly correlationId: () => string | undefined;
  private readonly now: () => number;
  private readonly retry: RetryOpts | undefined;

  /**
   * @param opts the HMAC key, how long to wait for the merchant and how to retry a 503.
   */
  constructor(opts: MerchantClientOpts) {
    this.hmacKey = opts.hmacKey;
    this.timeoutMs = opts.timeoutMs;
    this.correlationId = opts.correlationId;
    this.now = opts.now ?? Date.now;
    this.retry = opts.retry;
  }

  /**
   * Posts a payload to a merchant endpoint and answers its JSON reply. A 503 is sent again with an exponential backoff,
   * always with the same signature and correlation id.
   *
   * @param url the merchant endpoint, from the configuration.
   * @param payload the request body.
   * @throws MerchantRefusalError with the status and the body when it refuses with a 4xx other than 401, 403, 404 and
   * 405.
   * @throws ErrorBadGateway when the merchant fails, still answers 503 after the retries, does not accept the call (401,
   * 403, 404 or 405), times out, cannot be reached or answers something that is not JSON.
   */
  async post<T>(url: string, payload: unknown): Promise<T> {
    const body = JSON.stringify(payload);
    const timestamp = Math.floor(this.now() / 1000);
    const correlationId = this.correlationId() ?? randomUUID();
    const response = await fetchWithRetry(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SIGNATURE_HEADER]: signBody(body, this.hmacKey, timestamp),
          [CORRELATION_ID_HEADER]: correlationId,
        },
        body,
      },
      this.timeoutMs,
      this.retry,
    ).catch((error: unknown) => {
      throw this.convertTransportError(error, 'The merchant could not be reached', url);
    });

    if (UNACCEPTED_CALL_STATUSES.includes(response.status)) {
      throw new ErrorBadGateway(`The merchant answered ${response.status}, so it did not accept the call`, {
        privateFields: { url, status: response.status },
      });
    }

    if (response.status >= 400 && response.status < 500) {
      throw new MerchantRefusalError(response.status, await readBody(response));
    }

    if (!response.ok) {
      throw new ErrorBadGateway('The merchant failed', { privateFields: { url, status: response.status } });
    }

    return (await response.json().catch((error: unknown) => {
      throw this.convertTransportError(error, 'The merchant answered something that is not JSON', url);
    })) as T;
  }

  /**
   * The bad gateway for a call that did not complete: one that names the wait when the call timed out, else the given
   * message.
   */
  private convertTransportError(error: unknown, message: string, url: string): ErrorBadGateway {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError';

    return new ErrorBadGateway(isTimeout ? `The merchant did not answer within ${this.timeoutMs} ms` : message, {
      cause: error,
      privateFields: { url },
    });
  }
}

/**
 * The body of a response, parsed when it is JSON, else as text.
 */
const readBody = async (response: Response): Promise<unknown> => {
  const text = await response.text().catch(() => '');

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
