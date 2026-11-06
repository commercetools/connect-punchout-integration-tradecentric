import { getConfig } from '@core/config/config.js';
import { PunchoutService } from '@core/services/punchout.service.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';
import { createApp } from '@/app.js';

describe('createApp', () => {
  test('it should create every service', () => {
    // Act
    const app = createApp();

    // Assert
    expect(app.services.punchout).toBeInstanceOf(PunchoutService);
    expect(app.services.tradeCentric).toBeInstanceOf(TradeCentricService);
  });

  test('it should read the configuration from the environment through getConfig', () => {
    // Act
    createApp();

    // Assert
    expect(getConfig).toHaveBeenCalled();
  });
});
