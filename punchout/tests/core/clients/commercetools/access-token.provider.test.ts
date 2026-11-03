import { AccessTokenProvider } from '@core/clients/commercetools/access-token.provider.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { AUTH_URL, CLIENT_ID, CLIENT_SECRET, tokenEndpoint } from '@tests/helpers/commercetools.mock.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const provider = (now: () => number = () => 0, scope = '') =>
  new AccessTokenProvider({ authUrl: AUTH_URL, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, scope, now });

describe('AccessTokenProvider', () => {
  test('it should ask for a token with the client credentials grant', async () => {
    // Arrange
    const endpoint = tokenEndpoint();
    server.use(endpoint.handler);

    // Act
    const token = await provider(() => 0, 'manage_sessions:demo').getToken();

    // Assert
    expect(token).toBe('token-1');
    const request = endpoint.requests[0] as Request;
    expect(request.headers.get('authorization')).toBe(
      `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
    );
    expect(new URLSearchParams(await request.text())).toEqual(
      new URLSearchParams({ grant_type: 'client_credentials', scope: 'manage_sessions:demo' }),
    );
  });

  test('it should leave the scope out when none is configured', async () => {
    // Arrange
    const endpoint = tokenEndpoint();
    server.use(endpoint.handler);

    // Act
    await provider().getToken();

    // Assert
    expect(await (endpoint.requests[0] as Request).text()).toBe('grant_type=client_credentials');
  });

  test('it should reuse the token while it is valid', async () => {
    // Arrange
    const endpoint = tokenEndpoint(3600);
    server.use(endpoint.handler);
    let now = 0;
    const tokens = provider(() => now);

    // Act
    await tokens.getToken();
    now = 3_000_000;
    const second = await tokens.getToken();

    // Assert
    expect(second).toBe('token-1');
    expect(endpoint.requests).toHaveLength(1);
  });

  test('it should ask for a new token shortly before the current one expires', async () => {
    // Arrange
    const endpoint = tokenEndpoint(3600);
    server.use(endpoint.handler);
    let now = 0;
    const tokens = provider(() => now);

    // Act
    await tokens.getToken();
    now = 3_590_000;
    const second = await tokens.getToken();

    // Assert
    expect(second).toBe('token-2');
  });

  test('it should ask for a new token after the current one is invalidated', async () => {
    // Arrange
    const endpoint = tokenEndpoint();
    server.use(endpoint.handler);
    const tokens = provider();
    await tokens.getToken();

    // Act
    tokens.invalidate();
    const second = await tokens.getToken();

    // Assert
    expect(second).toBe('token-2');
  });

  test("it should keep the auth server's status without repeating the credentials", async () => {
    // Arrange
    server.use(
      http.post(`${AUTH_URL}/oauth/token`, () => HttpResponse.json({ error: 'invalid_client' }, { status: 401 })),
    );

    // Act
    const act = provider().getToken();

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: CommercetoolsApiError, httpStatus: 401 });
    await expect(provider().getToken()).rejects.not.toThrow(new RegExp(CLIENT_SECRET));
  });
});
