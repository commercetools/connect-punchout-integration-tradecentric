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
const PROJECT = `${API_URL}/${PROJECT_KEY}`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const projectApi = () =>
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
  }).project;

const aProject = { key: PROJECT_KEY, name: 'Demo', version: 1, languages: ['en-US', 'de-DE'], currencies: ['USD'] };

describe('DefaultProjectApi.getSettings', () => {
  test("it should answer the project's languages, reading the project once", async () => {
    // Arrange
    let reads = 0;
    server.use(
      tokenEndpoint().handler,
      http.get(PROJECT, () => {
        reads += 1;

        return HttpResponse.json(aProject);
      }),
    );
    const api = projectApi();

    // Act
    await api.getSettings();
    const settings = await api.getSettings();

    // Assert
    expect(settings).toEqual({ languages: ['en-US', 'de-DE'] });
    expect(reads).toBe(1);
  });

  test("it should keep commercetools' error when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(PROJECT, () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );

    // Act
    const act = projectApi().getSettings();

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'General',
      httpStatus: 500,
      message: 'boom',
    });
  });
});
