import { correlationIdPlugin } from '@core/libs/fastify/context/correlation-id.plugin.js';
import { createErrorHandler, notFoundHandler } from '@core/libs/fastify/error-handler.js';
import { healthRoute } from '@core/libs/fastify/health.route.js';
import { accessLogHook } from '@core/libs/fastify/hooks/access-log.hook.js';
import { punchoutSessionRoute } from '@core/routes/punchout-session.route.js';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { tradeCentricRoute } from '@tradecentric/tradecentric.route.js';
import Fastify, { type FastifyInstance } from 'fastify';
import type { App } from '@/app.js';

/**
 * The instances the routes use, as `createApp` creates them.
 */
export type ServerApp = Pick<App, 'hooks' | 'services'>;

/**
 * Creates the HTTP server: TypeBox schemas, a correlation id per request, one access log line per request, errors in
 * the commercetools error format, `GET /health` and every route of the connector, each with the authentication of its
 * caller: the merchant system's routes with the merchant API key and TradeCentric's under `/tradecentric`, with
 * TradeCentric's. It does not listen.
 *
 * @param app the instances the routes use.
 */
export const createServer = async (app: ServerApp): Promise<FastifyInstance> => {
  const server = Fastify({ logger: false }).withTypeProvider<TypeBoxTypeProvider>();

  await server.register(correlationIdPlugin);

  server.addHook('onResponse', accessLogHook);

  server.setErrorHandler(createErrorHandler());
  server.setNotFoundHandler(notFoundHandler);

  await server.register(healthRoute);

  await server.register(punchoutSessionRoute, {
    apiKeyAuthHook: app.hooks.merchantAuthentication,
    punchoutService: app.services.punchout,
  });

  await server.register(tradeCentricRoute, {
    prefix: '/tradecentric',
    apiKeyAuthHook: app.hooks.tradeCentricAuthentication,
    tradeCentricService: app.services.tradeCentric,
  });

  return server;
};
