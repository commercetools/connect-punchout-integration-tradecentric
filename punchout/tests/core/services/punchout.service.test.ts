import type { Cart } from '@commercetools/platform-sdk';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import { MerchantRefusalError } from '@core/clients/errors/merchant-refusal.error.js';
import { loadCoreConfig } from '@core/config/config.js';
import {
  ErrorBadGateway,
  ErrorGeneral,
  ErrorInvalidInput,
  ErrorInvalidOperation,
  ErrorInvalidPunchoutSession,
  ErrorNotFound,
} from '@core/libs/errors/app.error.js';
import { type PunchoutSessionDraft, PurchaseOrderIssueCode } from '@core/services/types/punchout.type.js';
import { aCart, aCustomLineItem, aLineItem, anOrder, aShippingInfo, usd } from '@tests/helpers/cart.fixtures.js';
import { aCustomer, aSession } from '@tests/helpers/commercetools.mock.js';
import { testConfig, testEnvironment } from '@tests/helpers/config.helper.js';
import { aCorePurchaseOrder, aPurchaseOrderLine, ORIGINAL_CART_ID } from '@tests/helpers/purchase-order.fixtures.js';
import {
  aPunchoutService,
  fakeCartApi,
  fakeCustomerApi,
  fakeLogger,
  fakeMerchantClient,
  fakeOrderApi,
  fakePunchoutGatewayService,
  fakeSessionApi,
  freezeCartsOnUpdate,
} from '@tests/helpers/server.helper.js';

const draft: PunchoutSessionDraft = {
  operation: 'create',
  customer: {
    email: 'contact@buyer.com',
    name: 'Contact Name',
    externalId: 'contact.name',
  },
  shippingAddress: {
    id: 'Main',
    name: 'Main Office',
    streets: '8401 Mayland Dr #5889',
    city: 'Richmond',
    state: 'VA',
    postalCode: '23294',
    country: 'United States',
    countryCode: 'US',
  },
  externalSessionId: 'fV6ae1e2e82fa51',
  additionalData: { mode: 'production' },
};

const storedSession = (overrides: Partial<Session> = {}): Session =>
  aSession({
    id: 'ses-1',
    expiryAt: '2026-10-29T11:00:00.000Z',
    metadata: { punchout: draft },
    customer: { customerRef: { id: 'cus-1' } },
    ...overrides,
  });

const knownCustomer = () => {
  const customerApi = fakeCustomerApi();
  vi.mocked(customerApi.findByIdOrKey).mockResolvedValue(aCustomer({ id: 'cus-1' }));
  vi.mocked(customerApi.findByEmail).mockResolvedValue(aCustomer({ id: 'cus-1' }));

  return customerApi;
};

const unknownCustomer = () => {
  const customerApi = fakeCustomerApi();
  vi.mocked(customerApi.findByIdOrKey).mockResolvedValue(undefined);
  vi.mocked(customerApi.findByEmail).mockResolvedValue(undefined);

  return customerApi;
};

const customerHookOffConfig = () => {
  const { MERCHANT_CUSTOMER_HOOK_URL: _customerUrl, ...environment } = testEnvironment();

  return loadCoreConfig(environment);
};

