import { AppError, ErrorGeneral, ErrorInvalidInput, ErrorNotFound } from '@core/libs/errors/app.error.js';
import { describeError } from '@core/libs/errors/describe-error.js';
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
 * The message answered for every error with a 5xx status.
 */
export const INTERNAL_ERROR_MESSAGE = 'Internal server error';

/**
 * The message of an error the caller may read: its own message for a client error, which the connector writes for the
 * caller, and a generic one for a 5xx, whose message may come from a system the connector depends on.
 *
 * @param error the application error to answer.
 */
export const getPublicMessage = (error: AppError): string =>
  error.httpStatus >= 500 ? INTERNAL_ERROR_MESSAGE : error.message;

/**
 * Renders an application error in the commercetools error format, public fields included.
 */
const toResponse: ErrorFormatter = (error: AppError): ErrorResponse => {
  const message = getPublicMessage(error);

  return {
    statusCode: error.httpStatus,
    message,
    errors: [{ ...error.fields, code: error.code, message }],
  };
};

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
 * commercetools error format. Client errors are logged as warnings, with the description of their causes when they
 * have any; 5xx errors are logged as errors, with the
 * description of the error and its causes, and answered with a generic message, so no message of a system the connector
 * depends on reaches the caller. A gateway's own format must answer `getPublicMessage` for the same reason.
 *
 * @param format the response body; a gateway passes its own format for its routes.
 */
export const createErrorHandler =
  (format: ErrorFormatter = toResponse) =>
  async (error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const appError = toAppError(error);
    const context = { method: request.method, url: request.url, code: appError.code };
    const logger = getLogger();

    if (appError.httpStatus >= 500) {
      logger.error(
        { ...context, error: describeError(appError), privateFields: appError.privateFields },
        appError.message,
      );
    } else {
      logger.warn(
        {
          ...context,
          ...(appError.cause === undefined ? {} : { error: describeError(appError) }),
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
