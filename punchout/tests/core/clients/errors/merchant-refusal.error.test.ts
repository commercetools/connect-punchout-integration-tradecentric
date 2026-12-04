import { MerchantRefusalError } from '@core/clients/errors/merchant-refusal.error.js';

describe('MerchantRefusalError.summary', () => {
  test.each([
    ['the body itself', { code: 'Refused', message: 'No email', customer: { firstName: 'Jane' } }],
    ['the first entry of its errors', { errors: [{ code: 'Refused', message: 'No email' }], firstName: 'Jane' }],
  ])('it should keep only the code and the message of %s', (_case, body) => {
    // Arrange
    const error = new MerchantRefusalError(422, body);

    // Act
    const summary = error.summary;

    // Assert
    expect(summary).toEqual({ code: 'Refused', message: 'No email' });
  });

  test('it should keep nothing of a body that is a text', () => {
    // Arrange
    const error = new MerchantRefusalError(422, 'Jane Doe, Main Street 1');

    // Act
    const summary = error.summary;

    // Assert
    expect(summary).toEqual({});
  });

  test('it should cut a long message to 200 characters', () => {
    // Arrange
    const error = new MerchantRefusalError(422, { message: 'x'.repeat(500) });

    // Act
    const summary = error.summary;

    // Assert
    expect(summary.message).toHaveLength(200);
  });
});
