import type { AppError } from '@core/libs/errors/app.error.js';
import { createErrorHandler, getPublicMessage } from '@core/libs/fastify/error-handler.js';
import type { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import {
  TradeCentricPurchaseOrderDraft,
  type TradeCentricPurchaseOrderDto,
} from '@tradecentric/dtos/purchase-order.dto.js';
import {
  TradeCentricPunchoutSessionDraft,
  type TradeCentricPunchoutSessionDto,
} from '@tradecentric/dtos/setup-request.dto.js';
import { ErrorCreatePunchoutSession } from '@tradecentric/errors/create-punchout-session.error.js';
import type { TradeCentricService } from '@tradecentric/tradecentric.service.js';

export type TradeCentricRouteOptions = {
  apiKeyAuthHook: ApiKeyAuthenticationHook;
  tradeCentricService: TradeCentricService;
};

/**
 * A session error as TradeCentric expects it: the merchant's error page as `start_url` when the session cannot be created,
 * and always a `message` for support, generic for a commercetools error or a 5xx.
 */
const convertSetupError = (error: AppError): TradeCentricPunchoutSessionDto => {
  if (error instanceof ErrorCreatePunchoutSession) {
    return { start_url: error.errorUrl, message: getPublicMessage(error) };
  }

  return { message: getPublicMessage(error) };
};

/**
 * A purchase order error as TradeCentric expects it: an `error` for support, generic for a commercetools error or a 5xx.
 */
const convertPurchaseOrderError = (error: AppError): TradeCentricPurchaseOrderDto => ({
  error: getPublicMessage(error),
});

/**
 * The routes TradeCentric calls, authenticated with the TradeCentric API key and answering errors in TradeCentric's own
 * formats: `{ message }` for a session request and `{ error }` for a purchase order.
 */
export const tradeCentricRoute: FastifyPluginAsyncTypebox<TradeCentricRouteOptions> = async (fastify, opts) => {
  fastify.post<{ Body: TradeCentricPunchoutSessionDraft; Reply: TradeCentricPunchoutSessionDto }>(
    '/punchout-sessions',
    {
      onRequest: [opts.apiKeyAuthHook.authenticate()],
      errorHandler: createErrorHandler(convertSetupError),
      schema: {
        body: TradeCentricPunchoutSessionDraft,
      },
    },
    async (request) => {
      return opts.tradeCentricService.createPunchoutSession(request.body);
    },
  );

  fastify.post<{ Body: TradeCentricPurchaseOrderDraft; Reply: TradeCentricPurchaseOrderDto }>(
    '/purchase-orders',
    {
      onRequest: [opts.apiKeyAuthHook.authenticate()],
      errorHandler: createErrorHandler(convertPurchaseOrderError),
      schema: {
        body: TradeCentricPurchaseOrderDraft,
      },
    },
    async (request) => {
      return opts.tradeCentricService.createPurchaseOrder(request.body);
    },
  );
};
