import { logContextFormat } from '@core/libs/logger/log-context.format.js';
import { REDACTED } from '@core/libs/logger/redact.js';
import type { TransformableInfo } from 'logform';

const LEVEL = Symbol.for('level');

const transform = (info: TransformableInfo, correlationId?: string) =>
  logContextFormat({ projectKey: 'demo', correlationId: () => correlationId }).transform(info) as TransformableInfo;

describe('logContextFormat', () => {
  test('it should add the project key and the correlation id of the request', () => {
    // Arrange
    const info = { level: 'info', message: 'Session created', sessionId: 's1' };

    // Act
    const result = transform(info, 'corr-1');

    // Assert
    expect(result).toMatchObject({
      message: 'Session created',
      sessionId: 's1',
      projectKey: 'demo',
      correlationId: 'corr-1',
    });
  });

  test('it should leave the correlation id out outside a request', () => {
    // Arrange
    const info = { level: 'info', message: 'Starting' };

    // Act
    const result = transform(info);

    // Assert
    expect(result).not.toHaveProperty('correlationId');
  });

  test('it should redact credentials in the fields', () => {
    // Arrange
    const info = { level: 'error', message: 'Call failed', request: { headers: { authorization: 'Bearer abc' } } };

    // Act
    const result = transform(info);

    // Assert
    expect(result).toMatchObject({ request: { headers: { authorization: REDACTED } } });
  });

  test("it should keep winston's own symbol keys", () => {
    // Arrange
    const info: TransformableInfo = { level: 'info', message: 'Hello', [LEVEL]: 'info' };

    // Act
    const result = transform(info);

    // Assert
    expect(result[LEVEL]).toBe('info');
  });

  test('it should mask the email addresses in the message and the fields', () => {
    // Arrange
    const info = {
      level: 'warn',
      message: "The customer 'jane@buyer.example' was refused",
      reason: 'jane@buyer.example has no account',
    };

    // Act
    const result = transform(info);

    // Assert
    expect(result).toMatchObject({
      message: `The customer '${REDACTED}' was refused`,
      reason: `${REDACTED} has no account`,
    });
  });
});
