import { createHash, timingSafeEqual } from 'node:crypto';
import { ErrorUnauthorized } from '@core/libs/errors/app.error.js';
import type { FastifyRequest, onRequestAsyncHookHandler } from 'fastify';

/**
 * The header a caller sends its API key in.
 */
export const API_KEY_HEADER = 'x-api-key';

/**
 * Authenticates a caller by the shared API key it sends in the `x-api-key` header. Each route declares it in its
 * `onRequest` option, so the request is refused before its body is read.
 */
export class ApiKeyAuthenticationHook {
  private readonly expectedKey: string;

  /**
   * @param expectedKey the API key shared with the caller.
   */
  constructor(expectedKey: string) {
    this.expectedKey = expectedKey;
  }

  /**
   * The hook to declare on a route. The comparison takes the same time whatever key is sent, so it does not leak how
   * much of it was right.
   *
   * @throws ErrorUnauthorized when the header is missing or the key is wrong.
   */
  authenticate(): onRequestAsyncHookHandler {
    return async (request) => {
      const headerApiKey = getHeaderApiKey(request);

      if (headerApiKey === undefined || !timingSafeEqual(digest(headerApiKey), digest(this.expectedKey))) {
        throw new ErrorUnauthorized();
      }
    };
  }
}

/**
 * Hashes a key so two keys of different lengths can still be compared in constant time.
 */
const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * The key in the `x-api-key` header, or undefined when it is missing or sent more than once.
 */
const getHeaderApiKey = (request: FastifyRequest): string | undefined => {
  const header = request.headers[API_KEY_HEADER];

  return typeof header === 'string' ? header : undefined;
};
