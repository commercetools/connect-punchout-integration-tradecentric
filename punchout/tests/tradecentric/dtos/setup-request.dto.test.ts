import { aSetupRequest } from '@tests/helpers/tradecentric.fixtures.js';
import { TradeCentricPunchoutSessionDraft } from '@tradecentric/dtos/setup-request.dto.js';
import { Value } from 'typebox/value';

describe('TradeCentricPunchoutSessionDraft', () => {
  test('it should parse a missing operation as create', () => {
    // Arrange
    const request = aSetupRequest();
    delete request.params.body.operation;

    // Act
    const withDefaults = Value.Default(TradeCentricPunchoutSessionDraft, request);

    // Assert
    expect(withDefaults).toMatchObject({ params: { body: { operation: 'create' } } });
  });
});
