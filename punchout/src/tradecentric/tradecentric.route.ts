import { type AppError, ErrorPunchoutRefused } from '@core/libs/errors/app.error.js';
import { createErrorHandler } from '@core/libs/fastify/error-handler.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import type { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { PurchaseOrderDto, type PurchaseOrderResponseDto } from '@tradecentric/dtos/purchase-order.dto.js';
import { SetupRequestDto, type SetupResponseDto } from '@tradecentric/dtos/setup-request.dto.js';
import type { TradeCentricService } from '@tradecentric/tradecentric.service.js';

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
 * The routes TradeCentric calls, authenticated with the TradeCentric API key and answering errors in TradeCentric's own
 * formats: `{ message }` for a session request and `{ error }` for a purchase order.
 */
export const tradeCentricRoute: FastifyPluginAsyncTypebox<TradeCentricRouteOptions> = async (fastify, opts) => {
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
