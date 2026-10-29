import { PunchoutService } from '@core/services/punchout.service.js';
import { testEnvironment } from '@tests/helpers/config.helper.js';
import { fakeLogger } from '@tests/helpers/server.helper.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';
import { createApp } from '@/app.js';

describe('createApp', () => {
  test('it should create every service', () => {
    // Act
    const app = createApp({ env: testEnvironment(), logger: fakeLogger() });

    // Assert
    expect(app.services.punchout).toBeInstanceOf(PunchoutService);
    expect(app.services.tradeCentric).toBeInstanceOf(TradeCentricService);
  });

  test('it should read the configuration of core and of TradeCentric', () => {
    // Act
    const app = createApp({ env: testEnvironment(), logger: fakeLogger() });

    // Assert
    expect(app.config.core.projectKey).toBe('demo');
    expect(app.config.tradeCentric.apiUrl).toBe('https://connect.tradecentric.com');
  });

  test('it should keep the logger it is given', () => {
    // Arrange
    const logger = fakeLogger();

    // Act
    const app = createApp({ env: testEnvironment(), logger });

    // Assert
    expect(app.logger).toBe(logger);
  });
});
