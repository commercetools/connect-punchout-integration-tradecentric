import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { ErrorGeneral, ErrorNotFound } from '@core/libs/errors/app.error.js';
import { aCart } from '@tests/helpers/cart.fixtures.js';
import {
  AUTH_URL,
  CLIENT_ID,
  CLIENT_SECRET,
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
