import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { anOrder } from '@tests/helpers/cart.fixtures.js';
import {
  AUTH_URL,
  CLIENT_ID,
  CLIENT_SECRET,
  commercetoolsError,
  PROJECT_KEY,
  SESSION_URL,
  tokenEndpoint,
} from '@tests/helpers/commercetools.mock.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const API_URL = 'https://api.ct.test';
const ORDERS = `${API_URL}/${PROJECT_KEY}/orders`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const orderApi = () =>
  new CommercetoolsClient({
    projectKey: PROJECT_KEY,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    scope: '',
    authUrl: AUTH_URL,
    apiUrl: API_URL,
    sessionUrl: SESSION_URL,
    correlationId: () => undefined,
    retry: { maxRetries: 0 },
  }).order;

describe('DefaultOrderApi.findByPurchaseOrderNumber', () => {
  test('it should look the order up by its purchase order number', async () => {
    // Arrange
    const wheres: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(ORDERS, ({ request }) => {
        wheres.push(new URL(request.url).searchParams.get('where'));

        return HttpResponse.json({
          results: [anOrder({ purchaseOrderNumber: 'PO-1' })],
          count: 1,
          offset: 0,
          limit: 1,
        });
      }),
    );

    // Act
    const order = await orderApi().findByPurchaseOrderNumber('PO-1');

    // Assert
    expect(order?.id).toBe('order-1');
    expect(wheres).toEqual(['purchaseOrderNumber="PO-1"']);
  });

  test('it should escape quotes, so the purchase order number cannot change the predicate', async () => {
    // Arrange
    const wheres: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(ORDERS, ({ request }) => {
        wheres.push(new URL(request.url).searchParams.get('where'));

        return HttpResponse.json({ results: [], count: 0, offset: 0, limit: 1 });
      }),
    );

    // Act
    await orderApi().findByPurchaseOrderNumber('PO" or id is defined or "\\');

    // Assert
    expect(wheres).toEqual(['purchaseOrderNumber="PO\\" or id is defined or \\"\\\\"']);
  });

  test('it should answer undefined when no order has the purchase order number', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(ORDERS, () => HttpResponse.json({ results: [], count: 0, offset: 0, limit: 1 })),
    );

    // Act
    const order = await orderApi().findByPurchaseOrderNumber('PO-404');

    // Assert
    expect(order).toBeUndefined();
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(ORDERS, () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );

    // Act
    const act = orderApi().findByPurchaseOrderNumber('PO-1');

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'General',
      httpStatus: 500,
      message: 'commercetools failed',
      privateFields: expect.objectContaining({ message: 'boom' }),
    });
  });
});

describe('DefaultOrderApi.createFromCart', () => {
  test('it should create the order from the cart at its version, with the order number', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(ORDERS, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(anOrder({ orderNumber: 'SO-1' }), { status: 201 });
      }),
    );

    // Act
    const order = await orderApi().createFromCart({ id: 'cart-2', version: 4 }, 'SO-1');

    // Assert
    expect(order.orderNumber).toBe('SO-1');
    expect(bodies).toEqual([{ cart: { typeId: 'cart', id: 'cart-2' }, version: 4, orderNumber: 'SO-1' }]);
  });

  test('it should leave the order number to commercetools when none is given', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(ORDERS, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(anOrder(), { status: 201 });
      }),
    );

    // Act
    await orderApi().createFromCart({ id: 'cart-2', version: 4 });

    // Assert
    expect(bodies).toEqual([{ cart: { typeId: 'cart', id: 'cart-2' }, version: 4 }]);
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools refuses the cart", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.post(ORDERS, () => commercetoolsError(400, 'OutOfStock', 'Some line items are out of stock')),
    );

    // Act
    const act = orderApi().createFromCart({ id: 'cart-2', version: 4 });

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'OutOfStock',
      httpStatus: 400,
      message: 'commercetools refused the request',
      privateFields: expect.objectContaining({ message: 'Some line items are out of stock' }),
    });
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.post(ORDERS, () => HttpResponse.json({ message: 'boom' }, { status: 503 })),
    );

    // Act
    const act = orderApi().createFromCart({ id: 'cart-2', version: 4 });

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'General',
      httpStatus: 503,
      message: 'commercetools failed',
      privateFields: expect.objectContaining({ message: 'boom' }),
    });
  });
});
