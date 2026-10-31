import {
  convertExternalLineIdToCartLine,
  convertToExternalLineId,
} from '@core/services/converters/external-line-id.converter.js';

describe('convertToExternalLineId', () => {
  test('it should join the cart id without dashes and the line number', () => {
    // Act
    const externalLineId = convertToExternalLineId('a1b2c3d4-e5f6-4711-8899-aabbccddeeff', 3);

    // Assert
    expect(externalLineId).toBe('a1b2c3d4e5f647118899aabbccddeeff-3');
  });
});

describe('convertExternalLineIdToCartLine', () => {
  test('it should answer the cart id with its dashes and the line number', () => {
    // Act
    const cartLine = convertExternalLineIdToCartLine('a1b2c3d4e5f647118899aabbccddeeff-12');

    // Assert
    expect(cartLine).toEqual({ cartId: 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff', lineNumber: 12 });
  });

  test('it should read back what convertToExternalLineId builds', () => {
    // Arrange
    const externalLineId = convertToExternalLineId('0f8fad5b-d9cb-469f-a165-70867728950e', 1);

    // Act
    const cartLine = convertExternalLineIdToCartLine(externalLineId);

    // Assert
    expect(cartLine).toEqual({ cartId: '0f8fad5b-d9cb-469f-a165-70867728950e', lineNumber: 1 });
  });

  test.each([
    ['an empty text', ''],
    ['a line id of the merchant', 'line-1'],
    ['a cart id with its dashes', 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff-1'],
    ['a cart id that is too short', 'a1b2c3d4e5f647118899aabbccddee-1'],
    ['a cart id that is not hexadecimal', 'z1b2c3d4e5f647118899aabbccddeeff-1'],
    ['no line number', 'a1b2c3d4e5f647118899aabbccddeeff'],
    ['a line number that is not a number', 'a1b2c3d4e5f647118899aabbccddeeff-x'],
    ['a line number of zero', 'a1b2c3d4e5f647118899aabbccddeeff-0'],
  ])('it should answer undefined for %s', (_case, externalLineId) => {
    // Act
    const cartLine = convertExternalLineIdToCartLine(externalLineId);

    // Assert
    expect(cartLine).toBeUndefined();
  });
});
