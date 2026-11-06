import { type AppError, ErrorBadGateway, ErrorGatewayTimeout, ErrorGeneral } from '@core/libs/errors/app.error.js';

/**
 * Socket error codes of a call that ran out of time.
 */
const TIMEOUT_CODES = new Set([
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);

/**
 * Socket error codes of a call that did not reach the other side, or lost it.
 */
const NETWORK_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'UND_ERR_SOCKET']);

/**
 * The application error for a call to commercetools that failed before commercetools answered: a gateway timeout when it
 * ran out of time, a bad gateway when the connection failed, else a general error with the cause kept.
 *
 * @param error what the call threw, as `fetch` or the platform SDK throws it.
 * @param target the system called, such as `commercetools API`.
 */
export const convertTransportError = (error: unknown, target: string): AppError => {
  const reasons = unwrap(error);

  if (reasons.some(isTimeout)) {
    return new ErrorGatewayTimeout(`The ${target} timed out`, { cause: error });
  }

  if (reasons.some(isNetworkFailure)) {
    return new ErrorBadGateway(`The ${target} could not be reached`, { cause: error });
  }

  return new ErrorGeneral(`Unknown error calling the ${target}`, { cause: error });
};

/**
 * The error and what is behind it: its `cause`, and the `error` the platform SDK keeps in its network errors.
 */
const unwrap = (error: unknown): object[] => {
  const reasons: object[] = [];
  let current = error;

  while (typeof current === 'object' && current !== null && reasons.length < MAX_DEPTH) {
    reasons.push(current);
    current = 'cause' in current && current.cause ? current.cause : 'error' in current ? current.error : undefined;
  }

  return reasons;
};

/**
 * How deep `unwrap` goes, so a cycle of causes ends.
 */
const MAX_DEPTH = 5;

/**
 * Whether the error says the call ran out of time.
 */
const isTimeout = (error: object): boolean =>
  ('name' in error && (error.name === 'TimeoutError' || error.name === 'AbortError')) ||
  ('code' in error && typeof error.code === 'string' && TIMEOUT_CODES.has(error.code));

/**
 * Whether the error says the connection failed: a socket error code, or the `TypeError` `fetch` throws when it cannot
 * connect.
 */
const isNetworkFailure = (error: object): boolean =>
  error instanceof TypeError || ('code' in error && typeof error.code === 'string' && NETWORK_CODES.has(error.code));
