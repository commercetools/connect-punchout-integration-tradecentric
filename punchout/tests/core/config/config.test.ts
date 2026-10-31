import { loadCoreConfig } from '@core/config/config.js';
import { ErrorConfiguration } from '@core/libs/errors/app.error.js';
import { aLineItem } from '@tests/helpers/cart.fixtures.js';
import { testConfig, testEnvironment } from '@tests/helpers/config.helper.js';

describe('loadCoreConfig', () => {
  test('it should accept the test configuration', () => {
    // Act
    const config = testConfig();

    // Assert
    expect(config.merchantOrderUrl).toBe('https://shop.test/api/punchout/purchase-orders');
  });

  test.each([
    'http://shop.test/orders',
    'ftp://shop.test/orders',
    'javascript:alert(1)',
    'https://',
    'https://shop.test/orders with spaces',
  ])('it should refuse %s as a merchant URL', (url) => {
    // Act
    const act = () => testConfig({ MERCHANT_ORDER_URL: url });

    // Assert
    expect(act).toThrow(/MERCHANT_ORDER_URL/);
  });

  test.each(['http://localhost:3000/api/punchout/purchase-orders', 'http://127.0.0.1:3000/orders'])(
    'it should accept %s as a merchant URL for local development',
    (url) => {
      // Act
      const config = testConfig({ MERCHANT_ORDER_URL: url });

      // Assert
      expect(config.merchantOrderUrl).toBe(url);
    },
  );

  test('it should refuse an http commercetools URL', () => {
    // Act
    const act = () => testConfig({ CTP_API_URL: 'http://api.ct.test' });

    // Assert
    expect(act).toThrow(/CTP_API_URL/);
  });

  test.each([
    ['too short', 'short-key'],
    ['with whitespace', 'merchant-api-key-0123456789abcdef 0123'],
    ['with a line break', 'merchant-api-key-0123456789abcdef\n0123'],
    ['with symbols', 'merchant-api-key-0123456789abcdef$0123'],
  ])('it should refuse a merchant API key %s', (_case, key) => {
    // Act
    const act = () => testConfig({ MERCHANT_INBOUND_API_KEY: key });

    // Assert
    expect(act).toThrow(/MERCHANT_INBOUND_API_KEY/);
  });

  test('it should refuse an unknown log level', () => {
    // Act
    const act = () => testConfig({ LOG_LEVEL: 'verbose' });

    // Assert
    expect(act).toThrow(/LOG_LEVEL/);
  });

  test.each([
    ['PORT', '0'],
    ['PORT', '70000'],
    ['MERCHANT_TIMEOUT_MS', '0'],
    ['MERCHANT_TIMEOUT_MS', '600000'],
  ])('it should refuse %s=%s', (name, value) => {
    // Act
    const act = () => testConfig({ [name]: value });

    // Assert
    expect(act).toThrow(new RegExp(name));
  });

  test('it should default the optional values', () => {
    // Act
    const config = loadCoreConfig({
      CTP_PROJECT_KEY: 'demo',
      CTP_CLIENT_ID: 'client-id',
      CTP_CLIENT_SECRET: 'client-secret',
      CTP_AUTH_URL: 'https://auth.ct.test',
      CTP_API_URL: 'https://api.ct.test',
      MERCHANT_INBOUND_API_KEY: 'merchant-api-key-0123456789abcdef0123',
      MERCHANT_OUTBOUND_HMAC_KEY: 'merchant-hmac-key-0123456789abcdef012',
      MERCHANT_START_URL: 'https://shop.test/punchout/start',
      MERCHANT_ERROR_URL: 'https://shop.test/punchout/error',
    });

    // Assert
    expect(config).toMatchObject({ port: 8080, logLevel: 'info', merchantTimeoutMs: 30000 });
  });

  test('it should leave the hooks off when their URLs are not set', () => {
    // Arrange
    const { MERCHANT_ORDER_URL: _orderUrl, ...environment } = testEnvironment();

    // Act
    const config = loadCoreConfig(environment);

    // Assert
    expect(config.merchantBuyerUrl).toBeUndefined();
    expect(config.merchantOrderUrl).toBeUndefined();
  });

  test('it should compile a path for every cart field when CART_FIELD_MAPPING is not set', () => {
    // Act
    const config = testConfig();

    // Assert
    expect(Object.keys(config.cartFieldMapping).sort()).toEqual([
      'classification',
      'classificationScheme',
      'leadTimeDays',
      'manufacturerName',
      'manufacturerPartNumber',
      'unitOfMeasure',
    ]);
  });

  test('it should take the paths CART_FIELD_MAPPING gives over the defaults', async () => {
    // Arrange
    const lineItem = aLineItem({
      variant: {
        id: 1,
        sku: 'SKU-1',
        attributes: [
          { name: 'eclass', value: '27-02-01-01' },
          { name: 'classification', value: '24101600' },
          { name: 'unit-of-measure', value: 'BX' },
        ],
      },
    });

    // Act
    const config = testConfig({ CART_FIELD_MAPPING: `{"classification":"variant.attributes[name='eclass'].value"}` });

    // Assert
    await expect(config.cartFieldMapping.classification.evaluate(lineItem)).resolves.toBe('27-02-01-01');
    await expect(config.cartFieldMapping.unitOfMeasure.evaluate(lineItem)).resolves.toBe('BX');
  });

  test.each([
    ['JSON that does not parse', '{classification:eclass}'],
    ['an unknown field', '{"color":"variant.attributes[name=\'color\'].value"}'],
    ['an empty path', '{"classification":""}'],
    ['a value that is not a path', '{"classification":3}'],
    ['a path that does not compile', '{"classification":"variant.attributes[name="}'],
    ['a list', '["classification"]'],
  ])('it should refuse CART_FIELD_MAPPING with %s, without echoing it', (_case, value) => {
    // Act
    const act = () => testConfig({ CART_FIELD_MAPPING: value });

    // Assert
    expect(act).toThrow(ErrorConfiguration);
    expect(act).toThrow(/CART_FIELD_MAPPING/);
    expect(act).not.toThrow(/variant|eclass|color/);
  });

  test('it should name the configuration after what it is, not after its environment variable', () => {
    // Act
    const config = testConfig();

    // Assert
    expect(config).toMatchObject({
      projectKey: 'demo',
      clientId: 'client-id',
      authUrl: 'https://auth.ct.test',
      apiUrl: 'https://api.ct.test',
      sessionUrl: 'https://session.ct.test',
      merchantStartUrl: 'https://shop.test/punchout/start',
    });
  });
});
