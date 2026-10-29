import { loadConfig } from '@core/libs/config/load-config.js';
import { ErrorConfiguration } from '@core/libs/errors/app.error.js';
import Type from 'typebox';

const schema = Type.Object({
  PORT: Type.Number({ default: 8080 }),
  API_URL: Type.String(),
  ENABLED: Type.Boolean({ default: false }),
});

describe('loadConfig', () => {
  test('it should convert values and apply defaults', () => {
    // Arrange
    const env = { API_URL: 'https://api.test', ENABLED: 'true' };

    // Act
    const config = loadConfig(schema, env);

    // Assert
    expect(config).toEqual({ PORT: 8080, API_URL: 'https://api.test', ENABLED: true });
  });

  test('it should leave out variables the schema does not declare', () => {
    // Arrange
    const env = { API_URL: 'https://api.test', UNRELATED: 'x' };

    // Act
    const config = loadConfig(schema, env);

    // Assert
    expect(config).not.toHaveProperty('UNRELATED');
  });

  test('it should treat an empty variable as unset', () => {
    // Arrange
    const env = { API_URL: 'https://api.test', PORT: '' };

    // Act
    const config = loadConfig(schema, env);

    // Assert
    expect(config.PORT).toBe(8080);
  });

  test('it should name every missing or invalid variable', () => {
    // Arrange
    const env = { PORT: 'not-a-number' };

    // Act
    const act = () => loadConfig(schema, env);

    // Assert
    expect(act).toThrow(ErrorConfiguration);
    expect(act).toThrow(/API_URL/);
    expect(act).toThrow(/PORT/);
  });

  test('it should never repeat a value in the error', () => {
    // Arrange
    const env = { API_URL: 'https://api.test', PORT: 's3cr3t-value' };

    // Act
    const act = () => loadConfig(schema, env);

    // Assert
    expect(act).toThrow(ErrorConfiguration);
    expect(act).not.toThrow(/s3cr3t-value/);
  });
});
