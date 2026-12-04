import type { Type } from '@commercetools/platform-sdk';
import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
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
const TYPES = `${API_URL}/${PROJECT_KEY}/types`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const customTypeApi = () =>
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
  }).customType;

const aType = (overrides: Partial<Type> = {}): Type => ({
  id: 'type-1',
  version: 3,
  key: 'merchant-order',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastModifiedAt: '2026-01-01T00:00:00.000Z',
  name: { en: 'Merchant order' },
  resourceTypeIds: ['order'],
  fieldDefinitions: [],
  ...overrides,
});

describe('DefaultCustomTypeApi.findByKey', () => {
  test('it should look the type up by its key', async () => {
    // Arrange
    const wheres: (string | null)[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(TYPES, ({ request }) => {
        wheres.push(new URL(request.url).searchParams.get('where'));

        return HttpResponse.json({ results: [aType()], count: 1, offset: 0, limit: 1 });
      }),
    );

    // Act
    const type = await customTypeApi().findByKey('merchant-order');

    // Assert
    expect(type?.id).toBe('type-1');
    expect(wheres).toEqual(['key="merchant-order"']);
  });

  test('it should answer undefined when no type has the key', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(TYPES, () => HttpResponse.json({ results: [], count: 0, offset: 0, limit: 1 })),
    );

    // Act
    const type = await customTypeApi().findByKey('missing');

    // Assert
    expect(type).toBeUndefined();
  });

  test("it should throw commercetools' error when it answers one", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(TYPES, () => commercetoolsError(403, 'insufficient_scope', 'Forbidden')),
    );

    // Act
    const act = customTypeApi().findByKey('merchant-order');

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'insufficient_scope',
      httpStatus: 403,
      message: 'commercetools refused the permissions of the connector',
      privateFields: expect.objectContaining({ message: 'Forbidden' }),
    });
  });
});

describe('DefaultCustomTypeApi.create', () => {
  test('it should post the draft to the types endpoint', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(TYPES, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(aType(), { status: 201 });
      }),
    );
    const draft = { key: 'merchant-order', name: { en: 'Merchant order' }, resourceTypeIds: ['order' as const] };

    // Act
    const type = await customTypeApi().create(draft);

    // Assert
    expect(type.key).toBe('merchant-order');
    expect(bodies).toEqual([draft]);
  });
});

describe('DefaultCustomTypeApi.addFieldDefinition', () => {
  test('it should post an addFieldDefinition action at the version of the type', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.post(`${TYPES}/type-1`, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(aType({ version: 4 }));
      }),
    );
    const fieldDefinition = {
      name: 'reference',
      label: { en: 'Reference' },
      type: { name: 'String' as const },
      required: false,
    };

    // Act
    const type = await customTypeApi().addFieldDefinition({ id: 'type-1', version: 3 }, fieldDefinition);

    // Assert
    expect(type.version).toBe(4);
    expect(bodies).toEqual([{ version: 3, actions: [{ action: 'addFieldDefinition', fieldDefinition }] }]);
  });
});
