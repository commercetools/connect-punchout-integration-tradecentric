import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { aCart } from '@tests/helpers/cart.fixtures.js';
import { aSession } from '@tests/helpers/commercetools.mock.js';
import { MERCHANT_INBOUND_API_KEY } from '@tests/helpers/config.helper.js';
import {
  aConnector,
  aPunchoutService,
  createTestServer,
  fakeCartApi,
  fakeLogger,
  fakePunchoutGatewayService,
  fakeSessionApi,
  freezeCartsOnUpdate,
} from '@tests/helpers/server.helper.js';

const auth = { 'x-api-key': MERCHANT_INBOUND_API_KEY };

const validCart = {
  id: 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff',
  lineItems: [{ id: 'li-1', leadTimeDays: 3, product: { classification: '24101600' } }],
};

const app = async (logger: Logger = fakeLogger(), cartFailure?: Error) => {
  const sessionApi = fakeSessionApi();
  vi.mocked(sessionApi.get).mockResolvedValue(
    aSession({
      id: 'ses-1',
      expiryAt: '2026-10-29T11:00:00.000Z',
      customer: { customerRef: { id: 'cus-1' } },
      metadata: {
        punchout: {
          operation: 'create',
          customer: { email: 'contact@buyer.com' },
          externalSessionId: 'pos-1',
          additionalData: {},
        },
      },
    }),
  );
  const punchoutGatewayService = fakePunchoutGatewayService();
  vi.mocked(punchoutGatewayService.sendCart).mockResolvedValue({ redirectUrl: 'https://tc.test/return' });
  vi.mocked(sessionApi.update).mockResolvedValue(aSession());
  const cartApi = fakeCartApi();
  if (cartFailure) {
    vi.mocked(cartApi.get).mockRejectedValue(cartFailure);
  } else {
    vi.mocked(cartApi.get).mockResolvedValue(aCart());
    freezeCartsOnUpdate(cartApi);
  }
  const punchoutService = aPunchoutService({ logger, sessionApi, cartApi, punchoutGatewayService });
  return createTestServer(logger, aConnector({ punchoutService }));
};

describe('punchout session routes', () => {
  test('it should answer 415 in the commercetools error format for a content type it cannot read', async () => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/punchout-sessions/ses-1/carts',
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
    ['POST', '/punchout-sessions/ses-1/carts', validCart],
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
      customer: { id: 'cus-1', email: 'contact@buyer.com' },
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
      url: '/punchout-sessions/ses-1/carts',
      headers: auth,
      payload: validCart,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ redirectUrl: 'https://tc.test/return' });
  });

  test("it should answer a commercetools 5xx with commercetools' code and status, and a generic message", async () => {
    // Arrange
    const failure = new CommercetoolsApiError({
      statusCode: 503,
      body: {
        message: 'Service unavailable',
        errors: [{ code: 'ServiceUnavailable', message: 'Service unavailable' }],
      },
    });
    const server = await app(fakeLogger(), failure);

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/punchout-sessions/ses-1/carts',
      headers: auth,
      payload: validCart,
    });

    // Assert
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      statusCode: 503,
      message: 'Internal server error',
      errors: [{ code: 'ServiceUnavailable', message: 'Internal server error' }],
    });
  });

  test.each([
    ['no cart id', { lineItems: validCart.lineItems }],
    ['the lines of the former body', { currency: 'USD', lines: [{ lineId: 'li-1', sku: 'SKU-1' }] }],
    ['the cart id under its former name', { cartId: validCart.id, lineItems: validCart.lineItems }],
    ['a line without its id', { ...validCart, lineItems: [{ product: { classification: '24101600' } }] }],
    ['a lead time that is not a whole number', { ...validCart, lineItems: [{ id: 'li-1', leadTimeDays: 1.5 }] }],
    ['more lines than the limit', { ...validCart, lineItems: Array(1001).fill({ id: 'li-1' }) }],
    [
      'a field longer than its limit',
      { ...validCart, lineItems: [{ id: 'li-1', product: { classification: 'x'.repeat(256) } }] },
    ],
  ])('it should refuse a cart transfer with %s', async (_case, payload) => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/punchout-sessions/ses-1/carts',
      headers: auth,
      payload,
    });

    // Assert
    expect(response.statusCode).toBe(400);
  });
});
