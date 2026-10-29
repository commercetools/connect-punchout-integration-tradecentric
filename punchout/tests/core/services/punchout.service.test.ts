import type { Session } from '@core/clients/commercetools/types/session.type.js';
import { ErrorNotFound, ErrorPunchoutRefused } from '@core/libs/errors/app.error.js';
import type { PunchoutSessionDraft } from '@core/services/types/punchout.type.js';
import { aSession } from '@tests/helpers/commercetools.mock.js';
import {
  aPunchoutService,
  fakeCustomerApi,
  fakePunchoutGatewayService,
  fakeSessionApi,
} from '@tests/helpers/server.helper.js';

const draft: PunchoutSessionDraft = {
  operation: 'create',
  buyer: { email: 'contact@buyer.com', name: 'Contact Name', uniqueId: 'contact.name' },
  shipTo: {
    id: 'Main',
    name: 'Main Office',
    streets: '8401 Mayland Dr #5889',
    city: 'Richmond',
    state: 'VA',
    postalCode: '23294',
    country: 'United States',
    countryCode: 'US',
  },
  returnUrl: 'https://connect.tradecentric.com/gateway/link/api/id/fV6ae1e2e82fa51',
  externalSessionId: 'fV6ae1e2e82fa51',
  extras: { mode: 'production' },
};

const storedSession = (overrides: Partial<Session> = {}): Session =>
  aSession({
    id: 'ses-1',
    expiryAt: '2026-10-29T11:00:00.000Z',
    metadata: { punchout: draft },
    customer: { customerRef: { id: 'cus-1' } },
    ...overrides,
  });

const knownBuyer = () => {
  const customerApi = fakeCustomerApi();
  vi.mocked(customerApi.findByEmail).mockResolvedValue({ id: 'cus-1' });

  return customerApi;
};

describe('PunchoutService.createPunchoutSession', () => {
  test("it should keep the session in the Session API, with the buyer's customer", async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const customerApi = knownBuyer();
    const punchoutService = aPunchoutService({ sessionApi, customerApi });

    // Act
    await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(customerApi.findByEmail).toHaveBeenCalledWith('contact@buyer.com');
    expect(sessionApi.create).toHaveBeenCalledWith({
      metadata: { punchout: draft },
      customer: { customerRef: { id: 'cus-1' } },
    });
  });

  test('it should refuse a buyer no customer has the email of', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const customerApi = fakeCustomerApi();
    vi.mocked(customerApi.findByEmail).mockResolvedValue(undefined);
    const punchoutService = aPunchoutService({ sessionApi, customerApi });

    // Act
    const act = punchoutService.createPunchoutSession(draft);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorPunchoutRefused,
      errorUrl: 'https://shop.test/punchout/error?error=unknown_buyer',
    });
    expect(sessionApi.create).not.toHaveBeenCalled();
  });

  test('it should refuse a buyer without an email', async () => {
    // Arrange
    const customerApi = fakeCustomerApi();
    const punchoutService = aPunchoutService({ customerApi });

    // Act
    const act = punchoutService.createPunchoutSession({ ...draft, buyer: { name: 'Contact Name' } });

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorPunchoutRefused,
      errorUrl: 'https://shop.test/punchout/error?error=missing_buyer_email',
    });
    expect(customerApi.findByEmail).not.toHaveBeenCalled();
  });

  test("it should answer the merchant's start url with the session id", async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const punchoutService = aPunchoutService({ sessionApi, customerApi: knownBuyer() });

    // Act
    const answer = await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(answer).toEqual({ startUrl: 'https://shop.test/punchout/start?session=ses-1' });
  });
});

describe('PunchoutService.getPunchoutSession', () => {
  test('it should answer what the merchant needs to sign the buyer in', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.get).mockResolvedValue(storedSession());
    const punchoutService = aPunchoutService({ sessionApi });

    // Act
    const session = await punchoutService.getPunchoutSession('ses-1');

    // Assert
    expect(session).toEqual({
      id: 'ses-1',
      operation: 'create',
      customerId: 'cus-1',
      buyer: draft.buyer,
      shipTo: draft.shipTo,
      returnUrl: draft.returnUrl,
      externalSessionId: 'fV6ae1e2e82fa51',
      expiresAt: '2026-10-29T11:00:00.000Z',
    });
  });

  test.each([
    ['an expired session', storedSession({ state: 'EXPIRED' })],
    ['a session that is not a punchout session', storedSession({ metadata: {} })],
  ])('it should not find %s', async (_case, stored) => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.get).mockResolvedValue(stored);
    const punchoutService = aPunchoutService({ sessionApi });

    // Act
    const act = punchoutService.getPunchoutSession('ses-1');

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorNotFound);
  });
});

describe('PunchoutService.createCartTransfer', () => {
  test('it should send the cart to the gateway with the session and answer its redirect url', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.get).mockResolvedValue(storedSession());
    const punchoutGatewayService = fakePunchoutGatewayService();
    vi.mocked(punchoutGatewayService.sendCartTransfer).mockResolvedValue({ redirectUrl: 'https://tc.test/return' });
    const punchoutService = aPunchoutService({ sessionApi, punchoutGatewayService });
    const cart = {
      currency: 'USD',
      lines: [{ lineId: 'li-1', sku: 'SKU-1', quantity: 2, unitPrice: 10.5, description: 'Crane hook' }],
    };

    // Act
    const answer = await punchoutService.createCartTransfer('ses-1', cart);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(punchoutGatewayService.sendCartTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'ses-1', returnUrl: draft.returnUrl }),
      cart,
    );
  });
});
