import { AppError, ErrorGeneral, ErrorInvalidInput, ErrorNotFound } from '@core/libs/errors/app.error.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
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
 * Renders an application error in the commercetools error format, public fields included.
 */
const toResponse: ErrorFormatter = (error: AppError): ErrorResponse => ({
  statusCode: error.httpStatus,
  message: error.message,
  errors: [{ ...error.fields, code: error.code, message: error.message }],
});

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
 * commercetools error format. Client errors are logged as warnings; anything unexpected is logged as an error and
 * answered as a generic 500, so its message never reaches the caller.
 *
 * @param logger where the errors are logged.
 * @param format the response body; a gateway passes its own format for its routes.
 */
export const createErrorHandler =
  (logger: Logger, format: ErrorFormatter = toResponse) =>
  async (error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const appError = toAppError(error);
    const context = { method: request.method, url: request.url, code: appError.code };

    if (appError.httpStatus >= 500) {
      logger.error(
        { ...context, error: appError.cause ?? appError, privateFields: appError.privateFields },
        appError.message,
      );
    } else {
      logger.warn({ ...context, privateFields: appError.privateFields }, appError.message);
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
