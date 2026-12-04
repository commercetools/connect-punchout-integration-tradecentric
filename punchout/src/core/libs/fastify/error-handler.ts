import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { AppError, ErrorGeneral, ErrorInvalidInput, ErrorNotFound } from '@core/libs/errors/app.error.js';
import { sanitizeError } from '@core/libs/errors/sanitize-error.js';
import { getLogger } from '@core/libs/logger/get-logger.js';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

/**
 * The commercetools error format every error response uses.
 */
export type ErrorResponse = {
  statusCode: number;
  message: string;
  errors: Array<{ code: string; message: string } & Record<string, unknown>>;
};

/**
 * Renders an application error as a response body.
 */
export type ErrorFormatter = (error: AppError) => unknown;

/**
 * The message a third party gets for every error with a 5xx status.
 */
export const INTERNAL_ERROR_MESSAGE = 'Internal server error';

/**
 * The message a third party gets for an error commercetools answered.
 */
export const COMMERCETOOLS_ERROR_MESSAGE = 'commercetools refused the request';

/**
 * The message of an error a third party, such as a punchout gateway, may read. The connector's own client errors keep
 * their message; an error commercetools answered and any 5xx get a generic one, since their message comes from the
 * merchant's commercetools project or from a system the connector depends on.
 *
 * @param error the application error to answer.
 */
export const getPublicMessage = (error: AppError): string => {
  if (error.httpStatus >= 500) {
    return INTERNAL_ERROR_MESSAGE;
  }

  return error instanceof CommercetoolsApiError ? COMMERCETOOLS_ERROR_MESSAGE : error.message;
};

/**
 * Renders an application error in the commercetools error format with the given message, public fields included.
 */
const toErrorResponse = (error: AppError, message: string): ErrorResponse => ({
  statusCode: error.httpStatus,
  message,
  errors: [{ ...error.fields, code: error.code, message }],
});

/**
 * Renders an application error in the commercetools error format with its own message. For the merchant's systems,
 * which own the commercetools project the message may come from.
 */
const toResponse: ErrorFormatter = (error: AppError): ErrorResponse => toErrorResponse(error, error.message);

/**
 * Renders an application error in the commercetools error format with the message of `getPublicMessage`. For the routes
 * a third party, such as a punchout gateway, calls.
 */
export const toPublicResponse: ErrorFormatter = (error: AppError): ErrorResponse =>
  toErrorResponse(error, getPublicMessage(error));

/**
 * Turns whatever a handler threw into an application error. Client errors Fastify raises, such as a content type it
 * cannot read, keep their status. Unexpected errors keep nothing but their cause.
 */
const toAppError = (error: FastifyError | Error): AppError => {
  if (error instanceof AppError) {
    return error;
  }

  if ('validation' in error && error.validation) {
    return new ErrorInvalidInput(error.message);
  }

  if ('statusCode' in error && error.statusCode === 400) {
    return new ErrorInvalidInput(error.message);
  }

  if ('statusCode' in error && error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
    return new AppError('InvalidInput', error.statusCode, error.message);
  }

  return new ErrorGeneral('Internal server error', { cause: error });
};

/**
 * Builds the Fastify error handler: logs every error with its private fields and answers it, by default in the
 * commercetools error format with its own message, for the merchant's systems. That includes the message of a
 * commercetools error and of a 5xx: the merchant owns the commercetools project, so it gets the error as commercetools
 * gave it, and a rule of a generic 5xx message applies only to third parties. Client errors are logged as warnings,
 * with their causes sanitized when they have any; 5xx errors are logged as errors, with the error and its causes
 * sanitized. An error that is not an application error is answered as a generic 500, so its message never reaches the
 * caller.
 *
 * @param format the response body; the routes a third party calls pass `toPublicResponse` or a format of their own
 * built on `getPublicMessage`.
 */
export const createErrorHandler =
  (format: ErrorFormatter = toResponse) =>
  async (error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const appError = toAppError(error);
    const context = { method: request.method, url: request.url, code: appError.code };
    const logger = getLogger();

    if (appError.httpStatus >= 500) {
      logger.error(
        { ...context, error: sanitizeError(appError), privateFields: appError.privateFields },
        appError.message,
      );
    } else {
      logger.warn(
        {
          ...context,
          ...(appError.cause === undefined ? {} : { error: sanitizeError(appError) }),
          privateFields: appError.privateFields,
        },
        appError.message,
      );
    }

    return reply.status(appError.httpStatus).send(format(appError));
  };

/**
 * Answers a route that does not exist in the commercetools error format.
 */
export const notFoundHandler = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
  const error = new ErrorNotFound('route', `${request.method} ${request.url}`);

  return reply.status(error.httpStatus).send(toResponse(error));
};
