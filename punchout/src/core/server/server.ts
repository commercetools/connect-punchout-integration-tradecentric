import { correlationIdPlugin } from '@core/libs/fastify/context/correlation-id.plugin.js';
import { createErrorHandler, notFoundHandler } from '@core/libs/fastify/error-handler.js';
import { healthRoute } from '@core/libs/fastify/health.route.js';
import { AccessLogHook } from '@core/libs/fastify/hooks/access-log.hook.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyInstance } from 'fastify';

export type ServerOptions = {
  logger: Logger;
};

/**
 * Creates the HTTP server every route is registered on: TypeBox schemas, a correlation id per request, one access log
 * line per request, errors in the commercetools error format and `GET /health`. It registers no other route and does
 * not listen.
 *
 * @param options the logger the error handler writes to.
 */
export const createServer = async (options: ServerOptions): Promise<FastifyInstance> => {
  const server = Fastify({ logger: false }).withTypeProvider<TypeBoxTypeProvider>();

  await server.register(correlationIdPlugin);

  server.addHook('onResponse', new AccessLogHook(options.logger).hook());

  server.setErrorHandler(createErrorHandler(options.logger));
  server.setNotFoundHandler(notFoundHandler);

  await server.register(healthRoute);

  return server;
};
