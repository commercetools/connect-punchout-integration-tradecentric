import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { ErrorBadGateway, ErrorNotFound } from '@core/libs/errors/app.error.js';
import { aCart, usd } from '@tests/helpers/cart.fixtures.js';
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
const CARTS = `${API_URL}/${PROJECT_KEY}/carts`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const cartApi = () =>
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
  }).cart;

describe('DefaultCartApi.get', () => {
  test('it should answer the cart with the id', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${CARTS}/cart-1`, () => HttpResponse.json(aCart({ id: 'cart-1' }))),
    );

    // Act
    const cart = await cartApi().get('cart-1');

    // Assert
    expect(cart.id).toBe('cart-1');
  });

  test('it should fail as not found when no cart has the id', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${CARTS}/cart-404`, () =>
        HttpResponse.json(
          { statusCode: 404, message: 'not found', errors: [{ code: 'ResourceNotFound', message: 'not found' }] },
          { status: 404 },
        ),
      ),
    );

    // Act
    const act = cartApi().get('cart-404');

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: ErrorNotFound, code: 'ResourceNotFound', httpStatus: 404 });
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${CARTS}/cart-1`, () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );

    // Act
    const act = cartApi().get('cart-1');

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'General',
      httpStatus: 500,
      message: 'commercetools failed',
      privateFields: expect.objectContaining({ message: 'boom' }),
    });
  });

  test('it should fail as a bad gateway when commercetools cannot be reached', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${CARTS}/cart-1`, () => HttpResponse.error()),
    );

    // Act
    const act = cartApi().get('cart-1');

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });
});

describe('DefaultCartApi.create', () => {
  test('it should post the draft and answer the new cart', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(CARTS, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(aCart({ id: 'cart-2' }), { status: 201 });
      }),
    );

    // Act
    const cart = await cartApi().create({ currency: 'USD', lineItems: [{ sku: 'SKU-1', quantity: 2 }] });

    // Assert
    expect(cart.id).toBe('cart-2');
    expect(bodies).toEqual([{ currency: 'USD', lineItems: [{ sku: 'SKU-1', quantity: 2 }] }]);
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools refuses the draft", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.post(CARTS, () => commercetoolsError(400, 'InvalidOperation', "The country 'XX' is not supported")),
    );

    // Act
    const act = cartApi().create({ currency: 'USD' });

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'InvalidOperation',
      httpStatus: 400,
      message: 'commercetools refused the request',
      privateFields: expect.objectContaining({ message: "The country 'XX' is not supported" }),
    });
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.post(CARTS, () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );

    // Act
    const act = cartApi().create({ currency: 'USD' });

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

describe('DefaultCartApi.update', () => {
  test('it should post the actions at the version and answer the updated cart', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(`${CARTS}/cart-2`, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(aCart({ id: 'cart-2', version: 4 }));
      }),
    );
    const actions = [{ action: 'setLineItemPrice' as const, lineItemId: 'li-1', externalPrice: usd(9000) }];

    // Act
    const cart = await cartApi().update({ id: 'cart-2', version: 3 }, actions);

    // Assert
    expect(cart.version).toBe(4);
    expect(bodies).toEqual([{ version: 3, actions }]);
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools refuses the actions", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.post(`${CARTS}/cart-2`, () => commercetoolsError(400, 'InvalidOperation', 'No line item li-9')),
    );

    // Act
    const act = cartApi().update({ id: 'cart-2', version: 3 }, []);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'InvalidOperation',
      httpStatus: 400,
      message: 'commercetools refused the request',
      privateFields: expect.objectContaining({ message: 'No line item li-9' }),
    });
  });
});

describe('DefaultCartApi.update with retryOnConflict', () => {
  const conflict = () => commercetoolsError(409, 'ConcurrentModification', 'Object [cart-2] has a different version');

  test('it should get the cart again and post the actions at its version when the version is outdated', async () => {
    // Arrange
    const bodies: unknown[] = [];
    let posts = 0;
    server.use(
      tokenEndpoint().handler,
      http.get(`${CARTS}/cart-2`, () => HttpResponse.json(aCart({ id: 'cart-2', version: 5 }))),
      http.post(`${CARTS}/cart-2`, async ({ request }) => {
        bodies.push(await request.json());
        posts += 1;

        return posts === 1 ? conflict() : HttpResponse.json(aCart({ id: 'cart-2', version: 6 }));
      }),
    );

    // Act
    const cart = await cartApi().update({ id: 'cart-2', version: 3 }, [{ action: 'freezeCart' }], {
      retryOnConflict: true,
    });

    // Assert
    expect(cart.version).toBe(6);
    expect(bodies).toEqual([
      { version: 3, actions: [{ action: 'freezeCart' }] },
      { version: 5, actions: [{ action: 'freezeCart' }] },
    ]);
  });

  test('it should answer the conflict when it is not asked to retry', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.post(`${CARTS}/cart-2`, () => conflict()),
    );

    // Act
    const act = cartApi().update({ id: 'cart-2', version: 3 }, [{ action: 'freezeCart' }]);

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: CommercetoolsApiError, httpStatus: 409 });
  });

  test('it should answer the conflict when the cart keeps changing', async () => {
    // Arrange
    let posts = 0;
    server.use(
      tokenEndpoint().handler,
      http.get(`${CARTS}/cart-2`, () => HttpResponse.json(aCart({ id: 'cart-2', version: 5 }))),
      http.post(`${CARTS}/cart-2`, () => {
        posts += 1;

        return conflict();
      }),
    );

    // Act
    const act = cartApi().update({ id: 'cart-2', version: 3 }, [{ action: 'freezeCart' }], { retryOnConflict: true });

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: CommercetoolsApiError, httpStatus: 409 });
    expect(posts).toBe(4);
  });

  test('it should not retry an error that is not a conflict', async () => {
    // Arrange
    let posts = 0;
    server.use(
      tokenEndpoint().handler,
      http.post(`${CARTS}/cart-2`, () => {
        posts += 1;

        return commercetoolsError(400, 'InvalidOperation', 'No line item li-9');
      }),
    );

    // Act
    const act = cartApi().update({ id: 'cart-2', version: 3 }, [], { retryOnConflict: true });

    // Assert
    await expect(act).rejects.toMatchObject({ code: 'InvalidOperation', httpStatus: 400 });
    expect(posts).toBe(1);
  });
});

describe('DefaultCartApi.delete', () => {
  test('it should delete the cart at its version', async () => {
    // Arrange
    const versions: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.delete(`${CARTS}/cart-2`, ({ request }) => {
        versions.push(new URL(request.url).searchParams.get('version'));

        return HttpResponse.json(aCart({ id: 'cart-2' }));
      }),
    );

    // Act
    await cartApi().delete({ id: 'cart-2', version: 5 });

    // Assert
    expect(versions).toEqual(['5']);
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.delete(`${CARTS}/cart-2`, () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );

    // Act
    const act = cartApi().delete({ id: 'cart-2', version: 5 });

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
