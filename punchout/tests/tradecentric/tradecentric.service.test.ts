import { ErrorGeneral, ErrorInvalidInput, ErrorInvalidOperation, ErrorNotFound } from '@core/libs/errors/app.error.js';
import type { PunchoutCart } from '@core/services/types/punchout.type.js';
import { aPunchoutService } from '@tests/helpers/server.helper.js';
import { aPurchaseOrder, aSandboxSetupRequest } from '@tests/helpers/tradecentric.fixtures.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { TradeCentricPunchoutSessionDraft } from '@tradecentric/dtos/setup-request.dto.js';
import { ErrorCreatePunchoutSession } from '@tradecentric/errors/create-punchout-session.error.js';
import { TradeCentricRefusalError } from '@tradecentric/errors/tradecentric-refusal.error.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';
import { Value } from 'typebox/value';

const session = {
  id: 'ses-1',
  operation: 'create' as const,
  customer: { id: 'cus-1', organization: { name: 'Acme' } },
  externalSessionId: 'ABCD1234efg567',
  expiresAt: '2026-10-28T11:00:00.000Z',
};

const cart: PunchoutCart = {
  cartId: 'cart-1',
  currency: 'USD',
  total: 21,
  lines: [
    {
      id: 'li-1',
      sku: 'SKU-1',
      quantity: 2,
      unitPrice: 10.5,
      description: 'Crane hook',
      language: 'en-US',
      unitOfMeasure: 'EA',
      classification: '24101600',
    },
  ],
};

const service = () => {
  const client = new TradeCentricClient({ apiUrl: 'https://connect.tradecentric.com', timeoutMs: 1_000 });
  vi.spyOn(client, 'sendReturnCart').mockResolvedValue({
    redirect_url: 'https://connect.tradecentric.com/gateway/link/return/id/ABCD1234efg567?redirect=1',
  });

  const punchoutService = aPunchoutService();
  vi.spyOn(punchoutService, 'createPunchoutSession').mockResolvedValue({
    startUrl: 'https://shop.test/punchout/start?session=ses-1',
  });
  vi.spyOn(punchoutService, 'createPurchaseOrder').mockResolvedValue({ orderId: 'order-1' });

  const tradeCentricService = new TradeCentricService({
    tradeCentricClient: client,
    merchantErrorUrl: 'https://shop.test/punchout/error',
    punchoutService: () => punchoutService,
  });

  return { client, punchoutService, service: tradeCentricService };
};

describe('TradeCentricService.createPunchoutSession', () => {
  test('it should open the session from the converted request and answer the start url', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const response = await tradeCentric.createPunchoutSession(request);

    // Assert
    expect(response).toEqual({ start_url: 'https://shop.test/punchout/start?session=ses-1' });
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ externalSessionId: 'fV6ae1e2e82fa51', operation: 'create' }),
    );
  });

  test('it should refuse a buyer no customer matches, with the merchant error page', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    vi.mocked(punchoutService.createPunchoutSession).mockRejectedValue(new ErrorNotFound('customer', 'contact.name'));
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const act = tradeCentric.createPunchoutSession(request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorCreatePunchoutSession,
      errorUrl: 'https://shop.test/punchout/error?error=unknown_buyer',
    });
  });

  test('it should refuse a buyer the merchant refuses, with its message and the merchant error page', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    vi.mocked(punchoutService.createPunchoutSession).mockRejectedValue(
      new ErrorInvalidOperation('The customer has no email'),
    );
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const act = tradeCentric.createPunchoutSession(request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorCreatePunchoutSession,
      message: 'The customer has no email',
      errorUrl: 'https://shop.test/punchout/error?error=buyer_refused',
    });
  });

  test('it should refuse a buyer without an id and an email, with the merchant error page', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    vi.mocked(punchoutService.createPunchoutSession).mockRejectedValue(new ErrorInvalidInput('The buyer has no id'));
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const act = tradeCentric.createPunchoutSession(request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorCreatePunchoutSession,
      errorUrl: 'https://shop.test/punchout/error?error=missing_buyer_identity',
    });
  });

  test('it should answer any other error core throws as a failed session, with a fixed message', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    const error = new SyntaxError('Unexpected token < in JSON at position 0');
    vi.mocked(punchoutService.createPunchoutSession).mockRejectedValue(error);
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, aSandboxSetupRequest());

    // Act
    const act = tradeCentric.createPunchoutSession(request);

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorCreatePunchoutSession,
      message: 'The punchout session could not be created',
      errorUrl: 'https://shop.test/punchout/error?error=unknown_error',
      cause: error,
    });
  });

  test('it should refuse a return url that is not a URL', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    const request = Value.Parse(TradeCentricPunchoutSessionDraft, {
      ...aSandboxSetupRequest(),
      return_url: 'not a url',
    });

    // Act
    const act = tradeCentric.createPunchoutSession(request);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidInput);
    expect(punchoutService.createPunchoutSession).not.toHaveBeenCalled();
  });
});

describe('TradeCentricService.createPurchaseOrder', () => {
  test("it should hand the converted order to core and answer the merchant's order id", async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();

    // Act
    const response = await tradeCentric.createPurchaseOrder(aPurchaseOrder());

    // Assert
    expect(response).toEqual({ order_id: 'order-1' });
    expect(punchoutService.createPurchaseOrder).toHaveBeenCalledWith(expect.objectContaining({ poNumber: 'PO-123' }));
  });
});

describe('TradeCentricService.sendCart', () => {
  test("it should post the converted cart to the return path of the session's external id", async () => {
    // Arrange
    const { client, service: tradecentric } = service();

    // Act
    await tradecentric.sendCart(session, cart);

    // Assert
    expect(client.sendReturnCart).toHaveBeenCalledWith('ABCD1234efg567', {
      body: {
        total: 21,
        currency: 'USD',
        data: { edit_mode: 0 },
        items: [
          {
            quantity: 2,
            supplierid: 'SKU-1',
            supplierauxid: 'cart-1.li-1',
            description: 'Crane hook',
            unitprice: 10.5,
            currency: 'USD',
            uom: 'EA',
            classification: '24101600',
            classdomain: null,
            language: 'en-US',
          },
        ],
      },
    });
  });

  test('it should answer the redirect url TradeCentric replies with', async () => {
    // Arrange
    const { service: tradecentric } = service();

    // Act
    const answer = await tradecentric.sendCart(session, cart);

    // Assert
    expect(answer).toEqual({
      redirectUrl: 'https://connect.tradecentric.com/gateway/link/return/id/ABCD1234efg567?redirect=1',
    });
  });

  test('it should let the refusal of TradeCentric through as it is', async () => {
    // Arrange
    const { client, service: tradecentric } = service();
    const refusal = new TradeCentricRefusalError(400, { message: 'Request is not valid' });
    vi.spyOn(client, 'sendReturnCart').mockRejectedValue(refusal);

    // Act
    const act = tradecentric.sendCart(session, cart);

    // Assert
    await expect(act).rejects.toBe(refusal);
  });

  test('it should let the failure of TradeCentric through as a general error', async () => {
    // Arrange
    const { client, service: tradecentric } = service();
    vi.spyOn(client, 'sendReturnCart').mockRejectedValue(new ErrorGeneral('There was a problem with TradeCentric'));

    // Act
    const act = tradecentric.sendCart(session, cart);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorGeneral);
  });
});
