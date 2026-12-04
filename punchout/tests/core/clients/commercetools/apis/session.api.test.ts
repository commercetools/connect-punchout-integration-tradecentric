import { AccessTokenProvider } from '@core/clients/commercetools/access-token.provider.js';
import { DefaultSessionApi } from '@core/clients/commercetools/apis/session.api.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { ErrorNotFound } from '@core/libs/errors/app.error.js';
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

const server = setupServer();
const SESSIONS = `${SESSION_URL}/${PROJECT_KEY}/sessions`;

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const sessionApi = () =>
  new DefaultSessionApi({
    sessionUrl: SESSION_URL,
    projectKey: PROJECT_KEY,
    tokens: new AccessTokenProvider({
      authUrl: AUTH_URL,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      scope: '',
      now: () => 0,
    }),
  });

describe('DefaultSessionApi.create', () => {
  test('it should post the draft with a bearer token and answer the session', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(SESSIONS, async ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json(aSession({ metadata: { punchout: { pos: 'pos-1' } } }), { status: 201 });
      }),
    );

    // Act
    const session = await sessionApi().create({ metadata: { punchout: { pos: 'pos-1' } } });

    // Assert
    expect(session).toEqual(aSession({ metadata: { punchout: { pos: 'pos-1' } } }));
    const request = requests[0] as Request;
    expect(request.headers.get('authorization')).toBe('Bearer token-1');
    expect(await request.json()).toEqual({ metadata: { punchout: { pos: 'pos-1' } } });
  });
});

describe('DefaultSessionApi.update', () => {
  test('it should post the update actions to the session and answer the updated session', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(`${SESSIONS}/ses-1`, async ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json(aSession({ activeCart: { cartRef: { id: 'cart-1' } } }));
      }),
    );
    const actions = [
      { action: 'setCart' as const, cartRef: { id: 'cart-1' } },
      { action: 'setMetadata' as const, metadata: { transfer: { cartId: 'cart-1' } } },
    ];

    // Act
    const session = await sessionApi().update('ses-1', actions);

    // Assert
    expect(session.activeCart).toEqual({ cartRef: { id: 'cart-1' } });
    expect(await (requests[0] as Request).json()).toEqual({ actions });
  });

  test('it should fail as not found for an unknown session', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.post(`${SESSIONS}/ses-404`, () => HttpResponse.json({ message: 'not found' }, { status: 404 })),
    );

    // Act
    const act = sessionApi().update('ses-404', [{ action: 'setMetadata', metadata: {} }]);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorNotFound);
  });
});

describe('DefaultSessionApi.get', () => {
  test('it should answer the session', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${SESSIONS}/ses-1`, () => HttpResponse.json(aSession())),
    );

    // Act
    const session = await sessionApi().get('ses-1');

    // Assert
    expect(session).toEqual(aSession());
  });

  test('it should fail as not found for an unknown session', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${SESSIONS}/ses-404`, () => HttpResponse.json({ message: 'not found' }, { status: 404 })),
    );

    // Act
    const act = sessionApi().get('ses-404');

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorNotFound);
  });

  test('it should retry once with a new token when the current one is refused', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${SESSIONS}/ses-1`, ({ request }) =>
        request.headers.get('authorization') === 'Bearer token-1'
          ? HttpResponse.json({ message: 'expired' }, { status: 401 })
          : HttpResponse.json(aSession()),
      ),
    );

    // Act
    const session = await sessionApi().get('ses-1');

    // Assert
    expect(session).toEqual(aSession());
  });

  test("it should keep the Session API's code and status, and log its message, when it fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${SESSIONS}/ses-1`, () => HttpResponse.json({ message: 'boom' }, { status: 503 })),
    );

    // Act
    const act = sessionApi().get('ses-1');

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
