import { ErrorInvalidInput, ErrorNotFound } from '@core/libs/errors/app.error.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { MERCHANT_INBOUND_API_KEY, TRADECENTRIC_INBOUND_API_KEY } from '@tests/helpers/config.helper.js';
import { createTestServer } from '@tests/helpers/server.helper.js';
import type { FastifyInstance } from 'fastify';
import Type from 'typebox';
import { createApp } from '@/app.js';
import { createServer } from '@/server.js';

const fakeLogger = (): Logger => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

const serverWithRoutes = async (logger: Logger = fakeLogger()): Promise<FastifyInstance> => {
  const server = await createTestServer(logger);
  server.get('/boom/known', async () => {
    throw new ErrorNotFound('purchase order', 'po-1', { privateFields: { cartId: 'cart-1' } });
  });
  server.get('/boom/fields', async () => {
    throw new ErrorInvalidInput('The cart is empty', { fields: { field: 'items' } });
  });
  server.get('/boom/unknown', async () => {
    throw new Error('database password is hunter2');
  });
  server.post('/validated', { schema: { body: Type.Object({ quantity: Type.Number() }) } }, async () => ({ ok: true }));
  server.get('/context', async (request) => ({ correlationId: request.correlationId }));

  return server;
};

describe('createServer', () => {
  test('it should answer the health check', async () => {
    // Arrange
    const server = await serverWithRoutes();

    // Act
    const response = await server.inject({ method: 'GET', url: '/health' });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'UP' });
  });

  test('it should keep the correlation id the caller sends', async () => {
    // Arrange
    const server = await serverWithRoutes();

    // Act
    const response = await server.inject({ method: 'GET', url: '/context', headers: { 'x-correlation-id': 'corr-1' } });

    // Assert
    expect(response.json()).toEqual({ correlationId: 'corr-1' });
    expect(response.headers['x-correlation-id']).toBe('corr-1');
  });

  test('it should create a correlation id when the caller sends none', async () => {
    // Arrange
    const server = await serverWithRoutes();

    // Act
    const response = await server.inject({ method: 'GET', url: '/context' });

    // Assert
    const { correlationId } = response.json();
    expect(correlationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers['x-correlation-id']).toBe(correlationId);
  });

  test('it should answer an application error in the commercetools error format', async () => {
    // Arrange
    const server = await serverWithRoutes();

    // Act
    const response = await server.inject({ method: 'GET', url: '/boom/known' });

    // Assert
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      statusCode: 404,
      message: "The purchase order with id 'po-1' was not found",
      errors: [{ code: 'ResourceNotFound', message: "The purchase order with id 'po-1' was not found" }],
    });
  });

  test('it should add the public fields of an error to its entry', async () => {
    // Arrange
    const server = await serverWithRoutes();

    // Act
    const response = await server.inject({ method: 'GET', url: '/boom/fields' });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json().errors).toEqual([{ code: 'InvalidInput', message: 'The cart is empty', field: 'items' }]);
  });

  test('it should log the private fields of an error without answering them', async () => {
    // Arrange
    const logger = fakeLogger();
    const server = await serverWithRoutes(logger);

    // Act
    const response = await server.inject({ method: 'GET', url: '/boom/known' });

    // Assert
    expect(response.body).not.toContain('cart-1');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ privateFields: { cartId: 'cart-1' } }),
      expect.any(String),
    );
  });

  test('it should answer a schema violation as invalid input', async () => {
    // Arrange
    const server = await serverWithRoutes();

    // Act
    const response = await server.inject({ method: 'POST', url: '/validated', payload: { quantity: 'two' } });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json().errors[0]).toMatchObject({ code: 'InvalidInput' });
  });

  test('it should hide the details of an unexpected error and log them', async () => {
    // Arrange
    const logger = fakeLogger();
    const server = await serverWithRoutes(logger);

    // Act
    const response = await server.inject({ method: 'GET', url: '/boom/unknown' });

    // Assert
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      statusCode: 500,
      message: 'Internal server error',
      errors: [{ code: 'General', message: 'Internal server error' }],
    });
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: 'General', cause: expect.objectContaining({ name: 'Error' }) }),
      }),
      expect.any(String),
    );
  });

  test('it should answer an unknown route as not found', async () => {
    // Arrange
    const server = await serverWithRoutes();

    // Act
    const response = await server.inject({ method: 'GET', url: '/nowhere' });

    // Assert
    expect(response.statusCode).toBe(404);
    expect(response.json().errors[0]).toMatchObject({ code: 'ResourceNotFound' });
  });

  test('it should log every request it serves', async () => {
    // Arrange
    const logger = fakeLogger();
    const server = await serverWithRoutes(logger);

    // Act
    await server.inject({ method: 'GET', url: '/context' });

    // Assert
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/context', statusCode: 200 }),
      'GET /context 200',
    );
  });
});

const server = () => createServer(createApp());

describe('createServer with the connector routes', () => {
  test('it should answer the health check', async () => {
    // Act
    const response = await (await server()).inject({ method: 'GET', url: '/health' });

    // Assert
    expect(response.statusCode).toBe(200);
  });

  test.each([
    ['GET', '/punchout-sessions/ses-1', MERCHANT_INBOUND_API_KEY],
    ['POST', '/tradecentric/punchout-sessions', TRADECENTRIC_INBOUND_API_KEY],
    ['POST', '/tradecentric/purchase-orders', TRADECENTRIC_INBOUND_API_KEY],
  ] as const)('it should mount %s %s behind its API key', async (method, url, apiKey) => {
    // Arrange
    const instance = await server();

    // Act
    const withoutKey = await instance.inject({ method, url });
    const withOtherKey = await instance.inject({ method, url, headers: { 'x-api-key': `${apiKey}-other` } });

    // Assert
    expect(withoutKey.statusCode).toBe(401);
    expect(withOtherKey.statusCode).toBe(401);
  });
});
