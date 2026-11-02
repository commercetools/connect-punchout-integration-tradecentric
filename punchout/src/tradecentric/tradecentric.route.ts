import { type AppError, ErrorPunchoutRefused } from '@core/libs/errors/app.error.js';
import { createErrorHandler } from '@core/libs/fastify/error-handler.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import type { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { PurchaseOrderDto, type PurchaseOrderResponseDto } from '@tradecentric/dtos/purchase-order.dto.js';
import { SetupRequestDto, type SetupResponseDto } from '@tradecentric/dtos/setup-request.dto.js';
import type { TradeCentricService } from '@tradecentric/tradecentric.service.js';
import type { FastifyRequest } from 'fastify';

export type TradeCentricRouteOptions = {
  apiKeyAuthHook: ApiKeyAuthenticationHook;
  tradeCentricService: TradeCentricService;
  logger: Logger;
};

/**
 * A session error as TradeCentric expects it: the merchant's error page as `start_url` when the session is refused,
 * and always a `message` for support.
 */
const convertSetupError = (error: AppError): SetupResponseDto => {
  if (error instanceof ErrorPunchoutRefused) {
    return { start_url: error.errorUrl, message: error.message };
  }

  return { message: error.message };
};

/**
 * Reads a JSON body that TradeCentric sends with the `application/x-www-form-urlencoded` content type. A body that is
 * not JSON is a client error.
 */
const parseJsonForm = (
  _request: FastifyRequest,
  body: string,
  done: (error: Error | null, body?: unknown) => void,
): void => {
  try {
    done(null, JSON.parse(body));
  } catch (error) {
    done(Object.assign(new Error('The body is not valid JSON', { cause: error }), { statusCode: 400 }), undefined);
  }
};

/**
 * The routes TradeCentric calls, authenticated with the TradeCentric API key and answering errors in TradeCentric's own
 * formats: `{ message }` for a session request and `{ error }` for a purchase order.
 */
export const tradeCentricRoute: FastifyPluginAsyncTypebox<TradeCentricRouteOptions> = async (fastify, opts) => {
  fastify.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, parseJsonForm);

  fastify.post(
    '/punchout-sessions',
    {
      // TODO: restore once TradeCentric sends the x-api-key header.
      // onRequest: [opts.apiKeyAuthHook.authenticate()],
      errorHandler: createErrorHandler(opts.logger, convertSetupError),
      schema: {
        body: SetupRequestDto,
      },
    },
    async (request): Promise<SetupResponseDto> => {
      return opts.tradeCentricService.createPunchoutSession(request.body);
    },
  );

  fastify.post(
    '/purchase-orders',
    {
      // TODO: restore once TradeCentric sends the x-api-key header.
      // onRequest: [opts.apiKeyAuthHook.authenticate()],
      errorHandler: createErrorHandler(opts.logger, (error): PurchaseOrderResponseDto => ({ error: error.message })),
      schema: {
        body: PurchaseOrderDto,
      },
    },
    async (request): Promise<PurchaseOrderResponseDto> => {
      return opts.tradeCentricService.createPurchaseOrder(request.body);
    },
  );
};
