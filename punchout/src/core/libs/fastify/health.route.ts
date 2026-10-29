import type { FastifyInstance } from 'fastify';
import Type from 'typebox';

const HealthResponse = Type.Object({ status: Type.Literal('UP') });

/**
 * Registers `GET /health`, the unauthenticated liveness check Connect and load balancers call.
 */
export const healthRoute = async (server: FastifyInstance): Promise<void> => {
  server.get('/health', { schema: { response: { 200: HealthResponse } } }, async () => ({ status: 'UP' as const }));
};
