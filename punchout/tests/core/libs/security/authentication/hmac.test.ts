import { createHmac } from 'node:crypto';
import { signBody, verifySignature } from '@core/libs/security/authentication/hmac.js';

const SIGNED_AT = 1_700_000_000;

describe('signBody', () => {
  test('it should sign the timestamp and the body with HMAC SHA-256', () => {
    // Arrange
    const expected = createHmac('sha256', 'hmac-key').update(`${SIGNED_AT}.{"a":1}`).digest('hex');

    // Act
    const signature = signBody('{"a":1}', 'hmac-key', SIGNED_AT);

    // Assert
    expect(signature).toBe(`t=${SIGNED_AT},v1=${expected}`);
  });
});

describe('verifySignature', () => {
  test('it should accept a signature made with the same key within the tolerance', () => {
    // Arrange
    const signature = signBody('{"a":1}', 'hmac-key', SIGNED_AT);

    // Act
    const valid = verifySignature('{"a":1}', signature, 'hmac-key', { now: SIGNED_AT + 100, toleranceSeconds: 300 });

    // Assert
    expect(valid).toBe(true);
  });

  test.each([
    ['another body', '{"a":2}', 'hmac-key', SIGNED_AT + 10],
    ['another key', '{"a":1}', 'other-key', SIGNED_AT + 10],
    ['a timestamp outside the tolerance', '{"a":1}', 'hmac-key', SIGNED_AT + 301],
  ])('it should refuse a signature checked against %s', (_case, body, key, now) => {
    // Arrange
    const signature = signBody('{"a":1}', 'hmac-key', SIGNED_AT);

    // Act
    const valid = verifySignature(body, signature, key, { now, toleranceSeconds: 300 });

    // Assert
    expect(valid).toBe(false);
  });

  test('it should refuse a header that is not a signature', () => {
    // Act
    const valid = verifySignature('{}', 'garbage', 'hmac-key', { now: SIGNED_AT, toleranceSeconds: 300 });

    // Assert
    expect(valid).toBe(false);
  });
});
