import { loadCoreConfig } from '@core/config/config.js';
import { PurchaseOrderIssueCode } from '@core/services/types/punchout.type.js';
import { testConfig, testEnvironment } from '@tests/helpers/config.helper.js';

describe('loadCoreConfig', () => {
  test('it should accept the test configuration', () => {
    // Act
    const config = testConfig();

    // Assert
    expect(config.merchantOrderHookUrl).toBe('https://shop.test/api/punchout/purchase-orders');
  });

  test.each([
    'http://shop.test/orders',
    'ftp://shop.test/orders',
    'javascript:alert(1)',
    'https://',
    'https://shop.test/orders with spaces',
  ])('it should refuse %s as a merchant URL', (url) => {
    // Act
    const act = () => testConfig({ MERCHANT_ORDER_HOOK_URL: url });

    // Assert
    expect(act).toThrow(/MERCHANT_ORDER_HOOK_URL/);
  });

  test.each(['http://localhost:3000/api/punchout/purchase-orders', 'http://127.0.0.1:3000/orders'])(
    'it should accept %s as a merchant URL for local development',
    (url) => {
      // Act
      const config = testConfig({ MERCHANT_ORDER_HOOK_URL: url });

      // Assert
      expect(config.merchantOrderHookUrl).toBe(url);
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
    const {
      MERCHANT_CUSTOMER_HOOK_URL: _customerUrl,
      MERCHANT_ORDER_HOOK_URL: _orderUrl,
      ...environment
    } = testEnvironment();

    // Act
    const config = loadCoreConfig(environment);

    // Assert
    expect(config.merchantCustomerHookUrl).toBeUndefined();
    expect(config.merchantOrderHookUrl).toBeUndefined();
  });

  test('it should keep the original cart of a purchase order valid for 60 days by default', () => {
    // Act
    const config = testConfig();

    // Assert
    expect(config.purchaseOrderMaxCartAgeDays).toBe(60);
  });

  test('it should take the age PURCHASE_ORDER_MAX_CART_AGE_DAYS sets', () => {
    // Act
    const config = testConfig({ PURCHASE_ORDER_MAX_CART_AGE_DAYS: '90' });

    // Assert
    expect(config.purchaseOrderMaxCartAgeDays).toBe(90);
  });

  test.each([
    ['zero', '0'],
    ['a negative number', '-5'],
    ['a text', 'two months'],
  ])('it should refuse PURCHASE_ORDER_MAX_CART_AGE_DAYS with %s', (_case, value) => {
    // Act
    const act = () => testConfig({ PURCHASE_ORDER_MAX_CART_AGE_DAYS: value });

    // Assert
    expect(act).toThrow(/PURCHASE_ORDER_MAX_CART_AGE_DAYS/);
  });

  test('it should copy the order id and the session id to custom fields of a custom type by default', () => {
    // Act
    const config = testConfig();

    // Assert
    expect(config.orderCustomTypeKey).toBe('punchout-tradecentric-order-details');
    expect(config.orderCustomFields).toEqual({
      externalId: 'tradeCentricOrderId',
      externalSessionId: 'tradeCentricSessionId',
    });
  });

  test('it should take the mapping ORDER_CUSTOM_FIELDS lists, with the type key', () => {
    // Act
    const config = testConfig({
      ORDER_CUSTOM_TYPE_KEY: 'tradecentric-order',
      ORDER_CUSTOM_FIELDS: 'externalId:tradecentricorderid, externalSessionId:tradecentricsessionid',
    });

    // Assert
    expect(config.orderCustomTypeKey).toBe('tradecentric-order');
    expect(config.orderCustomFields).toEqual({
      externalId: 'tradecentricorderid',
      externalSessionId: 'tradecentricsessionid',
    });
  });

  test.each([
    ['an attribute a purchase order lacks', 'amount:total'],
    ['a pair without a field', 'externalId'],
    ['a field with characters a field cannot have', 'externalId:my field'],
  ])('it should refuse ORDER_CUSTOM_FIELDS with %s', (_case, value) => {
    // Act
    const act = () => testConfig({ ORDER_CUSTOM_TYPE_KEY: 'order-type', ORDER_CUSTOM_FIELDS: value });

    // Assert
    expect(act).toThrow(/ORDER_CUSTOM_FIELDS/);
  });

  test('it should refuse an ORDER_CUSTOM_TYPE_KEY with characters a key cannot have', () => {
    // Act
    const act = () => testConfig({ ORDER_CUSTOM_TYPE_KEY: 'order type' });

    // Assert
    expect(act).toThrow(/ORDER_CUSTOM_TYPE_KEY/);
  });

  test('it should accept what does not stop the order by default, and refuse an added line and a missing address', () => {
    // Act
    const config = testConfig();

    // Assert
    expect(config.purchaseOrderAcceptedIssues).toEqual([
      PurchaseOrderIssueCode.LineItemPriceMismatch,
      PurchaseOrderIssueCode.LineItemQuantityMismatch,
      PurchaseOrderIssueCode.LineItemRemoved,
      PurchaseOrderIssueCode.MissingShippingMethod,
    ]);
  });

  test('it should take the issues PURCHASE_ORDER_ACCEPTED_ISSUES lists, instead of the default', () => {
    // Act
    const config = testConfig({ PURCHASE_ORDER_ACCEPTED_ISSUES: 'lineItemAdded, missingShippingAddress' });

    // Assert
    expect(config.purchaseOrderAcceptedIssues).toEqual([
      PurchaseOrderIssueCode.LineItemAdded,
      PurchaseOrderIssueCode.MissingShippingAddress,
    ]);
  });

  test.each([
    ['an unknown issue', 'quantityMismatch'],
    ['a name from before the rename', 'priceMismatch'],
    ['an empty item', 'lineItemAdded,,lineItemRemoved'],
    ['a trailing comma', 'lineItemAdded,'],
  ])('it should refuse PURCHASE_ORDER_ACCEPTED_ISSUES with %s', (_case, value) => {
    // Act
    const act = () => testConfig({ PURCHASE_ORDER_ACCEPTED_ISSUES: value });

    // Assert
    expect(act).toThrow(/PURCHASE_ORDER_ACCEPTED_ISSUES/);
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