describe('PunchoutService.createPunchoutSession', () => {
  test("it should keep the session in the Session API, with the customer's commercetools customer", async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const customerApi = knownCustomer();
    const punchoutService = aPunchoutService({ sessionApi, customerApi });

    // Act
    await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(customerApi.findByIdOrKey).toHaveBeenCalledWith('contact.name');
    expect(customerApi.findByEmail).not.toHaveBeenCalled();
    expect(sessionApi.create).toHaveBeenCalledWith({
      metadata: { punchout: draft },
      expiresInSeconds: 21600,
      customer: { customerRef: { id: 'cus-1' } },
    });
  });

  test('it should find the customer by its email when no customer has its external id', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const customerApi = knownCustomer();
    vi.mocked(customerApi.findByIdOrKey).mockResolvedValue(undefined);
    const punchoutService = aPunchoutService({ sessionApi, customerApi });

    // Act
    await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(customerApi.findByEmail).toHaveBeenCalledWith('contact@buyer.com');
    expect(sessionApi.create).toHaveBeenCalledWith({
      metadata: { punchout: draft },
      expiresInSeconds: 21600,
      customer: { customerRef: { id: 'cus-1' } },
    });
  });

  test('it should find the customer by email when it has no external id', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const customerApi = knownCustomer();
    const punchoutService = aPunchoutService({ sessionApi, customerApi });

    // Act
    await punchoutService.createPunchoutSession({
      ...draft,
      customer: { email: 'contact@buyer.com' },
    });

    // Assert
    expect(customerApi.findByIdOrKey).not.toHaveBeenCalled();
    expect(customerApi.findByEmail).toHaveBeenCalledWith('contact@buyer.com');
  });

  test('it should not call the customer hook when it finds the customer', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const merchantClient = fakeMerchantClient();
    const punchoutService = aPunchoutService({ sessionApi, customerApi: knownCustomer(), merchantClient });

    // Act
    await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(merchantClient.post).not.toHaveBeenCalled();
  });

  test('it should throw not found for a customer no commercetools customer matches when the customer hook is off', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const punchoutService = aPunchoutService({
      config: customerHookOffConfig(),
      sessionApi,
      customerApi: unknownCustomer(),
    });

    // Act
    const act = punchoutService.createPunchoutSession(draft);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorNotFound);
    expect(sessionApi.create).not.toHaveBeenCalled();
  });

  test('it should not put the email in the not found error when the customer has no external id', async () => {
    // Arrange
    const punchoutService = aPunchoutService({ config: customerHookOffConfig(), customerApi: unknownCustomer() });

    // Act
    const act = punchoutService.createPunchoutSession({ ...draft, customer: { email: 'contact@buyer.com' } });

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorNotFound,
      message: expect.not.stringContaining('contact@buyer.com'),
    });
  });

  test('it should call the customer hook with the customer when no commercetools customer matches, and keep the session with the one it answers', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockResolvedValue({ id: 'cus-hook' });
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient });

    // Act
    await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(merchantClient.post).toHaveBeenCalledWith('https://shop.test/api/punchout/customers', {
      customer: draft.customer,
    });
    expect(sessionApi.create).toHaveBeenCalledWith({
      metadata: { punchout: draft },
      expiresInSeconds: 21600,
      customer: { customerRef: { id: 'cus-hook' } },
    });
  });

  test('it should refuse with its own message, not the merchant one, when the customer hook refuses the customer', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockRejectedValue(
      new MerchantRefusalError(422, {
        code: 'MissingEmail',
        message: 'No email',
        customer: { firstName: 'Jane', addresses: [{ streetName: 'Main Street' }] },
      }),
    );
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient });

    // Act
    const act = punchoutService.createPunchoutSession(draft);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: 'The merchant refused the customer',
    });
    expect(sessionApi.create).not.toHaveBeenCalled();
  });

  test('it should fail as a bad gateway when the customer hook fails', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockRejectedValue(new ErrorBadGateway('The merchant failed'));
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient });

    // Act
    const act = punchoutService.createPunchoutSession(draft);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
    expect(sessionApi.create).not.toHaveBeenCalled();
  });

  test.each([
    ['an empty object', {}],
    ['a text', 'cus-hook'],
    ['an id that is not a text', { id: 4512 }],
  ])('it should not find the customer when the customer hook responds %s', async (_case, response) => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockResolvedValue(response);
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient });

    // Act
    const act = punchoutService.createPunchoutSession(draft);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorNotFound);
    expect(sessionApi.create).not.toHaveBeenCalled();
  });

  test('it should log the call to the customer hook with the email masked, and how long the hook took to pick the customer', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockResolvedValue({ id: 'cus-hook' });
    const logger = fakeLogger();
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient, logger });

    // Act
    await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(logger.info).toHaveBeenCalledWith(
      { externalId: 'contact.name', email: 'con***' },
      'Calling the customer hook',
    );
    expect(logger.info).toHaveBeenCalledWith(
      { customerId: 'cus-hook', durationMs: expect.any(Number) },
      'Customer hook picked the customer',
    );
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain('contact@buyer.com');
  });

  test('it should log the call to the customer hook without an email when the customer has none', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockResolvedValue({ id: 'cus-hook' });
    const logger = fakeLogger();
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient, logger });

    // Act
    await punchoutService.createPunchoutSession({ ...draft, customer: { externalId: 'contact.name' } });

    // Assert
    expect(logger.info).toHaveBeenCalledWith({ externalId: 'contact.name' }, 'Calling the customer hook');
    expect(logger.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ email: expect.anything() }),
      'Calling the customer hook',
    );
  });

  test('it should log a warning with the merchant status, the code and message of its refusal, and how long the hook took, when the merchant refuses the customer', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockRejectedValue(
      new MerchantRefusalError(422, {
        code: 'MissingEmail',
        message: 'No email',
        customer: { firstName: 'Jane', addresses: [{ streetName: 'Main Street' }] },
      }),
    );
    const logger = fakeLogger();
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient, logger });

    // Act
    await expect(punchoutService.createPunchoutSession(draft)).rejects.toBeInstanceOf(ErrorInvalidOperation);

    // Assert
    expect(logger.warn).toHaveBeenCalledWith(
      { durationMs: expect.any(Number), status: 422, refusal: { code: 'MissingEmail', message: 'No email' } },
      'The customer hook refused the customer',
    );
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('Main Street');
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('contact@buyer.com');
  });

  test('it should log a warning with how long the hook took when the merchant fails', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockRejectedValue(new ErrorBadGateway('The merchant failed'));
    const logger = fakeLogger();
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient, logger });

    // Act
    await expect(punchoutService.createPunchoutSession(draft)).rejects.toBeInstanceOf(ErrorBadGateway);

    // Assert
    expect(logger.warn).toHaveBeenCalledWith(
      { durationMs: expect.any(Number), error: expect.any(ErrorBadGateway) },
      'The customer hook failed',
    );
  });

  test('it should log a warning with how long the hook took, but not the response, when it responds without a customer id', async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockResolvedValue({ id: 4512, firstName: 'Jane' });
    const logger = fakeLogger();
    const punchoutService = aPunchoutService({ sessionApi, customerApi: unknownCustomer(), merchantClient, logger });

    // Act
    await expect(punchoutService.createPunchoutSession(draft)).rejects.toBeInstanceOf(ErrorNotFound);

    // Assert
    expect(logger.warn).toHaveBeenCalledWith(
      { durationMs: expect.any(Number) },
      'The customer hook responded without a customer id',
    );
  });

  test('it should throw invalid input for a customer without an external id and an email', async () => {
    // Arrange
    const customerApi = fakeCustomerApi();
    const merchantClient = fakeMerchantClient();
    const punchoutService = aPunchoutService({ customerApi, merchantClient });

    // Act
    const act = punchoutService.createPunchoutSession({
      ...draft,
      customer: { name: 'Contact Name' },
    });

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidInput);
    expect(customerApi.findByIdOrKey).not.toHaveBeenCalled();
    expect(customerApi.findByEmail).not.toHaveBeenCalled();
    expect(merchantClient.post).not.toHaveBeenCalled();
  });

  test("it should answer the merchant's start url with the session id", async () => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.create).mockResolvedValue(storedSession());
    const punchoutService = aPunchoutService({
      sessionApi,
      customerApi: knownCustomer(),
    });

    // Act
    const answer = await punchoutService.createPunchoutSession(draft);

    // Assert
    expect(answer).toEqual({
      startUrl: 'https://shop.test/punchout/start?session=ses-1',
    });
  });
});

