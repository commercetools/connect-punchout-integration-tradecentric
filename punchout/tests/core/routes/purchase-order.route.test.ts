import { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import { purchaseOrderRoute } from '@core/routes/purchase-order.route.js';
import { MERCHANT_INBOUND_API_KEY } from '@tests/helpers/config.helper.js';
import { aPunchoutService, createTestServer, fakeLogger } from '@tests/helpers/server.helper.js';

const auth = { 'x-api-key': MERCHANT_INBOUND_API_KEY };

const validAck = {
  status: 'accepted',
  orderId: 'order-1',
  lines: [{ lineNumber: '1', status: 'accepted', quantity: 2 }],
};

const app = async () => {
  const logger = fakeLogger();
  const punchoutService = aPunchoutService({ logger });
  const server = await createTestServer(logger);

  await server.register(purchaseOrderRoute, {
    apiKeyAuthHook: new ApiKeyAuthenticationHook(MERCHANT_INBOUND_API_KEY),
    punchoutService,
  });

  return server;
};

describe('POST /purchase-orders/:id/acks', () => {
  test('it should refuse an ack without the merchant API key', async () => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({ method: 'POST', url: '/purchase-orders/po-1/acks', payload: validAck });

    // Assert
    expect(response.statusCode).toBe(401);
  });

  test('it should answer as not implemented yet', async () => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/purchase-orders/po-1/acks',
      headers: auth,
      payload: validAck,
    });

    // Assert
    expect(response.statusCode).toBe(501);
    expect(response.json().errors[0]).toMatchObject({ code: 'NotImplemented' });
  });

  test('it should refuse an ack with an unknown status', async () => {
    // Arrange
    const server = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/purchase-orders/po-1/acks',
      headers: auth,
      payload: { ...validAck, status: 'maybe' },
    });

    // Assert
    expect(response.statusCode).toBe(400);
  });
});
