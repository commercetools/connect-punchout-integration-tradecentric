import { type CoreConfig, loadCoreConfig } from '@core/config/config.js';

export const MERCHANT_INBOUND_API_KEY = 'merchant-api-key-0123456789abcdef0123';
export const MERCHANT_OUTBOUND_HMAC_KEY = 'merchant-hmac-key-0123456789abcdef012';
export const TRADECENTRIC_INBOUND_API_KEY = 'tradecentric-api-key-0123456789abcdef';

/**
 * Every environment variable the connector reads, with test values, as Connect would provide them.
 */
export const testEnvironment = (overrides: Record<string, string> = {}): Record<string, string> => ({
  CTP_PROJECT_KEY: 'demo',
  CTP_CLIENT_ID: 'client-id',
  CTP_CLIENT_SECRET: 'client-secret',
  CTP_AUTH_URL: 'https://auth.ct.test',
  CTP_API_URL: 'https://api.ct.test',
  CTP_SESSION_URL: 'https://session.ct.test',
  MERCHANT_INBOUND_API_KEY,
  MERCHANT_OUTBOUND_HMAC_KEY,
  MERCHANT_START_URL: 'https://shop.test/punchout/start',
  MERCHANT_ERROR_URL: 'https://shop.test/punchout/error',
  MERCHANT_ORDER_URL: 'https://shop.test/api/punchout/purchase-orders',
  TRADECENTRIC_INBOUND_API_KEY,
  TRADECENTRIC_OUTBOUND_API_KEY: 'confirmation-key',
  ...overrides,
});

/**
 * A complete core configuration with test values.
 */
export const testConfig = (overrides: Record<string, string> = {}): CoreConfig =>
  loadCoreConfig(testEnvironment(overrides));
