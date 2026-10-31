import { AppError, type AppErrorOptions } from '@core/libs/errors/app.error.js';

/**
 * One entry of the `errors` array of a commercetools error response.
 */
export type CommercetoolsErrorEntry = {
  code?: string;
  message?: string;
} & Record<string, unknown>;

/**
 * The body of a commercetools error response.
 */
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
 * A commercetools API that answered with an error status. It keeps commercetools' own error code, message and HTTP
 * status, so the caller gets the error commercetools gave; the whole `errors` array is logged.
 */
export class CommercetoolsApiError extends AppError {
  /**
   * @param error the failed call, with the status and the commercetools error response.
   */
  constructor(error: CommercetoolsHttpError, options: AppErrorOptions = {}) {
    super(
      error.body?.errors?.[0]?.code ?? 'General',
      error.statusCode,
      error.body?.message ?? error.message ?? `commercetools answered with status ${error.statusCode}`,
      {
        ...options,
        privateFields: { ...options.privateFields, errors: error.body?.errors },
      },
    );
  }
}

/**
 * Whether the platform SDK failed because commercetools answered with an error status, as opposed to a network error,
 * which carries the status 0.
 */
export const isCommercetoolsHttpError = (cause: unknown): cause is CommercetoolsHttpError =>
  typeof cause === 'object' &&
  cause !== null &&
  'statusCode' in cause &&
  typeof cause.statusCode === 'number' &&
  cause.statusCode >= 400;

/**
 * Reads the commercetools error response of a fetch call that did not succeed.
 *
 * @param response a response with an error status.
 */
export const readCommercetoolsApiError = async (response: Response): Promise<CommercetoolsApiError> => {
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
