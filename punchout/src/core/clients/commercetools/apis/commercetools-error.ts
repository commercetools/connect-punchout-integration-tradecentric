import { ErrorBadGateway, ErrorInvalidOperation } from '@core/libs/errors/app.error.js';

/**
 * Whether the platform SDK failed because the resource does not exist.
 */
export const isNotFound = (cause: unknown): boolean => readStatusCode(cause) === 404;

/**
 * What a failed platform SDK call means for the caller. A 400 is commercetools refusing the request, such as a cart
 * that cannot become an order, and keeps commercetools' message. Anything else is commercetools failing.
 *
 * @param cause what the platform SDK threw.
 * @param failure the message for a failure, naming the API, such as `The commercetools Cart API failed`.
 */
export const convertCommercetoolsError = (cause: unknown, failure: string): ErrorInvalidOperation | ErrorBadGateway => {
  if (readStatusCode(cause) === 400) {
    return new ErrorInvalidOperation(readMessage(cause) ?? failure, { cause });
  }

  return new ErrorBadGateway(failure, { cause });
};

/**
 * The HTTP status a platform SDK error carries, if any.
 */
const readStatusCode = (cause: unknown): unknown =>
  typeof cause === 'object' && cause !== null && 'statusCode' in cause ? cause.statusCode : undefined;

/**
 * The message of the commercetools error response a platform SDK error carries, if any.
 */
const readMessage = (cause: unknown): string | undefined => {
  if (typeof cause !== 'object' || cause === null || !('body' in cause)) {
    return undefined;
  }

  const body = cause.body;

  if (typeof body !== 'object' || body === null || !('message' in body) || typeof body.message !== 'string') {
    return undefined;
  }

  return body.message;
};
