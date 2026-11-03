import type { ProductProjection, ProductVariant } from '@commercetools/platform-sdk';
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
const PRODUCT_PROJECTIONS = `${API_URL}/${PROJECT_KEY}/product-projections`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const productApi = () =>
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
  }).product;

/**
 * A variant with a SKU.
 */
const aVariant = (id: number, sku?: string): ProductVariant => ({ id, sku });

/**
 * A published product with a master variant and other variants.
 */
const aProductProjection = (masterVariant: ProductVariant, variants: ProductVariant[] = []): ProductProjection => ({
  id: 'prod-1',
  version: 1,
  createdAt: '2026-10-01T10:00:00.000Z',
  lastModifiedAt: '2026-10-01T10:00:00.000Z',
  productType: { typeId: 'product-type', id: 'pt-1' },
  name: { en: 'Crane hook' },
  slug: { en: 'crane-hook' },
  categories: [],
  masterVariant,
  variants,
  attributes: [],
});

/**
 * Answers the product projection query with the products and records the query arguments.
 */
const productProjectionsEndpoint = (products: ProductProjection[]) => {
  const queries: URLSearchParams[] = [];
  const handler = http.get(PRODUCT_PROJECTIONS, ({ request }) => {
    queries.push(new URL(request.url).searchParams);

    return HttpResponse.json({ results: products, count: products.length, offset: 0, limit: 500 });
  });

  return { handler, queries };
};

describe('DefaultProductApi.findPublishedSkus', () => {
  test('it should answer the SKUs that published products have, in master variants and variants', async () => {
    // Arrange
    const endpoint = productProjectionsEndpoint([
      aProductProjection(aVariant(1, 'SKU-1'), [aVariant(2, 'SKU-2'), aVariant(3, 'SKU-OTHER'), aVariant(4)]),
    ]);
    server.use(tokenEndpoint().handler, endpoint.handler);

    // Act
    const skus = await productApi().findPublishedSkus(['SKU-1', 'SKU-2', 'SKU-404']);

    // Assert
    expect(skus).toEqual(['SKU-1', 'SKU-2']);
  });

  test('it should query the current projections by SKU, with quotes escaped', async () => {
    // Arrange
    const endpoint = productProjectionsEndpoint([]);
    server.use(tokenEndpoint().handler, endpoint.handler);

    // Act
    await productApi().findPublishedSkus(['SKU-1', 'SKU"2']);

    // Assert
    expect(endpoint.queries).toHaveLength(1);
    expect(endpoint.queries[0]?.get('staged')).toBe('false');
    expect(endpoint.queries[0]?.get('where')).toBe(
      'masterVariant(sku in ("SKU-1", "SKU\\"2")) or variants(sku in ("SKU-1", "SKU\\"2"))',
    );
  });

  test('it should query the SKUs in batches of 100', async () => {
    // Arrange
    const endpoint = productProjectionsEndpoint([]);
    server.use(tokenEndpoint().handler, endpoint.handler);
    const skus = Array.from({ length: 250 }, (_, index) => `SKU-${index}`);

    // Act
    await productApi().findPublishedSkus(skus);

    // Assert
    expect(endpoint.queries).toHaveLength(3);
  });

  test('it should not call commercetools for no SKUs', async () => {
    // Arrange
    const endpoint = productProjectionsEndpoint([]);
    server.use(tokenEndpoint().handler, endpoint.handler);

    // Act
    const skus = await productApi().findPublishedSkus([]);

    // Assert
    expect(skus).toEqual([]);
    expect(endpoint.queries).toHaveLength(0);
  });

  test("it should keep commercetools' error when commercetools fails", async () => {
    // Arrange
    server.use(
      tokenEndpoint().handler,
      http.get(PRODUCT_PROJECTIONS, () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );

    // Act
    const act = productApi().findPublishedSkus(['SKU-1']);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'General',
      httpStatus: 500,
      message: 'boom',
    });
  });
});
