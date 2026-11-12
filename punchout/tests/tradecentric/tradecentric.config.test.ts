import { loadTradeCentricConfig } from '@tradecentric/tradecentric.config.js';

const configFor = (env: Record<string, string>) =>
  loadTradeCentricConfig({
    TRADECENTRIC_INBOUND_API_KEY: 'tradecentric-api-key-0123456789abcdef',
    ...env,
  });

describe('loadTradeCentricConfig', () => {
  test('it should call TradeCentric production by default', () => {
    // Act
    const config = configFor({});

    // Assert
    expect(config.apiUrl).toBe('https://connect.tradecentric.com');
  });

  test('it should give each TradeCentric call 30 seconds by default', () => {
    // Act
    const config = configFor({});

    // Assert
    expect(config.timeoutMs).toBe(30000);
  });

  test.each(['https://stage-connect.tradecentric.com', 'http://localhost:9100'])(
    'it should accept %s as the API URL',
    (url) => {
      // Act
      const config = configFor({ TRADECENTRIC_API_URL: url });

      // Assert
      expect(config.apiUrl).toBe(url);
    },
  );

  test('it should refuse an API URL that is not HTTPS or localhost', () => {
    // Act
    const act = () => configFor({ TRADECENTRIC_API_URL: 'http://connect.tradecentric.com' });

    // Assert
    expect(act).toThrow(/TRADECENTRIC_API_URL/);
  });

  test('it should leave the order type key out by default', () => {
    // Act
    const config = configFor({});

    // Assert
    expect(config.orderTypeKey).toBeUndefined();
  });

  test('it should take the order type key TRADECENTRIC_ORDER_TYPE_KEY names', () => {
    // Act
    const config = configFor({ TRADECENTRIC_ORDER_TYPE_KEY: 'my-order-type' });

    // Assert
    expect(config.orderTypeKey).toBe('my-order-type');
  });

  test('it should refuse an order type key with characters a key cannot have', () => {
    // Act
    const act = () => configFor({ TRADECENTRIC_ORDER_TYPE_KEY: 'my order type' });

    // Assert
    expect(act).toThrow(/TRADECENTRIC_ORDER_TYPE_KEY/);
  });
});
