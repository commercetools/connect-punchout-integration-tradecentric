import { punchoutSessionRoute } from '@core/routes/punchout-session.route.js';
import { purchaseOrderRoute } from '@core/routes/purchase-order.route.js';
import { createServer } from '@core/server/server.js';
import { tradeCentricRoute } from '@tradecentric/tradecentric.route.js';
import type { FastifyInstance } from 'fastify';
import type { App } from '@/app.js';

/**
 * Builds the connector's server with every route, each with the authentication of its caller: the merchant system's
 * routes with the merchant API key and TradeCentric's, under `/tradecentric`, with TradeCentric's. It does not listen.
 *
 * @param app the instances the routes use.
 */
export const buildServer = async (app: App): Promise<FastifyInstance> => {
  const server = await createServer({ logger: app.logger });

  await server.register(punchoutSessionRoute, {
    apiKeyAuthHook: app.hooks.merchantAuthentication,
    punchoutService: app.services.punchout,
  });

  await server.register(purchaseOrderRoute, {
    apiKeyAuthHook: app.hooks.merchantAuthentication,
    punchoutService: app.services.punchout,
  });

  await server.register(tradeCentricRoute, {
    prefix: '/tradecentric',
    apiKeyAuthHook: app.hooks.tradeCentricAuthentication,
    tradeCentricService: app.services.tradeCentric,
    logger: app.logger,
  });

  return server;
};
