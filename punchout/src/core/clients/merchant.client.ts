import { randomUUID } from 'node:crypto';
import { ErrorBadGateway, ErrorInvalidInput } from '@core/libs/errors/app.error.js';
import { CORRELATION_ID_HEADER } from '@core/libs/fastify/context/correlation-id.plugin.js';
import { SIGNATURE_HEADER, signBody } from '@core/libs/security/authentication/hmac.js';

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

  /**
   * @param opts the HMAC key and how long to wait for the merchant.
   */
  constructor(opts: MerchantClientOpts) {
    this.hmacKey = opts.hmacKey;
    this.timeoutMs = opts.timeoutMs;
    this.correlationId = opts.correlationId;
    this.now = opts.now ?? Date.now;
  }

  /**
   * Posts a payload to a merchant endpoint and answers its JSON reply.
   *
   * @param url the merchant endpoint, from the configuration.
   * @param payload the request body.
   * @throws ErrorInvalidInput with the merchant's `message` when it refuses with a 4xx.
   * @throws ErrorBadGateway when the merchant fails, times out or cannot be reached.
   */
  async post<TAnswer>(url: string, payload: unknown): Promise<TAnswer> {
    const body = JSON.stringify(payload);
    const timestamp = Math.floor(this.now() / 1000);
    const correlationId = this.correlationId() ?? randomUUID();
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SIGNATURE_HEADER]: signBody(body, this.hmacKey, timestamp),
        [CORRELATION_ID_HEADER]: correlationId,
      },
      body,
      signal: AbortSignal.timeout(this.timeoutMs),
    }).catch((error: unknown) => {
      throw new ErrorBadGateway('The merchant could not be reached', { cause: error, privateFields: { url } });
    });

    if (response.status >= 400 && response.status < 500) {
      const refusal = (await response.json().catch(() => ({}))) as { message?: unknown };
      const message = typeof refusal.message === 'string' ? refusal.message : 'The merchant refused the request';

      throw new ErrorInvalidInput(message, { privateFields: { url, status: response.status } });
    }

    if (!response.ok) {
      throw new ErrorBadGateway('The merchant failed', { privateFields: { url, status: response.status } });
    }

    return (await response.json()) as TAnswer;
  }
}
