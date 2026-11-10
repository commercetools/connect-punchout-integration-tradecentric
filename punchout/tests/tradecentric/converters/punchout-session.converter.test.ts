import { aSandboxSetupRequest, aSetupRequest } from '@tests/helpers/tradecentric.fixtures.js';
import { convertPunchoutSessionDraft } from '@tradecentric/converters/punchout-session.converter.js';
import { TradeCentricPunchoutSessionDraft } from '@tradecentric/dtos/setup-request.dto.js';
import { Value } from 'typebox/value';

describe('convertPunchoutSessionDraft', () => {
  test('it should map the session request to the PunchOut setup', () => {
    // Arrange
    const request = aSetupRequest();

    // Act
    const setup = convertPunchoutSessionDraft(request);

    // Assert
    expect(setup).toEqual({
      operation: 'create',
      customer: {
        email: 'contact@buyer.com',
        name: 'Contact Name',
        externalId: 'contact.name',
        organization: { id: '123', name: 'Buyer Corp.' },
      },
      shippingAddress: {
        id: 'Main',
        name: 'Main Office',
        streets: '3445 Seminole Trail #218',
        city: 'Charlottesville',
        state: 'VA',
        postalCode: '22911',
        country: 'United States',
        countryCode: 'US',
      },
      externalSessionId: 'ABCD1234efg567',
      additionalData: { mode: 'production', buyerCookie: 'SESSION-123456', items: [] },
    });
  });

  test('it should take the operation from the body of the request', () => {
    // Arrange
    const request = aSetupRequest();
    request.params.body.operation = 'inspect';

    // Act
    const setup = convertPunchoutSessionDraft(request);

    // Assert
    expect(setup.operation).toBe('inspect');
  });

  test('it should create the session when TradeCentric leaves the operation out', () => {
    // Arrange
    const request = aSetupRequest();
    delete request.params.body.operation;

    // Act
    const setup = convertPunchoutSessionDraft(request);

    // Assert
    expect(setup.operation).toBe('create');
  });

  test('it should leave out what the buyer system did not send', () => {
    // Arrange
    const request = aSetupRequest();
    request.params.body.contact = {};
    request.params.custom = { organisation_name: 'Buyer Corp.' };
    delete request.params.body.shipping;

    // Act
    const setup = convertPunchoutSessionDraft(request);

    // Assert
    expect(setup.customer).toEqual({ organization: { name: 'Buyer Corp.' } });
    expect(setup.shippingAddress).toBeUndefined();
  });
});

describe('convertPunchoutSessionDraft, with a sandbox request', () => {
  test('it should take the session key from the return url when pos is null', () => {
    // Arrange
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const draft = convertPunchoutSessionDraft(request);

    // Assert
    expect(draft.externalSessionId).toBe('fV6ae1e2e82fa51');
  });

  test('it should leave out the organization when TradeCentric sends none', () => {
    // Arrange
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const draft = convertPunchoutSessionDraft(request);

    // Assert
    expect(draft.customer).toEqual({ externalId: 'contact.name', email: 'contact@buyer.com', name: 'Contact Name' });
  });

  test('it should keep the redirect url TradeCentric sends', () => {
    // Arrange
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const draft = convertPunchoutSessionDraft(request);

    // Assert
    expect(draft.additionalData).toMatchObject({
      redirectUrl: 'https://connect.tradecentric.com/gateway/link/return/id/fV6ae1e2e82fa51/?redirect=1',
    });
  });
});
