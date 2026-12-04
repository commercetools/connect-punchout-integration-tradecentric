import { AppError, type AppErrorOptions } from '@core/libs/errors/app.error.js';

/**
 * One entry of the `errors` array of a commercetools error response.
 */
export type CommercetoolsErrorEntry = {
  code?: string;
  message?: string;
} & Record<string, unknown>;

export type CommercetoolsErrorBody = {
  statusCode?: number;
  message?: string;
  errors?: CommercetoolsErrorEntry[];
};

/**
 * A failed commercetools HTTP call, as the platform SDK throws it or as the connector reads it from a response.
 */
export type CommercetoolsHttpError = {
  statusCode: number;
  message?: string;
  body?: CommercetoolsErrorBody;
};

/**
 * The message the connector answers for each status commercetools can give. commercetools' own message is never
 * answered, since it can quote a value of the request, such as the duplicated value of a `DuplicateField` error.
 */
const MESSAGES: Record<number, string> = {
  400: 'commercetools refused the request',
  401: 'commercetools refused the credentials of the connector',
  403: 'commercetools refused the permissions of the connector',
  404: 'commercetools did not find the resource',
  409: 'The resource was modified concurrently in commercetools',
  429: 'commercetools refused the request because of its rate limit',
};

/**
 * The message the connector answers for a commercetools error status.
 */
const toMessage = (statusCode: number): string =>
  MESSAGES[statusCode] ?? (statusCode >= 500 ? 'commercetools failed' : 'commercetools refused the request');

/**
 * A commercetools API that answered with an error status. It keeps commercetools' error code and HTTP status, so the
 * caller gets the kind of error commercetools gave, with a message the connector owns. commercetools' message and the
 * whole `errors` array are logged, never answered.
 */
export class CommercetoolsApiError extends AppError {
  /**
   * @param error the failed call, with the status and the commercetools error response.
   */
  constructor(error: CommercetoolsHttpError, options: AppErrorOptions = {}) {
    super(error.body?.errors?.[0]?.code ?? 'General', error.statusCode, toMessage(error.statusCode), {
      ...options,
      privateFields: { ...options.privateFields, message: error.body?.message, errors: error.body?.errors },
    });
  }
}

/**
 * Whether the platform SDK failed because commercetools answered with an error status, as opposed to a network error,
 * which carries the status 0.
 */
export const isCommercetoolsHttpError = (error: unknown): error is CommercetoolsHttpError =>
  typeof error === 'object' &&
  error !== null &&
  'statusCode' in error &&
  typeof error.statusCode === 'number' &&
  error.statusCode >= 400;

/**
 * Reads the commercetools error response of a fetch call that did not succeed.
 *
 * @param response a response with an error status.
 */
export const getCommercetoolsApiError = async (response: Response): Promise<CommercetoolsApiError> => {
  const text = await response.text();

  return new CommercetoolsApiError({ statusCode: response.status, body: parseErrorBody(text) });
};

/**
 * The commercetools error body in a response text, or undefined when the text is not one.
 */
const parseErrorBody = (text: string): CommercetoolsErrorBody | undefined => {
  try {
    const body: unknown = JSON.parse(text);

    return typeof body === 'object' && body !== null ? (body as CommercetoolsErrorBody) : undefined;
  } catch {
    return undefined;
  }
};
