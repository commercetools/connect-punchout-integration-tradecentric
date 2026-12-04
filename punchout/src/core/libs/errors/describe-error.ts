import { AppError } from '@core/libs/errors/app.error.js';

/**
 * What a log line keeps of an error: never the request, the response body or the message of an HTTP error, which can
 * carry buyer data such as an email in a query predicate or the addresses of a cart draft.
 */
export type ErrorDescription = {
  name: string;
  message?: string;
  code?: string;
  httpStatus?: number;
  statusCode?: number;
  errorCodes?: string[];
  correlationId?: string;
  stack?: string;
  cause?: ErrorDescription;
};

/**
 * A failed HTTP call as an HTTP client throws it, such as the commercetools platform SDK: a numeric status, and maybe
 * the response headers and an error body with an `errors` array.
 */
type HttpErrorLike = {
  statusCode: number;
  code?: unknown;
  headers?: unknown;
  body?: unknown;
  error?: unknown;
};

/**
 * How many causes deep the description goes, so a cycle of causes ends.
 */
const MAX_DEPTH = 5;

/**
 * Describes an error for a log line, with its causes.
 *
 * An application error keeps its code, status and message, which the connector writes. An HTTP error keeps only its
 * status, its code, the codes of its `errors` array and the correlation id of the response: its message, its URI and
 * its bodies are left out. Any other error keeps its name, message, code and stack. Anything that is not an error
 * keeps only its type.
 *
 * @param error whatever was thrown.
 */
export const describeError = (error: unknown, depth = 0): ErrorDescription => {
  const description = describeOne(error);
  const cause = error instanceof Error ? error.cause : undefined;

  if (cause !== undefined && depth < MAX_DEPTH) {
    description.cause = describeError(cause, depth + 1);
  }

  return description;
};

/**
 * Describes one error, without its cause.
 */
const describeOne = (error: unknown): ErrorDescription => {
  if (error instanceof AppError) {
    return { name: error.name, code: error.code, httpStatus: error.httpStatus, message: error.message };
  }

  if (isHttpErrorLike(error)) {
    return {
      name: error instanceof Error ? error.name : 'HttpError',
      ...(typeof error.code === 'string' ? { code: error.code } : {}),
      statusCode: error.statusCode,
      ...withErrorCodes(error),
      ...withCorrelationId(error.headers),
    };
  }

  if (error instanceof Error) {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;

    return { name: error.name, message: error.message, ...(code ? { code } : {}), stack: error.stack };
  }

  return { name: typeof error };
};

/**
 * Whether the value is an HTTP error: an object with a numeric `statusCode`, which the platform SDK sets to 0 for a
 * network error.
 */
const isHttpErrorLike = (error: unknown): error is HttpErrorLike =>
  typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number';

/**
 * The codes of the `errors` array of the error body, as `errorCodes`, or nothing when there are none.
 */
const withErrorCodes = (error: HttpErrorLike): Pick<ErrorDescription, 'errorCodes'> => {
  const body = isObject(error.body) ? error.body : error.error;
  const errors = isObject(body) && Array.isArray(body.errors) ? body.errors : [];
  const errorCodes = errors
    .map((entry: unknown) => (isObject(entry) && typeof entry.code === 'string' ? entry.code : undefined))
    .filter((code): code is string => code !== undefined);

  return errorCodes.length > 0 ? { errorCodes } : {};
};

/**
 * The `x-correlation-id` response header, as `correlationId`, or nothing when there is none. Headers come as a plain
 * object whose values are a text or a list of texts.
 */
const withCorrelationId = (headers: unknown): Pick<ErrorDescription, 'correlationId'> => {
  if (!isObject(headers)) {
    return {};
  }

  const key = Object.keys(headers).find((name) => name.toLowerCase() === 'x-correlation-id');
  const value = key ? headers[key] : undefined;
  const correlationId = Array.isArray(value) ? value[0] : value;

  return typeof correlationId === 'string' ? { correlationId } : {};
};

/**
 * Whether the value is an object whose keys can be read.
 */
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
