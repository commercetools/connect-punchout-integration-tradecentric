import { ErrorInvalidInput, ErrorPunchoutRefused, ErrorUnauthorized } from '@core/libs/errors/app.error.js';
import { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import { aPunchoutService, createTestServer, fakeLogger } from '@tests/helpers/server.helper.js';
import {
  aPunchOut2GoSetupRequest,
  aPurchaseOrder,
  aSandboxSetupRequest,
  aSetupRequest,
} from '@tests/helpers/tradecentric.fixtures.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { tradeCentricRoute } from '@tradecentric/tradecentric.route.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';

const API_KEY = 'tradecentric-api-key-0123456789abcdef';
const auth = { 'x-api-key': API_KEY };

const app = async () => {
  const logger = fakeLogger();
  const punchoutService = aPunchoutService({ logger });
  const server = await createTestServer(logger);

  vi.spyOn(punchoutService, 'createPunchoutSession').mockResolvedValue({
    startUrl: 'https://shop.test/punchout/start?session=ses-1',
  });
  vi.spyOn(punchoutService, 'createPurchaseOrder').mockResolvedValue({ orderId: 'order-1' });

  const tradeCentricService = new TradeCentricService({
    tradeCentricClient: new TradeCentricClient({ apiUrl: 'https://connect.tradecentric.com', timeoutMs: 1_000 }),
    punchoutService: () => punchoutService,
  });

  await server.register(tradeCentricRoute, {
    prefix: '/tradecentric',
    apiKeyAuthHook: new ApiKeyAuthenticationHook(API_KEY),
    tradeCentricService,
    logger,
  });

  return { server, punchoutService };
};

describe('POST /tradecentric/punchout-sessions', () => {
  test('it should create a session from the mapped request and answer the start url', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: aSetupRequest(),
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ start_url: 'https://shop.test/punchout/start?session=ses-1' });
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ externalSessionId: 'ABCD1234efg567' }),
    );
  });

  test('it should accept a session request as the TradeCentric sandbox sends it', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: aSandboxSetupRequest(),
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ externalSessionId: 'fV6ae1e2e82fa51' }),
    );
  });

  test('it should read a JSON body that TradeCentric sends as a form', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' },
      payload: JSON.stringify(aSetupRequest()),
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ externalSessionId: 'ABCD1234efg567' }),
    );
  });

  test('it should answer 415 for a content type it cannot read', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: { ...auth, 'content-type': 'application/xml' },
      payload: '<setuprequest />',
    });

    // Assert
    expect(response.statusCode).toBe(415);
    expect(response.json()).toEqual({ message: 'Unsupported Media Type' });
    expect(punchoutService.createPunchoutSession).not.toHaveBeenCalled();
  });

  test('it should accept the session request of the PunchOut2Go test client, sent as a form', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' },
      payload: JSON.stringify(aPunchOut2GoSetupRequest()),
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'create',
        externalSessionId: 'je6ae8af6217ffc',
        buyer: { email: 'david.sanchez@commercetools.com', name: 'David Sanchez', uniqueId: 'david.sanchez' },
      }),
    );
  });

  test('it should answer 400 when the form body is not JSON', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'pos=ABCD1234efg567&operation=create',
    });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ message: expect.any(String) });
    expect(punchoutService.createPunchoutSession).not.toHaveBeenCalled();
  });

  test('it should accept a session request without an operation and create the session', async () => {
    // Arrange
    const { server, punchoutService } = await app();
    const payload = aSetupRequest();
    delete payload.operation;

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'create' }),
    );
  });

  test("it should answer a refused session with the merchant's error page, as TradeCentric expects", async () => {
    // Arrange
    const { server, punchoutService } = await app();
    vi.mocked(punchoutService.createPunchoutSession).mockRejectedValue(
      new ErrorPunchoutRefused(
        'The buyer is not a customer of the merchant',
        'https://shop.test/punchout/error?error=unknown_buyer',
      ),
    );

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: aSetupRequest(),
    });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      start_url: 'https://shop.test/punchout/error?error=unknown_buyer',
      message: 'The buyer is not a customer of the merchant',
    });
  });

  test("it should answer a refusal in TradeCentric's format", async () => {
    // Arrange
    const { server, punchoutService } = await app();
    vi.mocked(punchoutService.createPunchoutSession).mockRejectedValue(new ErrorUnauthorized('Unknown buyer'));

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: aSetupRequest(),
    });

    // Assert
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Unknown buyer' });
  });

  // TODO: restore with the API key check, once TradeCentric sends the x-api-key header.
  test.skip('it should refuse a request without the TradeCentric API key', async () => {
    // Arrange
    const { server } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      payload: aSetupRequest(),
    });

    // Assert
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Unauthorized' });
  });

  test('it should refuse a request without a return url', async () => {
    // Arrange
    const { server } = await app();
    const { return_url: _omitted, ...request } = aSetupRequest();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: request,
    });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json()).toHaveProperty('message');
  });
  test('it should refuse a return url that is not a URL', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: { ...aSetupRequest(), return_url: 'not a url' },
    });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ message: 'return_url is not a valid URL' });
    expect(punchoutService.createPunchoutSession).not.toHaveBeenCalled();
  });

  test('it should refuse a field longer than its limit', async () => {
    // Arrange
    const { server } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: { ...aSetupRequest(), pos: 'x'.repeat(256) },
    });

    // Assert
    expect(response.statusCode).toBe(400);
  });
});

describe('POST /tradecentric/purchase-orders', () => {
  test('it should hand the mapped order to the service and answer the order id', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/purchase-orders',
      headers: auth,
      payload: aPurchaseOrder(),
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ order_id: 'order-1' });
    expect(punchoutService.createPurchaseOrder).toHaveBeenCalledWith(expect.objectContaining({ poNumber: 'PO-123' }));
  });

  test('it should read a JSON body that TradeCentric sends as a form', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/purchase-orders',
      headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' },
      payload: JSON.stringify(aPurchaseOrder()),
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(punchoutService.createPurchaseOrder).toHaveBeenCalledWith(expect.objectContaining({ poNumber: 'PO-123' }));
  });

  test("it should answer a refused order in TradeCentric's format", async () => {
    // Arrange
    const { server, punchoutService } = await app();
    vi.mocked(punchoutService.createPurchaseOrder).mockRejectedValue(
      new ErrorInvalidInput('SKU 45L017 is discontinued'),
    );

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/purchase-orders',
      headers: auth,
      payload: aPurchaseOrder(),
    });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'SKU 45L017 is discontinued' });
  });

  test('it should refuse an order without lines', async () => {
    // Arrange
    const { server } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/purchase-orders',
      headers: auth,
      payload: { ...aPurchaseOrder(), items: [] },
    });

    // Assert
    expect(response.statusCode).toBe(400);
    expect(response.json()).toHaveProperty('error');
  });

  test('it should refuse an order with more lines than the limit', async () => {
    // Arrange
    const { server } = await app();
    const order = aPurchaseOrder();
    const line = order.items[0];

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/purchase-orders',
      headers: auth,
      payload: { ...order, items: Array.from({ length: 1001 }, () => line) },
    });

    // Assert
    expect(response.statusCode).toBe(400);
  });
});
