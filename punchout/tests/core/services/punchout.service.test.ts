import type { Cart } from '@commercetools/platform-sdk';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import { loadCoreConfig } from '@core/config/config.js';
import {
  ErrorBadGateway,
  ErrorInvalidInput,
  ErrorInvalidOperation,
  ErrorNotFound,
  ErrorPunchoutRefused,
} from '@core/libs/errors/app.error.js';
import type { PunchoutSessionDraft } from '@core/services/types/punchout.type.js';
import { aCart, aCustomLineItem, aLineItem, anOrder, usd } from '@tests/helpers/cart.fixtures.js';
import { aSession } from '@tests/helpers/commercetools.mock.js';
import { testConfig, testEnvironment } from '@tests/helpers/config.helper.js';
import { aCorePurchaseOrder, aPurchaseOrderLine, ORIGINAL_CART_ID } from '@tests/helpers/purchase-order.fixtures.js';
import {
  aPunchoutService,
  fakeCartApi,
  fakeCustomerApi,
  fakeLogger,
  fakeMerchantClient,
  fakeOrderApi,
  fakeProductApi,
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

  test('it should describe the lines with what the cart holds in its fixed places', async () => {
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

describe('PunchoutService.createPurchaseOrder', () => {
  const NEW_CART_ID = 'b2c3d4e5-f6a7-4811-9900-bbccddeeff00';

  /**
   * The commercetools APIs and the merchant client of a purchase order that goes through: the original cart exists,
   * the new cart is created as `NEW_CART_ID` and the order is created from it.
   */
  const purchaseOrderSetup = (
    options: { newListPriceCents?: number; originalCustomFields?: Record<string, unknown> } = {},
  ) => {
    const originalCart = aCart({
      businessUnit: { typeId: 'business-unit', key: 'buyer-corp' },
      store: { typeId: 'store', key: 'b2b-us' },
      country: 'US',
      custom: options.originalCustomFields
        ? { type: { typeId: 'type', id: 'cart-type' }, fields: options.originalCustomFields }
        : undefined,
    });
    const newCart = aCart({
      id: NEW_CART_ID,
      version: 1,
      lineItems: [
        aLineItem({
          id: 'new-li-1',
          key: 'line-1',
          price: { id: 'price-1', value: usd(options.newListPriceCents ?? 10000) },
        }),
      ],
      purchaseOrderNumber: 'PO-123',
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
    vi.mocked(cartApi.update).mockImplementation(async (cart) => ({ ...newCart, version: cart.version + 1 }));

    const orderApi = fakeOrderApi();
    vi.mocked(orderApi.createFromCart).mockResolvedValue(anOrder({ id: 'order-1' }));

    const productApi = fakeProductApi();
    const merchantClient = fakeMerchantClient();
    vi.mocked(merchantClient.post).mockResolvedValue({});
    const logger = fakeLogger();

    return { originalCart, newCart, cartApi, orderApi, productApi, merchantClient, logger };
  };

  /**
   * A PunchOut service on the setup's fakes, with the test configuration unless given.
   */
  const servicePurchaseOrder = (setup: ReturnType<typeof purchaseOrderSetup>, config = testConfig()) =>
    aPunchoutService({
      config,
      cartApi: setup.cartApi,
      orderApi: setup.orderApi,
      productApi: setup.productApi,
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
      anOrder({ id: 'order-0', orderNumber: 'SO-0', purchaseOrderNumber: 'PO-123' }),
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
        lineItems: [{ key: 'line-1', sku: 'SKU-1', quantity: 1 }],
      }),
    );
  });

  test('it should create the order from the cart as it is after the order hook, and answer its id', async () => {
    // Arrange
    const setup = purchaseOrderSetup();

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(setup.orderApi.createFromCart).toHaveBeenCalledWith(
      expect.objectContaining({ id: NEW_CART_ID, version: 3 }),
      undefined,
    );
    expect(answer).toEqual({ orderId: 'order-1' });
    expect(setup.cartApi.delete).not.toHaveBeenCalled();
  });

  test('it should set the purchase order price on the lines commercetools priced differently', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = aCorePurchaseOrder({ lines: [aPurchaseOrderLine({ unitPrice: 92.5 })] });

    // Act
    await servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    expect(setup.cartApi.update).toHaveBeenCalledWith({ id: NEW_CART_ID, version: 1 }, [
      { action: 'setLineItemPrice', lineItemId: 'new-li-1', externalPrice: usd(9250) },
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

  test('it should call the order hook with the new cart and the purchase order, and use its order number', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockResolvedValue({ orderNumber: 'SO-2026-004512' });
    vi.mocked(setup.orderApi.createFromCart).mockResolvedValue(anOrder({ orderNumber: 'SO-2026-004512' }));
    const order = aCorePurchaseOrder();

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    expect(setup.merchantClient.post).toHaveBeenCalledWith('https://shop.test/api/punchout/purchase-orders', {
      cartId: NEW_CART_ID,
      purchaseOrder: order,
    });
    expect(setup.orderApi.createFromCart).toHaveBeenCalledWith(
      expect.objectContaining({ id: NEW_CART_ID }),
      'SO-2026-004512',
    );
    expect(answer).toEqual({ orderId: 'SO-2026-004512' });
  });

  test('it should create the order without calling the merchant when the order hook is off', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const { MERCHANT_ORDER_URL: _orderUrl, ...environment } = testEnvironment();

    // Act
    const answer = await servicePurchaseOrder(setup, loadCoreConfig(environment)).createPurchaseOrder(
      aCorePurchaseOrder(),
    );

    // Assert
    expect(setup.merchantClient.post).not.toHaveBeenCalled();
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should refuse with the merchant message and delete the new cart when the order hook refuses', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockRejectedValue(new ErrorInvalidInput('SKU-1 is discontinued'));

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: ErrorInvalidInput, message: 'SKU-1 is discontinued' });
    expect(setup.orderApi.createFromCart).not.toHaveBeenCalled();
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID, version: 3 }));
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

  test('it should fail as a bad gateway when the order hook answers an order number that is not a text', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.merchantClient.post).mockResolvedValue({ orderNumber: 4512 });

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
    expect(setup.orderApi.createFromCart).not.toHaveBeenCalled();
  });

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
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: CommercetoolsApiError, code: 'OutOfStock' });
    expect(setup.cartApi.delete).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_CART_ID }));
  });

  test('it should delete the new cart when the external prices cannot be set', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.cartApi.update).mockRejectedValue(
      new CommercetoolsApiError({
        statusCode: 400,
        body: { message: 'No line item', errors: [{ code: 'InvalidOperation' }] },
      }),
    );
    const order = aCorePurchaseOrder({ lines: [aPurchaseOrderLine({ unitPrice: 92.5 })] });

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
      new CommercetoolsApiError({ statusCode: 500, body: { message: 'The commercetools Cart API failed' } }),
    );

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({ message: 'Out of stock' });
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
    const readCart = vi.mocked(setup.cartApi.get).getMockImplementation();
    let newCartReads = 0;
    vi.mocked(setup.cartApi.get).mockImplementation(async (id) => {
      if (id === NEW_CART_ID) {
        newCartReads += 1;
      }

      if (newCartReads > 1) {
        throw new ErrorNotFound('cart', id);
      }

      return readCart ? readCart(id) : aCart({ id });
    });

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({ message: 'Out of stock' });
    expect(setup.cartApi.delete).not.toHaveBeenCalled();
    expect(setup.logger.warn).not.toHaveBeenCalled();
  });

  test('it should refuse a purchase order whose lines carry no line id of a transferred cart', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = aCorePurchaseOrder({
      lines: [aPurchaseOrderLine({ lineId: undefined }), aPurchaseOrderLine({ lineId: 'merchant-line-7' })],
    });

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidOperation);
    expect(setup.cartApi.create).not.toHaveBeenCalled();
  });

  test('it should accept lines without a line id when another line carries one', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = aCorePurchaseOrder({
      lines: [aPurchaseOrderLine(), aPurchaseOrderLine({ lineNumber: '2', sku: 'SKU-2', lineId: undefined })],
    });

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should refuse a purchase order whose lines come from different carts', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = aCorePurchaseOrder({
      lines: [aPurchaseOrderLine(), aPurchaseOrderLine({ lineId: '0f8fad5bd9cb469fa16570867728950e-1' })],
    });

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringContaining('different carts'),
    });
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
    const setup = purchaseOrderSetup({ newListPriceCents: 12000 });
    vi.setSystemTime(new Date('2026-12-27T10:00:01.000Z'));

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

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
    const setup = purchaseOrderSetup({ newListPriceCents: 12000 });
    vi.setSystemTime(new Date('2026-12-27T10:00:00.000Z'));

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should take the cart age from PURCHASE_ORDER_MAX_CART_AGE_DAYS', async () => {
    // Arrange
    const setup = purchaseOrderSetup({ newListPriceCents: 12000 });
    vi.setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

    // Act
    const act = servicePurchaseOrder(setup, testConfig({ PURCHASE_ORDER_MAX_CART_AGE_DAYS: '3' })).createPurchaseOrder(
      aCorePurchaseOrder(),
    );

    // Assert
    await expect(act).rejects.toMatchObject({ message: expect.stringContaining('3 days') });
  });

  test('it should take the cart age from the purchaseOrderMaxAgeDays custom field of the original cart over the default', async () => {
    // Arrange
    const setup = purchaseOrderSetup({
      newListPriceCents: 12000,
      originalCustomFields: { purchaseOrderMaxAgeDays: 3 },
    });
    vi.setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    await expect(act).rejects.toMatchObject({ message: expect.stringContaining('3 days') });
  });

  test('it should use the default days when the custom field of the original cart is not valid', async () => {
    // Arrange
    const setup = purchaseOrderSetup({
      newListPriceCents: 12000,
      originalCustomFields: { purchaseOrderMaxAgeDays: 0 },
    });
    vi.setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

    // Act
    const answer = await servicePurchaseOrder(setup).createPurchaseOrder(aCorePurchaseOrder());

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
  });

  test('it should refuse a purchase order naming a SKU that is not a published product', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    vi.mocked(setup.productApi.findPublishedSkus).mockResolvedValue(['SKU-1']);
    const order = aCorePurchaseOrder({
      lines: [aPurchaseOrderLine(), aPurchaseOrderLine({ lineNumber: '2', sku: 'SKU-404' })],
    });

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringContaining('SKU-404'),
    });
    expect(setup.productApi.findPublishedSkus).toHaveBeenCalledWith(['SKU-1', 'SKU-404']);
    expect(setup.cartApi.create).not.toHaveBeenCalled();
  });

  test('it should refuse a purchase order with a line without a SKU', async () => {
    // Arrange
    const setup = purchaseOrderSetup();
    const order = aCorePurchaseOrder({
      lines: [aPurchaseOrderLine(), aPurchaseOrderLine({ lineNumber: '2', sku: undefined })],
    });

    // Act
    const act = servicePurchaseOrder(setup).createPurchaseOrder(order);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorInvalidOperation,
      message: expect.stringContaining('2'),
    });
    expect(setup.cartApi.create).not.toHaveBeenCalled();
  });
});
