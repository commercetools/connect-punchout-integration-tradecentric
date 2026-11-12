import { AppError } from '@core/libs/errors/app.error.js';
import { TradeCentricRefusalError } from '@tradecentric/errors/tradecentric-refusal.error.js';

describe('TradeCentricRefusalError', () => {
  test('it should be an application error answered as a TradeCentricRefusal with a 400', () => {
    // Act
    const error = new TradeCentricRefusalError(400, { message: 'Request is not valid' });

    // Assert
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'TradeCentricRefusal', httpStatus: 400 });
  });

  test('it should give the reason TradeCentric gave in its message', () => {
    // Act
    const error = new TradeCentricRefusalError(400, { message: ' Request is not valid ' });

    // Assert
    expect(error.message).toBe('TradeCentric refused the call: Request is not valid');
  });

  test('it should read the reason from error when the body has no message', () => {
    // Act
    const error = new TradeCentricRefusalError(422, { error: 'Unknown session' });

    // Assert
    expect(error.message).toBe('TradeCentric refused the call: Unknown session');
  });

  test.each([
    ['a body that is text', 'nope'],
    ['an empty body', ''],
    ['no body', undefined],
    ['a null body', null],
    ['a JSON array', ['Request is not valid']],
    ['a message that is not text', { message: 42 }],
    ['a blank message', { message: '  ' }],
    ['an object without a reason', { code: 'x' }],
  ])('it should fall back to a generic message with the status for %s', (_name, body) => {
    // Act
    const error = new TradeCentricRefusalError(400, body);

    // Assert
    expect(error.message).toBe('TradeCentric refused the call with 400');
  });

  test('it should keep the status and the whole body, only in the private fields', () => {
    // Arrange
    const body = { message: 'Request is not valid', details: ['items.0.uom'] };

    // Act
    const error = new TradeCentricRefusalError(400, body);

    // Assert
    expect(error.status).toBe(400);
    expect(error.body).toBe(body);
    expect(error.privateFields).toEqual({ status: 400, body });
    expect(error.fields).toEqual({});
  });
});
