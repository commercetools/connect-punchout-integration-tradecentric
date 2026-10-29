import { CartTransferBody, PunchoutSessionParams } from '@core/dtos/punchout-session.dto.js';
import type { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import type { PunchoutService } from '@core/services/punchout.service.js';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

export type PunchoutSessionRouteOptions = {
  apiKeyAuthHook: ApiKeyAuthenticationHook;
  punchoutService: PunchoutService;
};

/**
 * The punchout session routes the merchant system calls: read the session at the start URL and transfer the cart back
 * to the gateway.
 */
export const punchoutSessionRoute: FastifyPluginAsyncTypebox<PunchoutSessionRouteOptions> = async (fastify, opts) => {
  fastify.get(
    '/punchout-sessions/:id',
    {
      onRequest: [opts.apiKeyAuthHook.authenticate()],
      schema: {
        params: PunchoutSessionParams,
      },
    },
    async (request) => {
      return opts.punchoutService.getPunchoutSession(request.params.id);
    },
  );

  fastify.post(
    '/punchout-sessions/:id/cart-transfers',
    {
      onRequest: [opts.apiKeyAuthHook.authenticate()],
      schema: {
        params: PunchoutSessionParams,
        body: CartTransferBody,
      },
    },
    async (request) => {
      return opts.punchoutService.createCartTransfer(request.params.id, request.body);
    },
  );
};
