import { ErrorBadGateway } from '@core/libs/errors/app.error.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import type { OrderConfirmationRequest } from '@tradecentric/clients/types/order-confirmation.type.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const RETURN_PATH = '/gateway/link/api/id/ABCD1234efg567';
const RETURN_URL = `https://connect.tradecentric.com${RETURN_PATH}`;
const CONFIRM_URL = 'https://connect.tradecentric.com/gateway/order/confirm';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const client = () => new TradeCentricClient({ apiUrl: 'https://connect.tradecentric.com/', timeoutMs: 1_000 });

const returnCart = {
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
};

const confirmation: OrderConfirmationRequest = {
  apikey: 'confirmation-key',
  params: {
    order_request_id: 12345678,
    confirmation: {
      header: {
        ext_notice_id: 'order-1',
        notice_date: '2026-10-29',
        po_payload_id: '93369535150910.10.57.136',
        po_order_id: 'PO-123',
        po_order_date: '2026-10-28',
        confirmation_status: 'accept',
      },
      items: [],
    },
  },
};

describe('TradeCentricClient.sendReturnCart', () => {
  test('it should post the cart as JSON to the return path on the API URL and answer what TradeCentric replies', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      http.post(RETURN_URL, async ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json({ redirect_url: `${RETURN_URL}?redirect=1` });
      }),
    );

    // Act
    const answer = await client().sendReturnCart(RETURN_PATH, returnCart);

    // Assert
    expect(answer).toEqual({ redirect_url: `${RETURN_URL}?redirect=1` });
    expect(requests[0]?.headers.get('content-type')).toBe('application/json');
    expect(await requests[0]?.json()).toEqual(returnCart);
  });

  test('it should fail as a bad gateway when TradeCentric fails', async () => {
    // Arrange
    server.use(http.post(RETURN_URL, () => HttpResponse.json({ message: 'boom' }, { status: 500 })));

    // Act
    const act = client().sendReturnCart(RETURN_PATH, returnCart);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });

  test('it should fail as a bad gateway when TradeCentric cannot be reached', async () => {
    // Arrange
    server.use(http.post(RETURN_URL, () => HttpResponse.error()));

    // Act
    const act = client().sendReturnCart(RETURN_PATH, returnCart);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });
});

describe('TradeCentricClient.sendOrderConfirmation', () => {
  test('it should post the confirmation to the confirm endpoint and answer what TradeCentric replies', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      http.post(CONFIRM_URL, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json({ result: 987, errors: {} });
      }),
    );

    // Act
    const answer = await client().sendOrderConfirmation(confirmation);

    // Assert
    expect(answer).toEqual({ result: 987, errors: {} });
    expect(bodies[0]).toEqual(confirmation);
  });

  test('it should fail as a bad gateway when TradeCentric refuses the confirmation', async () => {
    // Arrange
    server.use(http.post(CONFIRM_URL, () => HttpResponse.json({ error: 'Invalid apikey' }, { status: 401 })));

    // Act
    const act = client().sendOrderConfirmation(confirmation);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });
});
