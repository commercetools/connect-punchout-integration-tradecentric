import { loadTradeCentricConfig } from '@tradecentric/tradecentric.config.js';

const configFor = (env: Record<string, string>) =>
  loadTradeCentricConfig({
    TRADECENTRIC_INBOUND_API_KEY: 'tradecentric-api-key-0123456789abcdef',
    TRADECENTRIC_OUTBOUND_API_KEY: 'confirmation-key',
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
});
