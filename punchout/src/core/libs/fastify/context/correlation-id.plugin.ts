import { randomUUID } from 'node:crypto';
import { fastifyRequestContext, requestContext } from '@fastify/request-context';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

declare module 'fastify' {
  interface FastifyRequest {
    correlationId: string;
  }
}

declare module '@fastify/request-context' {
  interface RequestContextData {
    correlationId: string;
  }
}

/**
 * The correlation id of the request being served, or undefined outside a request.
 */
export const currentCorrelationId = (): string | undefined => requestContext.get('correlationId');

/**
 * Gives every request a correlation id: the caller's `x-correlation-id`, or a new UUID. It is set on the request,
 * kept in the request context for the logger and echoed in the response header.
 */
export const correlationIdPlugin = fp(async (server: FastifyInstance) => {
  await server.register(fastifyRequestContext);

  server.decorateRequest('correlationId', '');
  server.addHook('onRequest', async (request, reply) => {
    const headerCorrelationId = request.headers[CORRELATION_ID_HEADER];
    const correlationId =
      typeof headerCorrelationId === 'string' && headerCorrelationId.length > 0 ? headerCorrelationId : randomUUID();

    request.correlationId = correlationId;
    request.requestContext.set('correlationId', correlationId);

    reply.header(CORRELATION_ID_HEADER, correlationId);
  });
});
