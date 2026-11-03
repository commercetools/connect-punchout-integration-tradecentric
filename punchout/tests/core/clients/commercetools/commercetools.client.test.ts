import type { Middleware } from '@commercetools/ts-client';
import type { SessionApi } from '@core/clients/commercetools/apis/session.api.js';
import {
  CommercetoolsClient,
  type CommercetoolsClientOptions,
} from '@core/clients/commercetools/commercetools.client.js';
import {
  AUTH_URL,
  aSession,
  CLIENT_ID,
  CLIENT_SECRET,
  PROJECT_KEY,
  SESSION_URL,
  tokenEndpoint,
} from '@tests/helpers/commercetools.mock.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const API_URL = 'https://api.ct.test';
const PROJECT = `${API_URL}/${PROJECT_KEY}`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const client = (overrides: Partial<CommercetoolsClientOptions> = {}) =>
  new CommercetoolsClient({
    projectKey: PROJECT_KEY,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    scope: '',
    authUrl: AUTH_URL,
    apiUrl: API_URL,
    sessionUrl: SESSION_URL,
    correlationId: () => 'corr-1',
    ...overrides,
  });

describe('CommercetoolsClient', () => {
  test('it should call the project API with a bearer token and the correlation id', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(PROJECT, ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json({ key: PROJECT_KEY });
      }),
    );

    // Act
    const response = await client().root.get().execute();

    // Assert
    expect(response.body.key).toBe(PROJECT_KEY);
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer token-1');
    expect(requests[0]?.headers.get('x-correlation-id')).toBe('corr-1');
  });

  test('it should share one token between the project API and the Session API', async () => {
    // Arrange
    const tokens = tokenEndpoint();
    server.use(
      tokens.handler,
      http.get(PROJECT, () => HttpResponse.json({ key: PROJECT_KEY })),
      http.get(`${SESSION_URL}/${PROJECT_KEY}/sessions/ses-1`, () => HttpResponse.json(aSession())),
    );
    const ct = client();

    // Act
    await ct.root.get().execute();
    await ct.session.get('ses-1');

    // Assert
    expect(tokens.requests).toHaveLength(1);
  });

  test('it should renew a token the project API refuses and retry once', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(PROJECT, ({ request }) =>
        request.headers.get('authorization') === 'Bearer token-1'
          ? HttpResponse.json({ statusCode: 401, message: 'expired' }, { status: 401 })
          : HttpResponse.json({ key: PROJECT_KEY }),
      ),
    );

    // Act
    const response = await client().root.get().execute();

    // Assert
    expect(response.body.key).toBe(PROJECT_KEY);
  });

  test('it should reach the Session API of the same project', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${SESSION_URL}/${PROJECT_KEY}/sessions/ses-1`, () => HttpResponse.json(aSession())),
    );

    // Act
    const session = await client().session.get('ses-1');

    // Assert
    expect(session.id).toBe('ses-1');
  });

  test('it should use the session API it is given instead of the default one', async () => {
    // Arrange
    const custom: SessionApi = {
      create: vi.fn(),
      get: vi.fn().mockResolvedValue(aSession({ id: 'custom' })),
      update: vi.fn(),
    };

    // Act
    const session = await client({ apis: { session: () => custom } }).session.get('ses-1');

    // Assert
    expect(session.id).toBe('custom');
  });

  test('it should run the extra middlewares on every project API call', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(PROJECT, ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json({ key: PROJECT_KEY });
      }),
    );
    const tagging: Middleware = (next) => (request) =>
      next({ ...request, headers: { ...request.headers, 'x-connector': 'punchout' } });

    // Act
    await client({ middlewares: [tagging] })
      .root.get()
      .execute();

    // Assert
    expect(requests[0]?.headers.get('x-connector')).toBe('punchout');
  });
});
