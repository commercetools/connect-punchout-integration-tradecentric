import type { Type } from '@commercetools/platform-sdk';
import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import {
  AUTH_URL,
  CLIENT_ID,
  CLIENT_SECRET,
  commercetoolsError,
  PROJECT_KEY,
  SESSION_URL,
  tokenEndpoint,
} from '@tests/helpers/commercetools.mock.js';
import {
  convertOrderCustomFields,
  DEFAULT_ORDER_TYPE_KEY,
  ensureOrderCustomType,
} from '@tradecentric/order-custom-type.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const API_URL = 'https://api.ct.test';
const TYPES = `${API_URL}/${PROJECT_KEY}/types`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const root = () =>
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
  }).root;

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

const idField = (typeName = 'String') => ({
  name: 'tradecentricorderid',
  label: { en: 'TradeCentric order id' },
  type: { name: typeName },
  required: false,
  inputHint: 'SingleLine',
});

describe('convertOrderCustomFields', () => {
  test('it should set the TradeCentric order id on the type', () => {
    // Act
    const custom = convertOrderCustomFields('merchant-order', '1001');

    // Assert
    expect(custom).toEqual({
      type: { typeId: 'type', key: 'merchant-order' },
      fields: { tradecentricorderid: '1001' },
    });
  });
});

describe('ensureOrderCustomType', () => {
  test('it should create the default type for orders when the project has none', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=${DEFAULT_ORDER_TYPE_KEY}`, () => commercetoolsError(404, 'ResourceNotFound', 'No type')),
      http.post(TYPES, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(aType({ key: DEFAULT_ORDER_TYPE_KEY }), { status: 201 });
      }),
    );

    // Act
    const type = await ensureOrderCustomType(root());

    // Assert
    expect(type.key).toBe(DEFAULT_ORDER_TYPE_KEY);
    expect(bodies).toEqual([
      {
        key: DEFAULT_ORDER_TYPE_KEY,
        name: { en: 'TradeCentric order' },
        resourceTypeIds: ['order'],
        fieldDefinitions: [
          {
            name: 'tradecentricorderid',
            label: { en: 'TradeCentric order id' },
            type: { name: 'String' },
            required: false,
          },
        ],
      },
    ]);
  });

  test('it should leave the default type as it is when it has the field', async () => {
    // Arrange
    const posts: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=${DEFAULT_ORDER_TYPE_KEY}`, () =>
        HttpResponse.json(
          aType({ key: DEFAULT_ORDER_TYPE_KEY, fieldDefinitions: [idField()] as Type['fieldDefinitions'] }),
        ),
      ),
      http.post(TYPES, () => {
        posts.push('create');

        return HttpResponse.json(aType());
      }),
    );

    // Act
    const type = await ensureOrderCustomType(root());

    // Assert
    expect(type.key).toBe(DEFAULT_ORDER_TYPE_KEY);
    expect(posts).toEqual([]);
  });

  test("it should add the field to the merchant's type when it lacks it", async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=merchant-order`, () => HttpResponse.json(aType())),
      http.post(`${TYPES}/key=merchant-order`, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(aType({ version: 4 }));
      }),
    );

    // Act
    await ensureOrderCustomType(root(), 'merchant-order');

    // Assert
    expect(bodies).toEqual([
      {
        version: 3,
        actions: [
          {
            action: 'addFieldDefinition',
            fieldDefinition: {
              name: 'tradecentricorderid',
              label: { en: 'TradeCentric order id' },
              type: { name: 'String' },
              required: false,
            },
          },
        ],
      },
    ]);
  });

  test("it should leave the merchant's type as it is when it has the field", async () => {
    // Arrange
    const posts: unknown[] = [];
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=merchant-order`, () =>
        HttpResponse.json(aType({ fieldDefinitions: [idField()] as Type['fieldDefinitions'] })),
      ),
      http.post(`${TYPES}/key=merchant-order`, () => {
        posts.push('update');

        return HttpResponse.json(aType());
      }),
    );

    // Act
    await ensureOrderCustomType(root(), 'merchant-order');

    // Assert
    expect(posts).toEqual([]);
  });

  test("it should refuse a merchant's type that does not exist", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=missing`, () => commercetoolsError(404, 'ResourceNotFound', 'No type')),
    );

    // Act
    const act = ensureOrderCustomType(root(), 'missing');

    // Assert
    await expect(act).rejects.toThrow(/"missing" in TRADECENTRIC_ORDER_TYPE_KEY does not exist/);
  });

  test("it should refuse a merchant's type that is not for orders", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=merchant-order`, () => HttpResponse.json(aType({ resourceTypeIds: ['customer'] }))),
    );

    // Act
    const act = ensureOrderCustomType(root(), 'merchant-order');

    // Assert
    await expect(act).rejects.toThrow(/not for orders/);
  });

  test('it should refuse a type whose field is not a String', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=merchant-order`, () =>
        HttpResponse.json(aType({ fieldDefinitions: [idField('Number')] as Type['fieldDefinitions'] })),
      ),
    );

    // Act
    const act = ensureOrderCustomType(root(), 'merchant-order');

    // Assert
    await expect(act).rejects.toThrow(/is not a String/);
  });

  test('it should pass on a commercetools error that is not a missing type', async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(`${TYPES}/key=merchant-order`, () => commercetoolsError(403, 'insufficient_scope', 'Forbidden')),
    );

    // Act
    const act = ensureOrderCustomType(root(), 'merchant-order');

    // Assert
    await expect(act).rejects.toMatchObject({ statusCode: 403 });
  });
});
