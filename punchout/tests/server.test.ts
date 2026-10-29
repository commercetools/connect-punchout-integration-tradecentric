import { MERCHANT_INBOUND_API_KEY, testEnvironment } from '@tests/helpers/config.helper.js';
import { fakeLogger } from '@tests/helpers/server.helper.js';
import { createApp } from '@/app.js';
import { buildServer } from '@/server.js';

const server = () => buildServer(createApp({ env: testEnvironment(), logger: fakeLogger() }));

describe('buildServer', () => {
  test('it should answer the health check', async () => {
    // Act
    const response = await (await server()).inject({ method: 'GET', url: '/health' });

    // Assert
    expect(response.statusCode).toBe(200);
  });

  test.each([
    ['GET', '/punchout-sessions/ses-1', MERCHANT_INBOUND_API_KEY],
    ['POST', '/purchase-orders/po-1/acks', MERCHANT_INBOUND_API_KEY],
    // TODO: restore once TradeCentric sends the x-api-key header.
    // ['POST', '/tradecentric/punchout-sessions', TRADECENTRIC_INBOUND_API_KEY],
    // ['POST', '/tradecentric/purchase-orders', TRADECENTRIC_INBOUND_API_KEY],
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
