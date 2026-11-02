import { aSetupRequest } from '@tests/helpers/tradecentric.fixtures.js';
import { SetupRequestDto } from '@tradecentric/dtos/setup-request.dto.js';
import { Value } from 'typebox/value';

describe('SetupRequestDto', () => {
  test('it should parse a missing operation as create', () => {
    // Arrange
    const { operation, ...request } = aSetupRequest();

    // Act
    const withDefaults = Value.Default(SetupRequestDto, request);

    // Assert
    expect(withDefaults).toMatchObject({ operation: 'create' });
  });
});
