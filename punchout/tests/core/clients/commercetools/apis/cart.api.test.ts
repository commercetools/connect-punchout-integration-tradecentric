import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { ErrorGeneral, ErrorNotFound } from '@core/libs/errors/app.error.js';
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

  test("it should keep commercetools' error when commercetools fails", async () => {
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
      message: 'boom',
    });
  });

  test('it should fail as a general error when commercetools cannot be reached', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${CARTS}/cart-1`, () => HttpResponse.error()),
    );

    // Act
    const act = cartApi().get('cart-1');

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorGeneral);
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

  test("it should keep commercetools' error when commercetools refuses the draft", async () => {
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
      message: "The country 'XX' is not supported",
    });
  });

  test("it should keep commercetools' error when commercetools fails", async () => {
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
      message: 'boom',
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

  test("it should keep commercetools' error when commercetools refuses the actions", async () => {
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
      message: 'No line item li-9',
    });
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

  test("it should keep commercetools' error when commercetools fails", async () => {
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
      message: 'boom',
    });
  });
});