describe('PunchoutService.getPunchoutSession', () => {
  test('it should answer what the merchant needs to sign the customer in', async () => {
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
      customer: {
        id: 'cus-1',
        externalId: 'contact.name',
        email: 'contact@buyer.com',
        name: 'Contact Name',
      },
      shippingAddress: draft.shippingAddress,
      externalSessionId: 'fV6ae1e2e82fa51',
      expiresAt: '2026-10-29T11:00:00.000Z',
    });
  });

  test.each([
    ['an expired session', storedSession({ state: 'EXPIRED' }), /is EXPIRED/],
    ['a session that is not a punchout session', storedSession({ metadata: {} }), /is not a punchout session/],
    ['a session without a customer', storedSession({ customer: undefined }), /has no customer/],
  ])('it should refuse %s, saying why', async (_case, stored, reason) => {
    // Arrange
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.get).mockResolvedValue(stored);
    const punchoutService = aPunchoutService({ sessionApi });

    // Act
    const act = punchoutService.getPunchoutSession('ses-1');

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidPunchoutSession,
      message: expect.stringMatching(reason),
    });
  });
});

describe('PunchoutService.transferCart', () => {
  const cartId = 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff';
  const request = {
    id: cartId,
    lineItems: [{ id: 'li-1', product: { classification: '24101600' } }],
  };

  const transferWorld = (options: { session?: Session; cart?: Cart | undefined } = {}) => {
    const sessionApi = fakeSessionApi();
    vi.mocked(sessionApi.get).mockResolvedValue(options.session ?? storedSession());
    vi.mocked(sessionApi.update).mockResolvedValue(storedSession());
    const cartApi = fakeCartApi();
    if ('cart' in options && options.cart === undefined) {
      vi.mocked(cartApi.get).mockRejectedValue(new ErrorNotFound('cart', request.id));
    } else {
      vi.mocked(cartApi.get).mockResolvedValue(options.cart ?? aCart());
    }
    freezeCartsOnUpdate(cartApi);
    const punchoutGatewayService = fakePunchoutGatewayService();
    vi.mocked(punchoutGatewayService.sendCart).mockResolvedValue({
      redirectUrl: 'https://tc.test/return',
    });
    const logger = fakeLogger();
    const punchoutService = aPunchoutService({
      sessionApi,
      cartApi,
      punchoutGatewayService,
      logger,
    });

    return {
      sessionApi,
      cartApi,
      punchoutGatewayService,
      logger,
      punchoutService,
    };
  };

  test('it should send the cart it gets to the gateway with the session and answer its redirect url', async () => {
    // Arrange
    const { cartApi, punchoutGatewayService, punchoutService } = transferWorld();

    // Act
    const answer = await punchoutService.transferCart('ses-1', request);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(cartApi.get).toHaveBeenCalledWith(cartId);
    expect(punchoutGatewayService.sendCart).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'ses-1',
        externalSessionId: draft.externalSessionId,
      }),
      {
        cartId,
        currency: 'USD',
        total: 100,
        lines: [
          {
            id: 'li-1',
            sku: 'SKU-1',
            quantity: 1,
            unitPrice: 100,
            description: 'Crane hook',
            language: 'en-US',
            unitOfMeasure: 'EA',
            classification: '24101600',
          },
        ],
      },
    );
  });

  test('it should keep the cart and the sent transfer on the session, next to its metadata', async () => {
    // Arrange
    const { sessionApi, punchoutService } = transferWorld();

    // Act
    await punchoutService.transferCart('ses-1', request);

    // Assert
    expect(sessionApi.update).toHaveBeenCalledWith('ses-1', [
      { action: 'setCart', cartRef: { id: cartId } },
      {
        action: 'setMetadata',
        metadata: {
          punchout: draft,
          transfer: {
            cartId,
            status: 'sent',
            redirectUrl: 'https://tc.test/return',
            sentAt: expect.any(String),
          },
        },
      },
    ]);
  });

  test('it should still answer the redirect url when the session cannot be updated', async () => {
    // Arrange
    const { sessionApi, logger, punchoutService } = transferWorld();
    vi.mocked(sessionApi.update).mockRejectedValue(new Error('Session API down'));

    // Act
    const answer = await punchoutService.transferCart('ses-1', request);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(logger.warn).toHaveBeenCalled();
  });

  test('it should refuse a cart already sent, without sending it again', async () => {
    // Arrange
    const session = storedSession({ activeCart: { cartRef: { id: cartId } } });
    const { punchoutGatewayService, punchoutService } = transferWorld({
      session,
    });

    // Act
    const act = punchoutService.transferCart('ses-1', request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringMatching(/already transferred/),
    });
    expect(punchoutGatewayService.sendCart).not.toHaveBeenCalled();
  });

  test('it should refuse a second cart on a session that already sent one', async () => {
    // Arrange
    const session = storedSession({
      activeCart: { cartRef: { id: 'other-cart' } },
    });
    const { punchoutGatewayService, punchoutService } = transferWorld({
      session,
    });

    // Act
    const act = punchoutService.transferCart('ses-1', request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringMatching(/another cart/),
    });
    expect(punchoutGatewayService.sendCart).not.toHaveBeenCalled();
  });

  test('it should not find a cart that does not exist', async () => {
    // Arrange
    const { punchoutGatewayService, punchoutService } = transferWorld({
      cart: undefined,
    });

    // Act
    const act = punchoutService.transferCart('ses-1', request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorNotFound,
      code: 'ResourceNotFound',
    });
    expect(punchoutGatewayService.sendCart).not.toHaveBeenCalled();
  });

  test.each([
    ["another customer's cart", aCart({ customerId: 'cus-2' }), /belongs to the customer cus-2/],
    ['an anonymous cart', aCart({ customerId: undefined }), /not associated to a customer/],
  ])('it should refuse %s, saying why', async (_case, cart, reason) => {
    // Arrange
    const { punchoutGatewayService, punchoutService } = transferWorld({ cart });

    // Act
    const act = punchoutService.transferCart('ses-1', request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringMatching(reason),
    });
    expect(punchoutGatewayService.sendCart).not.toHaveBeenCalled();
  });

  test('it should refuse a cart that is no longer active', async () => {
    // Arrange
    const { punchoutService } = transferWorld({
      cart: aCart({ cartState: 'Ordered' }),
    });

    // Act
    const act = punchoutService.transferCart('ses-1', request);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidOperation);
  });

  test('it should freeze the cart once the gateway has it, so nobody changes it any more', async () => {
    // Arrange
    const { cartApi, punchoutGatewayService, punchoutService } = transferWorld();

    // Act
    await punchoutService.transferCart('ses-1', request);

    // Assert
    expect(cartApi.update).toHaveBeenCalledWith({ id: cartId, version: 1 }, [{ action: 'freezeCart' }], {
      retryOnConflict: true,
    });
    expect(vi.mocked(punchoutGatewayService.sendCart).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(cartApi.update).mock.invocationCallOrder[0] as number,
    );
  });

  test('it should not touch a cart it refuses', async () => {
    // Arrange
    const { cartApi, punchoutGatewayService, punchoutService } = transferWorld({
      cart: aCart({ cartState: 'Ordered' }),
    });

    // Act
    const act = punchoutService.transferCart('ses-1', request);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidOperation);
    expect(punchoutGatewayService.sendCart).not.toHaveBeenCalled();
    expect(cartApi.update).not.toHaveBeenCalled();
  });

  test('it should still answer the redirect url when the cart cannot be frozen', async () => {
    // Arrange
    const { cartApi, logger, punchoutService } = transferWorld();
    vi.mocked(cartApi.update).mockRejectedValue(new Error('Cart API down'));

    // Act
    const answer = await punchoutService.transferCart('ses-1', request);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(logger.warn).toHaveBeenCalled();
  });

  test('it should leave the cart and the session alone when the gateway fails', async () => {
    // Arrange
    const { cartApi, sessionApi, punchoutGatewayService, punchoutService } = transferWorld();
    const failure = new ErrorBadGateway('The gateway refused the cart');
    vi.mocked(punchoutGatewayService.sendCart).mockRejectedValue(failure);

    // Act
    const act = punchoutService.transferCart('ses-1', request);

    // Assert
    await expect(act).rejects.toBe(failure);
    expect(cartApi.update).not.toHaveBeenCalled();
    expect(sessionApi.update).not.toHaveBeenCalled();
  });

  test('it should send a cart that is already frozen without freezing it again', async () => {
    // Arrange
    const { cartApi, punchoutGatewayService, punchoutService } = transferWorld({
      cart: aCart({ cartState: 'Frozen' }),
    });

    // Act
    const answer = await punchoutService.transferCart('ses-1', request);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(punchoutGatewayService.sendCart).toHaveBeenCalled();
    expect(cartApi.update).not.toHaveBeenCalled();
  });

  test.each([
    [
      'only',
      {
        id: cartId,
        lineItems: [{ id: 'li-404', product: { classification: '1' } }],
      },
    ],
    ['among lines it has', { ...request, lineItems: [...request.lineItems, { id: 'cli-404' }] }],
  ])('it should leave out a line the cart does not have, and still send the cart, %s', async (_case, unknownLines) => {
    // Arrange
    const { punchoutGatewayService, punchoutService } = transferWorld();

    // Act
    const answer = await punchoutService.transferCart('ses-1', unknownLines);

    // Assert
    expect(answer).toEqual({ redirectUrl: 'https://tc.test/return' });
    expect(punchoutGatewayService.sendCart).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lines: [expect.objectContaining({ sku: 'SKU-1' })],
      }),
    );
  });

  test('it should send lines without a classification without one', async () => {
    // Arrange
    const cart = aCart({ customLineItems: [aCustomLineItem()] });
    const { punchoutGatewayService, punchoutService } = transferWorld({ cart });

    // Act
    await punchoutService.transferCart('ses-1', { id: cartId });

    // Assert
    const lines = vi.mocked(punchoutGatewayService.sendCart).mock.calls[0]?.[1].lines;
    expect(lines?.map(({ sku, classification }) => ({ sku, classification }))).toEqual([
      { sku: 'SKU-1', classification: undefined },
      { sku: 'handling-fee', classification: undefined },
    ]);
  });

  test('it should describe the lines with what the cart holds in its fixed places', async () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          variant: {
            id: 1,
            sku: 'SKU-1',
            attributes: [{ name: 'classification', value: '24101600' }],
          },
          custom: {
            type: { typeId: 'type', id: 'line-item-type' },
            fields: { leadTimeDays: 4 },
          },
        }),
      ],
    });
    const { punchoutGatewayService, punchoutService } = transferWorld({ cart });

    // Act
    await punchoutService.transferCart('ses-1', { id: cartId });

    // Assert
    expect(punchoutGatewayService.sendCart).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            classification: '24101600',
            leadTimeDays: 4,
          }),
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
    await punchoutService.transferCart('ses-1', request);

    // Assert
    expect(punchoutGatewayService.sendCart).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lines: [expect.objectContaining({ description: 'Hook', language: 'en-US' })],
      }),
    );
  });
});

