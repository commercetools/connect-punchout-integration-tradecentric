import { getLogger } from '@core/libs/logger/get-logger.js';
import type { onResponseAsyncHookHandler } from 'fastify';

/**
 * Requests that are not logged: the health check runs every few seconds and says nothing about the traffic.
 */
const SKIPPED_PATHS = ['/health'];

/**
 * Logs one line per request once it is answered: method, path, route, status, duration and sizes. The path leaves the
 * query string out, so nothing a caller puts there reaches the logs.
 */
export const accessLogHook: onResponseAsyncHookHandler = async (request, reply) => {
  const path = request.url.split('?')[0] ?? request.url;

  if (SKIPPED_PATHS.includes(path)) {
    return;
  }

  getLogger().info(
    {
      method: request.method,
      path,
      route: request.routeOptions.url,
      statusCode: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
      requestLength: Number(request.headers['content-length'] ?? 0),
      responseLength: Number(reply.getHeader('content-length') ?? 0),
    },
    `${request.method} ${path} ${reply.statusCode}`,
  );
};
