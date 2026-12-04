import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { ErrorInvalidInput, ErrorNotFound, ErrorUnauthorized } from '@core/libs/errors/app.error.js';
import { aConnector, aPunchoutService, createTestServer, fakeLogger } from '@tests/helpers/server.helper.js';
import {
  aPunchOut2GoSetupRequest,
  aPurchaseOrder,
  aSandboxSetupRequest,
  aSetupRequest,
} from '@tests/helpers/tradecentric.fixtures.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';

const API_KEY = 'tradecentric-api-key-0123456789abcdef';
const auth = { 'x-api-key': API_KEY };

const app = async () => {
  const logger = fakeLogger();
  const punchoutService = aPunchoutService({ logger });

  vi.spyOn(punchoutService, 'createPunchoutSession').mockResolvedValue({
    startUrl: 'https://shop.test/punchout/start?session=ses-1',
  });
  vi.spyOn(punchoutService, 'createPurchaseOrder').mockResolvedValue({ orderId: 'order-1' });

  const tradeCentricService = new TradeCentricService({
    tradeCentricClient: new TradeCentricClient({ apiUrl: 'https://connect.tradecentric.com', timeoutMs: 1_000 }),
    merchantErrorUrl: 'https://shop.test/punchout/error',
    punchoutService: () => punchoutService,
  });

  const server = await createTestServer(logger, aConnector({ punchoutService, tradeCentricService }));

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

  test('it should accept the session request of the PunchOut2Go test client', async () => {
    // Arrange
    const { server, punchoutService } = await app();

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/punchout-sessions',
      headers: auth,
      payload: aPunchOut2GoSetupRequest(),
    });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'create',
        externalSessionId: 'je6ae8af6217ffc',
        customer: { email: 'jane.doe@example.com', name: 'Jane Doe', externalId: 'jane.doe' },
      }),
    );
  });

  test('it should accept a session request without an operation and create the session', async () => {
    // Arrange
    const { server, punchoutService } = await app();
    const payload = aSetupRequest();
    delete payload.params.body.operation;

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
    vi.mocked(punchoutService.createPunchoutSession).mockRejectedValue(new ErrorNotFound('customer', 'jane.doe'));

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

  test("it should answer any other session error with the merchant's error page, as TradeCentric expects", async () => {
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
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      start_url: 'https://shop.test/punchout/error?error=unknown_error',
      message: 'The punchout session could not be created',
    });
  });

  test('it should refuse a request without the TradeCentric API key', async () => {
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

  test("it should answer a commercetools error in TradeCentric's format, with commercetools' status and a message of the connector", async () => {
    // Arrange
    const { server, punchoutService } = await app();
    vi.mocked(punchoutService.createPurchaseOrder).mockRejectedValue(
      new CommercetoolsApiError({
        statusCode: 400,
        body: { message: 'Some line items are out of stock', errors: [{ code: 'OutOfStock' }] },
      }),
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
    expect(response.json()).toEqual({ error: 'commercetools refused the request' });
  });

  test("it should answer a 5xx in TradeCentric's format with a generic message", async () => {
    // Arrange
    const { server, punchoutService } = await app();
    vi.mocked(punchoutService.createPurchaseOrder).mockRejectedValue(
      new CommercetoolsApiError({ statusCode: 500, body: { message: 'boom' } }),
    );

    // Act
    const response = await server.inject({
      method: 'POST',
      url: '/tradecentric/purchase-orders',
      headers: auth,
      payload: aPurchaseOrder(),
    });

    // Assert
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'Internal server error' });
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
