import type { Cart } from '@commercetools/platform-sdk';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import {
  ErrorInvalidInput,
  ErrorInvalidOperation,
  ErrorNotFound,
  ErrorPunchoutRefused,
} from '@core/libs/errors/app.error.js';
import type { PunchoutSessionDraft } from '@core/services/types/punchout.type.js';
import { aCart, aCustomLineItem, aLineItem } from '@tests/helpers/cart.fixtures.js';
import { aSession } from '@tests/helpers/commercetools.mock.js';
import {
  aPunchoutService,
  fakeCartApi,
  fakeCustomerApi,
  fakeLogger,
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
  const cartId = 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff';
  const request = { cartId, lineItems: [{ id: 'li-1', classification: '24101600' }] };
  const sentTransfer = (overrides: Record<string, unknown> = {}) => ({
    cartId,
    status: 'sent',
    redirectUrl: 'https://tc.test/return',
    sentAt: '2026-10-29T10:30:00.000Z',
    ...overrides,
  });

  const transferWorld = (options: { session?: Session; cart?: Cart | undefined } = {}) => {
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.get).mockResolvedValue(options.session ?? storedSession());
    vi.mocked(sessionApi.update).mockResolvedValue(storedSession());
    const cartApi = fakeCartApi();
    if ('cart' in options && options.cart === undefined) {
      vi.mocked(cartApi.get).mockRejectedValue(new ErrorNotFound('cart', request.cartId));
    } else {
      vi.mocked(cartApi.get).mockResolvedValue(options.cart ?? aCart());
    }
    const punchoutGatewayService = fakePunchoutGatewayService();
    vi.mocked(punchoutGatewayService.sendCartTransfer).mockResolvedValue({ redirectUrl: 'https://tc.test/return' });
    const logger = fakeLogger();
    const punchoutService = aPunchoutService({ sessionApi, cartApi, punchoutGatewayService, logger });

    return { sessionApi, cartApi, punchoutGatewayService, logger, punchoutService };
  };

  test('it should send the cart it reads to the gateway with the session and answer its redirect url', async () => {
    // Arrange
    const { cartApi, punchoutGatewayService, punchoutService } = transferWorld();

    // Act
    const answer = await punchoutService.createCartTransfer('ses-1', request);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(cartApi.get).toHaveBeenCalledWith(cartId);
    expect(punchoutGatewayService.sendCartTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'ses-1', returnUrl: draft.returnUrl }),
      {
        cartId,
        currency: 'USD',
        total: 100,
        lines: [
          {
            externalLineId: 'a1b2c3d4e5f647118899aabbccddeeff-1',
            sku: 'SKU-1',
            quantity: 1,
            unitPrice: 100,
            description: 'Crane hook',
            language: 'en-US',
            unitOfMeasure: 'EA',
            classification: '24101600',
            classificationScheme: 'UNSPSC',
          },
        ],
      },
    );
  });

  test('it should keep the cart and the sent transfer on the session, next to its metadata', async () => {
    // Arrange
    const { sessionApi, punchoutService } = transferWorld();

    // Act
    await punchoutService.createCartTransfer('ses-1', request);

    // Assert
    expect(sessionApi.update).toHaveBeenCalledWith('ses-1', [
      { action: 'setCart', cartRef: { id: cartId } },
      {
        action: 'setMetadata',
        metadata: {
          punchout: draft,
          transfer: { cartId, status: 'sent', redirectUrl: 'https://tc.test/return', sentAt: expect.any(String) },
        },
      },
    ]);
  });

  test('it should still answer the redirect url when the session cannot be updated', async () => {
    // Arrange
    const { sessionApi, logger, punchoutService } = transferWorld();
    vi.mocked(sessionApi.update).mockRejectedValue(new Error('Session API down'));

    // Act
    const answer = await punchoutService.createCartTransfer('ses-1', request);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(logger.warn).toHaveBeenCalled();
  });

  test('it should answer the redirect url of a cart already sent, without sending it again', async () => {
    // Arrange
    const session = storedSession({ metadata: { punchout: draft, transfer: sentTransfer() } });
    const { cartApi, punchoutGatewayService, punchoutService } = transferWorld({ session });

    // Act
    const answer = await punchoutService.createCartTransfer('ses-1', request);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(cartApi.get).not.toHaveBeenCalled();
    expect(punchoutGatewayService.sendCartTransfer).not.toHaveBeenCalled();
  });

  test('it should refuse a second cart on a session that already sent one', async () => {
    // Arrange
    const session = storedSession({ metadata: { punchout: draft, transfer: sentTransfer({ cartId: 'other-cart' }) } });
    const { punchoutGatewayService, punchoutService } = transferWorld({ session });

    // Act
    const act = punchoutService.createCartTransfer('ses-1', request);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidOperation);
    expect(punchoutGatewayService.sendCartTransfer).not.toHaveBeenCalled();
  });

  test.each([
    ['a cart that does not exist', undefined],
    ["another customer's cart", aCart({ customerId: 'cus-2' })],
    ['an anonymous cart', aCart({ customerId: undefined })],
  ])('it should not find %s', async (_case, cart) => {
    // Arrange
    const { punchoutGatewayService, punchoutService } = transferWorld({ cart });

    // Act
    const act = punchoutService.createCartTransfer('ses-1', request);

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: ErrorNotFound, code: 'ResourceNotFound' });
    expect(punchoutGatewayService.sendCartTransfer).not.toHaveBeenCalled();
  });

  test('it should refuse a cart that is no longer active', async () => {
    // Arrange
    const { punchoutService } = transferWorld({ cart: aCart({ cartState: 'Ordered' }) });

    // Act
    const act = punchoutService.createCartTransfer('ses-1', request);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidOperation);
  });

  test.each([
    ['line item', { cartId, lineItems: [{ id: 'li-404', classification: '1' }] }],
    ['custom line item', { ...request, customLineItems: [{ id: 'li-1', classification: '1' }] }],
  ])('it should refuse a %s the cart does not have', async (_case, unknownLines) => {
    // Arrange
    const { punchoutGatewayService, punchoutService } = transferWorld();

    // Act
    const act = punchoutService.createCartTransfer('ses-1', unknownLines);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidInput);
    expect(punchoutGatewayService.sendCartTransfer).not.toHaveBeenCalled();
  });

  test('it should refuse lines without a classification and name them', async () => {
    // Arrange
    const cart = aCart({ customLineItems: [aCustomLineItem()] });
    const { punchoutGatewayService, punchoutService } = transferWorld({ cart });

    // Act
    const act = punchoutService.createCartTransfer('ses-1', { cartId });

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringMatching(/SKU-1.*li-1.*handling-fee.*cli-1/),
    });
    expect(punchoutGatewayService.sendCartTransfer).not.toHaveBeenCalled();
  });

  test('it should describe the lines with what the field mapping finds in the cart', async () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          variant: { id: 1, sku: 'SKU-1', attributes: [{ name: 'classification', value: '24101600' }] },
          custom: { type: { typeId: 'type', id: 'line-item-type' }, fields: { leadTimeDays: 4 } },
        }),
      ],
    });
    const { punchoutGatewayService, punchoutService } = transferWorld({ cart });

    // Act
    await punchoutService.createCartTransfer('ses-1', { cartId });

    // Assert
    expect(punchoutGatewayService.sendCartTransfer).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lines: [
          expect.objectContaining({ classification: '24101600', classificationScheme: 'UNSPSC', leadTimeDays: 4 }),
        ],
      }),
    );
  });

  test('it should describe the lines in English when the cart has no locale', async () => {
    // Arrange
    const cart = aCart({
      locale: undefined,
      lineItems: [aLineItem({ name: { 'de-DE': 'Kranhaken', 'en-US': 'Hook' } })],
    });
    const { punchoutGatewayService, punchoutService } = transferWorld({ cart });

    // Act
    await punchoutService.createCartTransfer('ses-1', request);

    // Assert
    expect(punchoutGatewayService.sendCartTransfer).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ lines: [expect.objectContaining({ description: 'Hook', language: 'en-US' })] }),
    );
  });
});
