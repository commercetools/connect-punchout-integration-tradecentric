import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { ErrorGeneral, ErrorInvalidInput } from '@core/libs/errors/app.error.js';
import { describeError } from '@core/libs/errors/describe-error.js';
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
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const commercetoolsClient = () =>
  new CommercetoolsClient({
    projectKey: PROJECT_KEY,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    scope: '',
    authUrl: AUTH_URL,
    apiUrl: API_URL,
    sessionUrl: SESSION_URL,
    correlationId: () => 'corr-1',
  });

describe('describeError', () => {
  test('it should keep the code, status and message of an application error, and describe its cause', () => {
    // Arrange
    const error = new ErrorGeneral('The order could not be created', { cause: new TypeError('fetch failed') });

    // Act
    const description = describeError(error);

    // Assert
    expect(description).toEqual({
      name: 'ErrorGeneral',
      code: 'General',
      httpStatus: 500,
      message: 'The order could not be created',
      cause: { name: 'TypeError', message: 'fetch failed', stack: expect.any(String) },
    });
  });

  test('it should keep only the status, the codes and the correlation id of an HTTP error', () => {
    // Arrange
    const error = Object.assign(new Error('URI not found: /customers?where=lowercaseEmail%3D%22jane%40acme.test%22'), {
      statusCode: 400,
      code: 'InvalidInput',
      headers: { 'x-correlation-id': ['corr-1'] },
      body: { message: 'jane@acme.test', errors: [{ code: 'InvalidInput', message: 'jane@acme.test' }] },
      uri: '/customers?where=lowercaseEmail%3D%22jane%40acme.test%22',
      originalRequest: { body: { shippingAddress: { streetName: 'Main Street' } } },
    });

    // Act
    const description = describeError(error);

    // Assert
    expect(description).toEqual({
      name: 'Error',
      code: 'InvalidInput',
      statusCode: 400,
      errorCodes: ['InvalidInput'],
      correlationId: 'corr-1',
    });
  });

  test('it should keep nothing but the type of a value that is not an error', () => {
    // Arrange
    const reason = 'jane@acme.test';

    // Act
    const description = describeError(reason);

    // Assert
    expect(description).toEqual({ name: 'string' });
  });

  test('it should stop at five causes deep', () => {
    // Arrange
    const loop = new ErrorInvalidInput('loop');
    Object.defineProperty(loop, 'cause', { value: loop });

    // Act
    const description = describeError(loop);

    // Assert
    expect(JSON.stringify(description).match(/"loop"/g)).toHaveLength(6);
  });

  test('it should leave the buyer email and the request out of a failed commercetools call', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${API_URL}/${PROJECT_KEY}/customers`, () =>
        HttpResponse.json(
          { statusCode: 500, message: 'boom', errors: [{ code: 'General', message: 'boom' }] },
          { status: 500, headers: { 'x-correlation-id': 'corr-1' } },
        ),
      ),
    );

    // Act
    const error = await commercetoolsClient()
      .customer.findByEmail('jane.doe@example.com')
      .catch((failure: unknown) => failure);

    // Assert
    expect(error).toBeInstanceOf(CommercetoolsApiError);
    const description = JSON.stringify(describeError(error));
    expect(description).not.toContain('jane.doe');
    expect(description).not.toContain('jane.doe%40example.com');
    expect(description).not.toContain('boom');
    expect(describeError(error)).toMatchObject({
      code: 'General',
      httpStatus: 500,
      cause: { statusCode: 500, errorCodes: ['General'], correlationId: 'corr-1' },
    });
  });
});
