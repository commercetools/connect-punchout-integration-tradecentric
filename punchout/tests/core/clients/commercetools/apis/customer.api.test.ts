import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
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
const CUSTOMERS = `${API_URL}/${PROJECT_KEY}/customers`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const customerApi = () =>
  new CommercetoolsClient({
    projectKey: PROJECT_KEY,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    scope: '',
    authUrl: AUTH_URL,
    apiUrl: API_URL,
    sessionUrl: SESSION_URL,
    correlationId: () => undefined,
  }).customer;

const A_UUID = '3d6c9c1a-5b1e-4f1e-9a57-0c8f2d1e7b11';
const aCustomer = { id: 'cus-1', version: 1, email: 'Contact@Buyer.com' };

describe('DefaultCustomerApi.findByIdOrKey', () => {
  test('it should look the customer up by id or key in one query when the text is a UUID', async () => {
    // Arrange
    const wheres: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, ({ request }) => {
        wheres.push(new URL(request.url).searchParams.get('where'));

        return HttpResponse.json({ results: [aCustomer], count: 1, offset: 0, limit: 1 });
      }),
    );

    // Act
    const customer = await customerApi().findByIdOrKey(A_UUID);

    // Assert
    expect(customer?.id).toBe('cus-1');
    expect(wheres).toEqual([`id="${A_UUID}" or key="${A_UUID}"`]);
  });

  test('it should look the customer up by key only when the text is not a UUID, as an id predicate needs one', async () => {
    // Arrange
    const wheres: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, ({ request }) => {
        wheres.push(new URL(request.url).searchParams.get('where'));

        return HttpResponse.json({ results: [aCustomer], count: 1, offset: 0, limit: 1 });
      }),
    );

    // Act
    await customerApi().findByIdOrKey('jane.doe');

    // Assert
    expect(wheres).toEqual(['key="jane.doe"']);
  });

  test('it should answer undefined when no customer has the id or key', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, () => HttpResponse.json({ results: [], count: 0, offset: 0, limit: 1 })),
    );

    // Act
    const customer = await customerApi().findByIdOrKey('nobody');

    // Assert
    expect(customer).toBeUndefined();
  });

  test('it should escape quotes, so the id cannot change the predicate', async () => {
    // Arrange
    const wheres: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, ({ request }) => {
        wheres.push(new URL(request.url).searchParams.get('where'));

        return HttpResponse.json({ results: [], count: 0, offset: 0, limit: 1 });
      }),
    );

    // Act
    await customerApi().findByIdOrKey('a" or id is defined or id="b');

    // Assert
    expect(wheres).toEqual(['key="a\\" or id is defined or id=\\"b"']);
  });
});

describe('DefaultCustomerApi.findByEmail', () => {
  test('it should look the customer up by its lowercased email', async () => {
    // Arrange
    const queries: URLSearchParams[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, ({ request }) => {
        queries.push(new URL(request.url).searchParams);

        return HttpResponse.json({ results: [aCustomer], count: 1, offset: 0, limit: 1 });
      }),
    );

    // Act
    const customer = await customerApi().findByEmail('Contact@Buyer.com');

    // Assert
    expect(customer?.id).toBe('cus-1');
    expect(queries.map((query) => query.get('where'))).toEqual(['lowercaseEmail="contact@buyer.com"']);
    expect(queries.map((query) => query.get('withTotal'))).toEqual(['false']);
  });

  test('it should answer undefined when no customer has the email', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, () => HttpResponse.json({ results: [], count: 0, offset: 0, limit: 1 })),
    );

    // Act
    const customer = await customerApi().findByEmail('nobody@buyer.com');

    // Assert
    expect(customer).toBeUndefined();
  });

  test('it should escape quotes, so the email cannot change the predicate', async () => {
    // Arrange
    const wheres: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, ({ request }) => {
        wheres.push(new URL(request.url).searchParams.get('where'));

        return HttpResponse.json({ results: [], count: 0, offset: 0, limit: 1 });
      }),
    );

    // Act
    await customerApi().findByEmail('a" or email is defined or email="b');

    // Assert
    expect(wheres).toEqual(['lowercaseEmail="a\\" or email is defined or email=\\"b"']);
  });

  test("it should keep commercetools' code and status, and log its message, when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(CUSTOMERS, () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );

    // Act
    const act = customerApi().findByEmail('contact@buyer.com');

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
