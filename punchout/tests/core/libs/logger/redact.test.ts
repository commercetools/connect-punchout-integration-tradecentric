import { REDACTED, redactSecrets } from '@core/libs/logger/redact.js';

describe('redactSecrets', () => {
  test('it should replace secret keys at any depth', () => {
    // Arrange
    const entry = {
      request: { headers: { authorization: 'Bearer abc', 'x-api-key': 'k1' } },
      body: { apikey: 'k2', shared_secret: 's1', params: [{ clientSecret: 's2' }] },
    };

    // Act
    const redacted = redactSecrets(entry);

    // Assert
    expect(redacted).toEqual({
      request: { headers: { authorization: REDACTED, 'x-api-key': REDACTED } },
      body: { apikey: REDACTED, shared_secret: REDACTED, params: [{ clientSecret: REDACTED }] },
    });
  });

  test('it should match secret keys whatever their case', () => {
    // Arrange
    const entry = { Authorization: 'Bearer abc', APIKEY: 'k1', SharedSecret: 's1' };

    // Act
    const redacted = redactSecrets(entry);

    // Assert
    expect(redacted).toEqual({ Authorization: REDACTED, APIKEY: REDACTED, SharedSecret: REDACTED });
  });

  test('it should keep everything else as it is', () => {
    // Arrange
    const entry = { correlationId: 'c1', status: 200, items: [{ sku: 'A', quantity: 2 }], empty: null };

    // Act
    const redacted = redactSecrets(entry);

    // Assert
    expect(redacted).toEqual(entry);
  });

  test('it should not modify the original entry', () => {
    // Arrange
    const entry = { apikey: 'k1' };

    // Act
    redactSecrets(entry);

    // Assert
    expect(entry).toEqual({ apikey: 'k1' });
  });

  test('it should redact the keys it is given on top of the defaults', () => {
    // Arrange
    const entry = { email: 'buyer@acme.test', apikey: 'k1' };

    // Act
    const redacted = redactSecrets(entry, ['email']);

    // Assert
    expect(redacted).toEqual({ email: REDACTED, apikey: REDACTED });
  });
});
