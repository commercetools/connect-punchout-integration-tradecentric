import { ErrorInvalidInput, ErrorNotImplemented } from '@core/libs/errors/app.error.js';
import { aPunchoutService } from '@tests/helpers/server.helper.js';
import { aPurchaseOrder, aSandboxSetupRequest } from '@tests/helpers/tradecentric.fixtures.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { SetupRequestDto } from '@tradecentric/dtos/setup-request.dto.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';
import { Value } from 'typebox/value';

const session = {
  id: 'ses-1',
  operation: 'create' as const,
  customerId: 'cus-1',
  buyer: { organization: { name: 'Acme' } },
  returnUrl: 'https://connect.tradecentric.com/gateway/link/api/id/ABCD1234efg567',
  externalSessionId: 'ABCD1234efg567',
  expiresAt: '2026-10-28T11:00:00.000Z',
};

const cart = {
  currency: 'USD',
  lines: [{ lineId: 'li-1', sku: 'SKU-1', quantity: 2, unitPrice: 10.5, description: 'Crane hook' }],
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
    outboundApiKey: 'confirmation-key',
    punchoutService: () => punchoutService,
  });

  return { client, punchoutService, service: tradeCentricService };
};

describe('TradeCentricService.createPunchoutSession', () => {
  test('it should open the session from the converted request and answer the start url', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    const request = Value.Parse(SetupRequestDto, aSandboxSetupRequest());

    // Act
    const response = await tradeCentric.createPunchoutSession(request);

    // Assert
    expect(response).toEqual({ start_url: 'https://shop.test/punchout/start?session=ses-1' });
    expect(punchoutService.createPunchoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ externalSessionId: 'fV6ae1e2e82fa51', operation: 'create' }),
    );
  });

  test('it should refuse a return url that is not a URL', async () => {
    // Arrange
    const { punchoutService, service: tradeCentric } = service();
    const request = Value.Parse(SetupRequestDto, { ...aSandboxSetupRequest(), return_url: 'not a url' });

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

describe('TradeCentricService.sendCartTransfer', () => {
  test("it should post the converted cart to the path of the session's return url", async () => {
    // Arrange
    const { client, service: tradecentric } = service();

    // Act
    await tradecentric.sendCartTransfer(session, cart);

    // Assert
    expect(client.sendReturnCart).toHaveBeenCalledWith('/gateway/link/api/id/ABCD1234efg567', {
      body: {
        total: 21,
        currency: 'USD',
        items: [
          {
            quantity: 2,
            supplierid: 'SKU-1',
            supplierauxid: 'li-1',
            description: 'Crane hook',
            unitprice: 10.5,
            currency: 'USD',
          },
        ],
      },
    });
  });

  test('it should answer the redirect url TradeCentric replies with', async () => {
    // Arrange
    const { service: tradecentric } = service();

    // Act
    const answer = await tradecentric.sendCartTransfer(session, cart);

    // Assert
    expect(answer).toEqual({
      redirectUrl: 'https://connect.tradecentric.com/gateway/link/return/id/ABCD1234efg567?redirect=1',
    });
  });
});

describe('TradeCentricService.sendPurchaseOrderAck', () => {
  test('it should not send acknowledgments yet', async () => {
    // Arrange
    const { service: tradecentric } = service();

    // Act
    const act = tradecentric.sendPurchaseOrderAck({
      externalId: '12345678',
      poNumber: 'PO-123',
      orderId: 'order-1',
      status: 'accepted',
      lines: [],
    });

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorNotImplemented);
  });
});
