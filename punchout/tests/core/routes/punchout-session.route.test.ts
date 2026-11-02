import type { Logger } from '@core/libs/logger/logger.type.js';
import { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import { punchoutSessionRoute } from '@core/routes/punchout-session.route.js';
import { aSession } from '@tests/helpers/commercetools.mock.js';
import { MERCHANT_INBOUND_API_KEY } from '@tests/helpers/config.helper.js';
import {
  aPunchoutService,
  createTestServer,
  fakeLogger,
  fakePunchoutGatewayService,
  fakeSessionApi,
} from '@tests/helpers/server.helper.js';

const auth = { 'x-api-key': MERCHANT_INBOUND_API_KEY };

const validCart = {
  currency: 'USD',
  lines: [{ lineId: 'li-1', sku: 'SKU-1', quantity: 2, unitPrice: 10.5, description: 'Crane hook' }],
};

const app = async (logger: Logger = fakeLogger()) => {
  const sessionApi = fakeSessionApi();
  vi.mocked(sessionApi.get).mockResolvedValue(
    aSession({
      id: 'ses-1',
      expiryAt: '2026-10-29T11:00:00.000Z',
      customer: { customerRef: { id: 'cus-1' } },
      metadata: {
        punchout: {
          operation: 'create',
          buyer: { email: 'contact@buyer.com' },
          returnUrl: 'https://connect.tradecentric.com/gateway/link/api/id/pos-1',
          externalSessionId: 'pos-1',
          extras: {},
        },
      },
    }),
  );
  const punchoutGatewayService = fakePunchoutGatewayService();
  vi.mocked(punchoutGatewayService.sendCartTransfer).mockResolvedValue({ redirectUrl: 'https://tc.test/return' });
  const punchoutService = aPunchoutService({ logger, sessionApi, punchoutGatewayService });
  const server = await createTestServer(logger);

  await server.register(punchoutSessionRoute, {
    apiKeyAuthHook: new ApiKeyAuthenticationHook(MERCHANT_INBOUND_API_KEY),
    punchoutService,
  });

  return server;
};

describe('punchout session routes', () => {
  test('it should answer 415 in the commercetools error format for a content type it cannot read', async () => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/punchout-sessions/ses-1/cart-transfers',
      headers: { ...auth, 'content-type': 'application/xml' },
      payload: '<cart />',
    });

    // Assert
    expect(response.statusCode).toBe(415);
    expect(response.json()).toMatchObject({
      statusCode: 415,
      message: 'Unsupported Media Type',
      errors: [{ code: 'InvalidInput', message: 'Unsupported Media Type' }],
    });
  });

  test.each([
    ['GET', '/punchout-sessions/ses-1', undefined],
    ['POST', '/punchout-sessions/ses-1/cart-transfers', validCart],
  ] as const)('it should refuse %s %s without the merchant API key', async (method, url, payload) => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({ method, url, ...(payload ? { payload } : {}) });

    // Assert
    expect(response.statusCode).toBe(401);
  });

  test('it should answer the session at the start url', async () => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({ method: 'GET', url: '/punchout-sessions/ses-1', headers: auth });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: 'ses-1',
      operation: 'create',
      customerId: 'cus-1',
      buyer: { email: 'contact@buyer.com' },
      returnUrl: 'https://connect.tradecentric.com/gateway/link/api/id/pos-1',
      externalSessionId: 'pos-1',
      expiresAt: '2026-10-29T11:00:00.000Z',
    });
  });

  test('it should transfer the cart and answer where to send the browser', async () => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/punchout-sessions/ses-1/cart-transfers',
      headers: auth,
      payload: validCart,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ redirectUrl: 'https://tc.test/return' });
  });

  test.each([
    ['a line without its fields', { currency: 'USD', lines: [{ sku: 'SKU-1' }] }],
    ['a currency that is not an ISO code', { ...validCart, currency: 'us$' }],
    ['more lines than the limit', { ...validCart, lines: Array(1001).fill(validCart.lines[0]) }],
    ['a field longer than its limit', { ...validCart, lines: [{ ...validCart.lines[0], sku: 'x'.repeat(256) }] }],
  ])('it should refuse a cart transfer with %s', async (_case, payload) => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/punchout-sessions/ses-1/cart-transfers',
      headers: auth,
      payload,
    });

    // Assert
    expect(response.statusCode).toBe(400);
  });
});