describe('PunchoutService.createPurchaseOrder', () => {
  const NEW_CART_ID = 'b2c3d4e5-f6a7-4811-9900-bbccddeeff00';

  const purchaseOrderSetup = (
    options: {
      originalCustomFields?: Record<string, unknown>;
      originalCart?: Partial<Cart>;
      newCart?: Partial<Cart>;
    } = {},
  ) => {
    const originalCart = aCart({
      ...options.originalCart,
      businessUnit: { typeId: 'business-unit', key: 'buyer-corp' },
      store: { typeId: 'store', key: 'b2b-us' },
      country: 'US',
      custom: options.originalCustomFields
        ? {
            type: { typeId: 'type', id: 'cart-type' },
            fields: options.originalCustomFields,
          }
        : undefined,
    });
    const newCart = aCart({
      id: NEW_CART_ID,
      version: 1,
      lineItems: [
        aLineItem({
          id: 'new-li-1',
          key: 'li-1',
        }),
      ],
      purchaseOrderNumber: 'PO-123',
      shippingAddress: { country: 'US' },
      shippingInfo: aShippingInfo({ shippingMethod: { typeId: 'shipping-method', id: 'ground' } }),
      ...options.newCart,
    });

    const cartApi = fakeCartApi();
    vi.mocked(cartApi.get).mockImplementation(async (id) => {
      if (id === originalCart.id) {
        return originalCart;
      }

      if (id === NEW_CART_ID) {
        return { ...newCart, version: 3 };
      }

      throw new ErrorNotFound('cart', id);
    });
    vi.mocked(cartApi.create).mockResolvedValue(newCart);
    vi.mocked(cartApi.update).mockImplementation(async (cart, actions) => ({
      ...newCart,
      version: cart.version + 1,
      lineItems: newCart.lineItems.map((item) => {
        const priced = actions.find((action) => action.action === 'setLineItemPrice' && action.lineItemId === item.id);

        const unitCents = priced?.action === 'setLineItemPrice' ? priced.externalPrice?.centAmount : undefined;

        return unitCents === undefined ? item : { ...item, totalPrice: usd(unitCents * item.quantity) };
      }),
    }));

    const orderApi = fakeOrderApi();
    vi.mocked(orderApi.createFromCart).mockResolvedValue(anOrder({ id: 'order-1' }));

    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockResolvedValue(anOrder({ id: 'order-1' }));
    const logger = fakeLogger();

    return {
      originalCart,
      newCart,
      cartApi,
      orderApi,
      merchantClient,
      logger,
    };
  };

  const anOrderPricedAt = (centAmount: number) =>
    aCorePurchaseOrder({
      amount: usd(centAmount),
      lineItems: [aPurchaseOrderLine({ unitPrice: usd(centAmount) })],
    });

  const hookOffConfig = (overrides: Record<string, string> = {}) => {
    const { MERCHANT_ORDER_HOOK_URL: _orderUrl, ...environment } = testEnvironment(overrides);

    return loadCoreConfig(environment);
  };

  const servicePurchaseOrder = (setup: ReturnType<typeof purchaseOrderSetup>, config = testConfig()) =>
    aPunchoutService({
      config,
      cartApi: setup.cartApi,
      orderApi: setup.orderApi,
      merchantClient: setup.merchantClient,
      logger: setup.logger,
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-30T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('it should answer the order an earlier delivery of the same purchase order created, and do nothing else', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.orderApi.findByPurchaseOrderNumber).mockResolvedValue(
      anOrder({
        id: 'order-0',
        orderNumber: 'SO-0',
        purchaseOrderNumber: 'PO-123',
      }),
    );

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'SO-0' });
    expect(setup.orderApi.findByPurchaseOrderNumber).toHaveBeenCalledWith('PO-123');
    expect(setup.cartApi.get).not.toHaveBeenCalled();
    expect(setup.cartApi.create).not.toHaveBeenCalled();
    expect(setup.merchantClient.post).not.toHaveBeenCalled();
  });

  test('it should answer the id of the earlier order when it has no order number', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.orderApi.findByPurchaseOrderNumber).mockResolvedValue(anOrder({ id: 'order-0' }));

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-0' });
  });

  test('it should build a new cart from the purchase order, in the context of the original cart', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(setup.cartApi.get).toHaveBeenCalledWith(ORIGINAL_CART_ID);
    expect(setup.cartApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        currency: 'USD',
        customerId: 'cus-1',
        businessUnit: { typeId: 'business-unit', key: 'buyer-corp' },
        store: { typeId: 'store', key: 'b2b-us' },
        purchaseOrderNumber: 'PO-123',
        lineItems: [{ key: 'li-1', sku: 'SKU-1', quantity: 1 }],
      }),
    );
  });

  test('it should create the order from the new cart and answer its id when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    const answer = await servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(setup.merchantClient.post).not.toHaveBeenCalled();
    expect(setup.orderApi.createFromCart).toHaveBeenCalledWith({ id: NEW_CART_ID, version: 1 });
    expect(answer).toEqual({ orderId: 'order-1' });
    expect(setup.cartApi.delete).not.toHaveBeenCalled();
  });

  test('it should create the order from the cart with the prices set when the order hook is off, as a changed price is accepted by default', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    await servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(anOrderPricedAt(9250));

    // Assert
    expect(setup.orderApi.createFromCart).toHaveBeenCalledWith({ id: NEW_CART_ID, version: 2 });
  });

  test('it should set the purchase order price on the lines commercetools priced differently', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = anOrderPricedAt(9250);

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    expect(setup.cartApi.update).toHaveBeenCalledWith({ id: NEW_CART_ID, version: 1 }, [
      {
        action: 'setLineItemPrice',
        lineItemId: 'new-li-1',
        externalPrice: usd(9250),
      },
    ]);
  });

  test('it should not update the cart when every price is the purchase order price', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(setup.cartApi.update).not.toHaveBeenCalled();
  });

  test('it should call the order hook with the original cart, the new cart and the purchase order, and answer the order it creates', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockResolvedValue(
      anOrder({ id: 'order-hook', orderNumber: 'SO-2026-004512' }),
    );
    const order = aCorePurchaseOrder();

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    expect(setup.merchantClient.post).toHaveBeenCalledWith('https://shop.test/api/punchout/purchase-orders', {
      originalCartId: ORIGINAL_CART_ID,
      cartId: NEW_CART_ID,
      issues: [],
      purchaseOrder: order,
    });
    expect(setup.orderApi.createFromCart).not.toHaveBeenCalled();
    expect(answer).toEqual({ orderId: 'SO-2026-004512' });
  });

  test('it should call the order hook with every issue it detected, and refuse none of them', async () => {
    // Arrange
    const setup = purchaseOrderSetup({ newCart: { shippingAddress: undefined, shippingInfo: undefined } });

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(9250));

    // Assert
    expect(setup.merchantClient.post).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        issues: [
          { code: PurchaseOrderIssueCode.LineItemPriceMismatch, lineItemIds: ['li-1'] },
          { code: PurchaseOrderIssueCode.MissingShippingAddress },
          { code: PurchaseOrderIssueCode.MissingShippingMethod },
        ],
      }),
    );
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should log the issues it detected', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(9250));

    // Assert
    expect(setup.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ poNumber: 'PO-123', cartId: NEW_CART_ID, issues: ['lineItemPriceMismatch'] }),
      'Purchase order issues detected',
    );
  });

  test.each([
    ['a price mismatch', anOrderPricedAt(9250), 'lineItemPriceMismatch'],
    [
      'a quantity mismatch',
      aCorePurchaseOrder({ lineItems: [aPurchaseOrderLine({ quantity: 4 })] }),
      'lineItemQuantityMismatch',
    ],
  ])(
    'it should refuse %s it does not accept and delete the new cart when the order hook is off',
    async (_case, order, code) => {
      // Arrange
      const setup = purchaseOrderSetup();
      const config = hookOffConfig({ PURCHASE_ORDER_ACCEPTED_ISSUES: 'missingShippingMethod' });

      // Act
      const act = servicePurchaseOrder(setup, config).createPurchaseOrder(order);

      // Assert
      await expect(act).rejects.toMatchObject({
        constructor: ErrorInvalidOperation,
        message: expect.stringContaining(code),
      });
      expect(setup.cartApi.update).not.toHaveBeenCalled();
      expect(setup.orderApi.createFromCart).not.toHaveBeenCalled();
      expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
    },
  );

  test('it should create the order with a quantity mismatch, as it is accepted by default, when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = aCorePurchaseOrder({ lineItems: [aPurchaseOrderLine({ quantity: 4 })] });

    // Act
    const answer = await servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(order);

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
    expect(setup.cartApi.create).toHaveBeenCalledWith(
      expect.objectContaining({ lineItems: [{ key: 'li-1', sku: 'SKU-1', quantity: 4 }] }),
    );
  });

  test('it should create the order without a line the purchase order removed, as it is accepted by default, when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup({
      originalCart: {
        lineItems: [aLineItem({ id: 'li-1' }), aLineItem({ id: 'li-2', variant: { id: 1, sku: 'SKU-2' } })],
      },
    });

    // Act
    const answer = await servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
    expect(setup.cartApi.create).toHaveBeenCalledWith(
      expect.objectContaining({ lineItems: [{ key: 'li-1', sku: 'SKU-1', quantity: 1 }] }),
    );
  });

  test('it should refuse a removed line it does not accept when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup({
      originalCart: {
        lineItems: [aLineItem({ id: 'li-1' }), aLineItem({ id: 'li-2', variant: { id: 1, sku: 'SKU-2' } })],
      },
    });
    const config = hookOffConfig({ PURCHASE_ORDER_ACCEPTED_ISSUES: 'missingShippingMethod' });

    // Act
    const act = servicePurchaseOrder(setup, config).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringContaining('lineItemRemoved'),
    });
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
  });

  test('it should refuse a cart without a shipping address by default when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup({ newCart: { shippingAddress: undefined } });

    // Act
    const act = servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringContaining('missingShippingAddress'),
    });
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
  });

  test('it should create the order from a cart without a shipping address it accepts when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup({ newCart: { shippingAddress: undefined } });
    const config = hookOffConfig({ PURCHASE_ORDER_ACCEPTED_ISSUES: 'missingShippingAddress' });

    // Act
    const answer = await servicePurchaseOrder(setup, config).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should refuse a cart without a shipping method it does not accept when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup({ newCart: { shippingInfo: undefined } });
    const config = hookOffConfig({ PURCHASE_ORDER_ACCEPTED_ISSUES: 'lineItemPriceMismatch' });

    // Act
    const act = servicePurchaseOrder(setup, config).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringContaining('missingShippingMethod'),
    });
  });

  test('it should refuse a purchase order whose original cart is older than the configured days and whose price changed when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.setSystemTime(new Date('2026-12-27T10:00:01.000Z'));

    // Act
    const act = servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(anOrderPricedAt(12000));

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringMatching(/60 days.*SKU-1/),
    });
  });

  test('it should create the order from a cart without a shipping method when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup({ newCart: { shippingInfo: undefined } });

    // Act
    const answer = await servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should answer the id of the order the hook creates when it has no order number', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockResolvedValue(anOrder({ id: 'order-hook', orderNumber: undefined }));

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-hook' });
  });

  test('it should call the order hook with the cart as the prices left it', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(9250));

    // Assert
    expect(setup.merchantClient.post).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ cartId: NEW_CART_ID }),
    );
    expect(setup.cartApi.update).toHaveBeenCalledTimes(1);
  });

  test('it should refuse with its own message, not the merchant one, and delete the new cart when the order hook refuses', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockRejectedValue(
      new MerchantRefusalError(422, {
        errors: [{ code: 'Discontinued', message: 'SKU-1 is discontinued' }],
        shippingAddress: { streetName: 'Main Street' },
      }),
    );

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidInput,
      message: 'The merchant refused the purchase order',
    });
    expect(setup.orderApi.createFromCart).not.toHaveBeenCalled();
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID, version: 3 }));
  });

  test('it should log the call to the order hook, and how long it took to create the order', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockResolvedValue(anOrder({ id: 'order-hook', orderNumber: 'SO-1' }));

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(setup.logger.info).toHaveBeenCalledWith(
      { poNumber: 'PO-123', cartId: NEW_CART_ID },
      'Calling the order hook',
    );
    expect(setup.logger.info).toHaveBeenCalledWith(
      { orderId: 'order-hook', durationMs: expect.any(Number) },
      'Order hook created the order',
    );
  });

  test('it should log a warning with the merchant status, the message of its refusal, and how long the hook took, when the merchant refuses the order', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockRejectedValue(
      new MerchantRefusalError(422, {
        errors: [{ code: 'Discontinued', message: 'SKU-1 is discontinued' }],
        shippingAddress: { streetName: 'Main Street' },
      }),
    );

    // Act
    await expect(servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder())).rejects.toBeInstanceOf(
      ErrorInvalidInput,
    );

    // Assert
    expect(setup.logger.warn).toHaveBeenCalledWith(
      {
        durationMs: expect.any(Number),
        status: 422,
        refusal: { code: 'Discontinued', message: 'SKU-1 is discontinued' },
      },
      'The order hook refused the purchase order',
    );
    expect(JSON.stringify(vi.mocked(setup.logger.warn).mock.calls)).not.toContain('Main Street');
  });

  test('it should log a warning with how long the hook took when the merchant fails', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockRejectedValue(new ErrorBadGateway('The merchant failed'));

    // Act
    await expect(servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder())).rejects.toBeInstanceOf(
      ErrorBadGateway,
    );

    // Assert
    expect(setup.logger.warn).toHaveBeenCalledWith(
      { durationMs: expect.any(Number), error: expect.any(ErrorBadGateway) },
      'The order hook failed',
    );
  });

  test('it should fail as a bad gateway and delete the new cart when the order hook fails', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockRejectedValue(new ErrorBadGateway('The merchant failed'));

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
  });

  test.each([
    ['an empty object', {}],
    ['a text', 'SO-1'],
    ['an id that is not a text', { id: 4512 }],
  ])(
    'it should fail as a general error that says the order could not be created, log a warning without the answer and delete the new cart when the order hook answers %s',
    async (_case, answer) => {
      // Arrange
      const setup = purchaseOrderSetup();
      vi.mocked(setup.merchantClient.post).mockResolvedValue(answer);

      // Act
      const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

      // Assert
      await expect(act).rejects.toMatchObject({
        constructor: ErrorGeneral,
        message: 'The order could not be created',
      });
      expect(setup.logger.warn).toHaveBeenCalledWith(
        { poNumber: 'PO-123', cartId: NEW_CART_ID, durationMs: expect.any(Number) },
        'The order hook answered something that is not a commercetools order',
      );
      expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
    },
  );

  test('it should delete the new cart when commercetools refuses to create the order', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.orderApi.createFromCart).mockRejectedValue(
      new CommercetoolsApiError({
        statusCode: 400,
        body: { message: 'Out of stock', errors: [{ code: 'OutOfStock' }] },
      }),
    );

    // Act
    const act = servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: CommercetoolsApiError,
      code: 'OutOfStock',
    });
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
  });

  test('it should delete the new cart when the external prices cannot be set', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.cartApi.update).mockRejectedValue(
      new CommercetoolsApiError({
        statusCode: 400,
        body: {
          message: 'No line item',
          errors: [{ code: 'InvalidOperation' }],
        },
      }),
    );
    const order = anOrderPricedAt(9250);

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    await expect(act).rejects.toBeInstanceOf(CommercetoolsApiError);
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
  });

  test('it should keep the original failure and log a warning when the new cart cannot be deleted', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.orderApi.createFromCart).mockRejectedValue(
      new CommercetoolsApiError({
        statusCode: 400,
        body: { message: 'Out of stock', errors: [{ code: 'OutOfStock' }] },
      }),
    );
    vi.mocked(setup.cartApi.delete).mockRejectedValue(
      new CommercetoolsApiError({
        statusCode: 500,
        body: { message: 'The commercetools Cart API failed' },
      }),
    );

    // Act
    const act = servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({ code: 'OutOfStock' });
    expect(setup.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ cartId: NEW_CART_ID }),
      expect.stringContaining('could not be deleted'),
    );
  });

  test('it should keep the original failure without a warning when the new cart no longer exists', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.orderApi.createFromCart).mockRejectedValue(
      new CommercetoolsApiError({
        statusCode: 400,
        body: { message: 'Out of stock', errors: [{ code: 'OutOfStock' }] },
      }),
    );
    const getCart = vi.mocked(setup.cartApi.get).getMockImplementation();
    vi.mocked(setup.cartApi.get).mockImplementation(async (id) => {
      if (id === NEW_CART_ID) {
        throw new ErrorNotFound('cart', id);
      }

      return getCart ? getCart(id) : aCart({ id });
    });

    // Act
    const act = servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({ code: 'OutOfStock' });
    expect(setup.cartApi.delete).not.toHaveBeenCalled();
    expect(setup.logger.warn).not.toHaveBeenCalled();
  });

  test('it should refuse a purchase order that does not come from a transferred cart', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = aCorePurchaseOrder({
      cartId: undefined,
      lineItems: [aPurchaseOrderLine({ lineItemId: undefined })],
    });

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidOperation);
    expect(setup.cartApi.create).not.toHaveBeenCalled();
  });

  test('it should refuse a purchase order whose original cart no longer exists', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.cartApi.get).mockRejectedValue(new ErrorNotFound('cart', ORIGINAL_CART_ID));

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidOperation);
    expect(setup.cartApi.create).not.toHaveBeenCalled();
  });

  test('it should refuse a purchase order whose original cart is older than the configured days and whose price changed', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.setSystemTime(new Date('2026-12-27T10:00:01.000Z'));

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(12000));

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringMatching(/60 days.*SKU-1/),
    });
    expect(setup.orderApi.createFromCart).not.toHaveBeenCalled();
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
  });

  test('it should accept a purchase order whose original cart is older than the configured days when no price changed', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.setSystemTime(new Date('2026-12-27T10:00:01.000Z'));

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should accept a changed price while the original cart is not older than the configured days', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.setSystemTime(new Date('2026-12-27T10:00:00.000Z'));

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(12000));

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should give the new cart the custom fields of the purchase order, on the default custom type', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = { ...anOrderPricedAt(12000), customFields: { tradeCentricOrderId: '1001' } };

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    expect(setup.cartApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        custom: {
          type: { typeId: 'type', key: 'punchout-gateway-order-details' },
          fields: { tradeCentricOrderId: '1001' },
        },
      }),
    );
  });

  test('it should put the custom fields on the type ORDER_CUSTOM_TYPE_KEY names', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = { ...anOrderPricedAt(12000), customFields: { tradeCentricOrderId: '1001' } };
    const config = testConfig({ ORDER_CUSTOM_TYPE_KEY: 'merchant-order' });

    // Act
    await servicePurchaseOrder(setup, config).createPurchaseOrder(order);

    // Assert
    expect(setup.cartApi.create).toHaveBeenCalledWith(
      expect.objectContaining({ custom: expect.objectContaining({ type: { typeId: 'type', key: 'merchant-order' } }) }),
    );
  });

  test('it should give the new cart no custom fields when the purchase order has none', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(12000));

    // Assert
    expect(setup.cartApi.create).toHaveBeenCalledWith(expect.objectContaining({ custom: undefined }));
  });

  test('it should take the cart age from PURCHASE_ORDER_MAX_CART_AGE_DAYS', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

    // Act
    const act = servicePurchaseOrder(setup, testConfig({ PURCHASE_ORDER_MAX_CART_AGE_DAYS: '3' })).createPurchaseOrder(
      anOrderPricedAt(12000),
    );

    // Assert
    await expect(act).rejects.toMatchObject({
      message: expect.stringContaining('3 days'),
    });
  });

  test('it should take the cart age from the purchaseOrderMaxAgeDays custom field of the original cart over the default', async () => {
    // Arrange
    const setup = purchaseOrderSetup({
      originalCustomFields: { purchaseOrderMaxAgeDays: 3 },
    });
    vi.setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(12000));

    // Assert
    await expect(act).rejects.toMatchObject({
      message: expect.stringContaining('3 days'),
    });
  });

  test.each([
    ['zero', 0],
    ['a negative number', -3],
    ['a fraction', 1.5],
    ['a text', '14'],
    ['an object', { days: 14 }],
  ])('it should use the default days when the custom field of the original cart is %s', async (_case, days) => {
    // Arrange
    const setup = purchaseOrderSetup({
      originalCustomFields: { purchaseOrderMaxAgeDays: days },
    });
    vi.setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(anOrderPricedAt(12000));

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  describe.each([
    ['carries no cart line id', undefined],
    ['carries an id the original cart does not have', 'li-404'],
  ])('a purchase order with a line that %s', (_case, lineItemId) => {
    const orderWithAddedLine = () =>
      aCorePurchaseOrder({
        lineItems: [
          aPurchaseOrderLine(),
          aPurchaseOrderLine({ externalLineNumber: '2', lineItemId, sku: 'SKU-9', unitPrice: usd(2500) }),
        ],
      });

    test('it should be refused by default, naming the line, when the order hook is off', async () => {
      // Arrange
      const setup = purchaseOrderSetup();

      // Act
      const act = servicePurchaseOrder(setup, hookOffConfig()).createPurchaseOrder(orderWithAddedLine());

      // Assert
      await expect(act).rejects.toMatchObject({
        constructor: ErrorInvalidOperation,
        message: expect.stringContaining('lineItemAdded'),
      });
      expect(setup.orderApi.createFromCart).not.toHaveBeenCalled();
      expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
    });

    test('it should create the order with the line by its SKU when the order hook is off and the issue is accepted', async () => {
      // Arrange
      const setup = purchaseOrderSetup();
      const config = hookOffConfig({ PURCHASE_ORDER_ACCEPTED_ISSUES: 'lineItemAdded' });

      // Act
      const answer = await servicePurchaseOrder(setup, config).createPurchaseOrder(orderWithAddedLine());

      // Assert
      expect(answer).toEqual({ orderId: 'order-1' });
      expect(setup.cartApi.create).toHaveBeenCalledWith(
        expect.objectContaining({
          lineItems: [
            { key: 'li-1', sku: 'SKU-1', quantity: 1 },
            { sku: 'SKU-9', quantity: 1 },
          ],
        }),
      );
    });

    test('it should go to the order hook with the issue, which decides', async () => {
      // Arrange
      const setup = purchaseOrderSetup();

      // Act
      const answer = await servicePurchaseOrder(setup).createPurchaseOrder(orderWithAddedLine());

      // Assert
      expect(setup.merchantClient.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          issues: [{ code: PurchaseOrderIssueCode.LineItemAdded, externalLineNumbers: ['2'] }],
        }),
      );
      expect(answer).toEqual({ orderId: 'order-1' });
    });
  });
});
