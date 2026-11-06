import { accessLogHook } from '@core/libs/fastify/hooks/access-log.hook.js';
import { getLogger } from '@core/libs/logger/get-logger.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { fakeLogger } from '@tests/helpers/server.helper.js';
import Fastify from 'fastify';

const serverWith = async (logger: Logger) => {
  vi.mocked(getLogger).mockReturnValue(logger);

  const server = Fastify({ logger: false });
  server.addHook('onResponse', accessLogHook);
  server.get('/health', async () => ({ status: 'UP' }));
  server.get('/punchout-sessions/:id', async () => ({ id: 'ses-1' }));

  return server;
};

describe('AccessLogHook', () => {
  test('it should log the method, path, route, status and duration of every request', async () => {
    // Arrange
    const logger = fakeLogger();
    const server = await serverWith(logger);

    // Act
    await server.inject({ method: 'GET', url: '/punchout-sessions/ses-1' });

    // Assert
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
        path: '/punchout-sessions/ses-1',
        route: '/punchout-sessions/:id',
        statusCode: 200,
        durationMs: expect.any(Number),
      }),
      'GET /punchout-sessions/ses-1 200',
    );
  });

  test('it should leave the query string out of the log', async () => {
    // Arrange
    const logger = fakeLogger();
    const server = await serverWith(logger);

    // Act
    await server.inject({ method: 'GET', url: '/punchout-sessions/ses-1?token=secret' });

    // Assert
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain('secret');
  });

  test('it should not log the health check', async () => {
    // Arrange
    const logger = fakeLogger();
    const server = await serverWith(logger);

    // Act
    await server.inject({ method: 'GET', url: '/health' });

    // Assert
    expect(logger.info).not.toHaveBeenCalled();
  });
});
