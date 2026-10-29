import { PurchaseOrderAckBody, PurchaseOrderParams } from '@core/dtos/purchase-order.dto.js';
import type { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import type { PunchoutService } from '@core/services/punchout.service.js';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

export type PurchaseOrderRouteOptions = {
  apiKeyAuthHook: ApiKeyAuthenticationHook;
  punchoutService: PunchoutService;
};

/**
 * The purchase order routes the merchant system calls: acknowledge a purchase order line by line.
 */
export const purchaseOrderRoute: FastifyPluginAsyncTypebox<PurchaseOrderRouteOptions> = async (fastify, opts) => {
  fastify.post(
    '/purchase-orders/:id/acks',
    {
      onRequest: [opts.apiKeyAuthHook.authenticate()],
      schema: {
        params: PurchaseOrderParams,
        body: PurchaseOrderAckBody,
      },
    },
    async (request, reply) => {
      await opts.punchoutService.createPurchaseOrderAck(request.params.id, request.body);

      return reply.code(202).send();
    },
  );
};
