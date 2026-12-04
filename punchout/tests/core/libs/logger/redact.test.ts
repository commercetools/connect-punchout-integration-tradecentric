import { maskEmail, REDACTED, redactSecrets } from '@core/libs/logger/redact.js';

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

  test('it should mask the email addresses inside text, at any depth', () => {
    // Arrange
    const entry = {
      message: "The customer 'jane.doe+tc@buyer.example' was not found",
      details: [{ reason: 'no account for jane@buyer.example, try again' }],
    };

    // Act
    const result = redactSecrets(entry);

    // Assert
    expect(result).toEqual({
      message: `The customer '${REDACTED}' was not found`,
      details: [{ reason: `no account for ${REDACTED}, try again` }],
    });
  });

  test('it should replace an error by its description, without the request of an HTTP error', () => {
    // Arrange
    const sdkError = Object.assign(new Error('URI not found'), {
      statusCode: 500,
      uri: '/customers?where=lowercaseEmail%3D%22jane%40acme.test%22',
      originalRequest: { body: { shippingAddress: { firstName: 'Jane', streetName: 'Main Street' } } },
    });

    // Act
    const redacted = redactSecrets({ error: sdkError });

    // Assert
    expect(redacted).toEqual({ error: { name: 'Error', statusCode: 500 } });
  });
});

describe('maskEmail', () => {
  test.each([
    ['joe@buyer1.com', 'joe***'],
    ['contact@buyer.com', 'con***'],
    ['jo@x.io', 'jo@***'],
  ])('it should keep the first three characters of %s and mask the rest', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });

  test('it should never show more than half of a short address', () => {
    expect(maskEmail('a@b')).toBe('a***');
  });

  test('it should not leave an email address behind, so redaction leaves the masked one as it is', () => {
    // Act
    const masked = maskEmail('contact@buyer.com');

    // Assert
    expect(redactSecrets({ email: masked })).toEqual({ email: masked });
    expect(masked).not.toMatch(/@.+\./);
  });
});
