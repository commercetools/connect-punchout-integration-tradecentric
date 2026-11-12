import { ErrorBadGateway, ErrorGeneral } from '@core/libs/errors/app.error.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import type { ReturnCartRequest } from '@tradecentric/clients/types/return-cart.type.js';
import { TradeCentricRefusalError } from '@tradecentric/errors/tradecentric-refusal.error.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const EXTERNAL_SESSION_ID = 'ABCD1234efg567';
const RETURN_URL = `https://connect.tradecentric.com/gateway/link/api/id/${EXTERNAL_SESSION_ID}`;
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const client = () => new TradeCentricClient({ apiUrl: 'https://connect.tradecentric.com/', timeoutMs: 1_000 });

const returnCart: ReturnCartRequest = {
  body: {
    total: 21,
    currency: 'USD',
    data: { edit_mode: 0 },
    items: [
      {
        quantity: 2,
        supplierid: 'SKU-1',
        supplierauxid: 'li-1',
        description: 'Crane hook',
        unitprice: 10.5,
        currency: 'USD',
        uom: 'EA',
        classification: '24101600',
        classdomain: null,
      },
    ],
  },
};

describe('TradeCentricClient.sendReturnCart', () => {
  test('it should post the cart as JSON to the return path of the external session id on the API URL and answer what TradeCentric replies', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      http.post(RETURN_URL, async ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json({ redirect_url: `${RETURN_URL}?redirect=1` });
      }),
    );

    // Act
    const answer = await client().sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    expect(answer).toEqual({ redirect_url: `${RETURN_URL}?redirect=1` });
    expect(requests[0]?.headers.get('content-type')).toBe('application/json');
    expect(await requests[0]?.json()).toEqual(returnCart);
  });

  test('it should keep the fields without a value in the body as null', async () => {
    // Arrange
    const bodies: unknown[] = [];
    server.use(
      http.post(RETURN_URL, async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json({ redirect_url: RETURN_URL });
      }),
    );

    // Act
    await client().sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    expect(bodies[0]).toHaveProperty(['body', 'items', 0, 'classdomain'], null);
  });

  test('it should fail as a general error when TradeCentric fails', async () => {
    // Arrange
    server.use(http.post(RETURN_URL, () => HttpResponse.json({ message: 'boom' }, { status: 500 })));

    // Act
    const act = client().sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorGeneral);
  });

  test('it should send the return cart again when TradeCentric answers 503', async () => {
    // Arrange
    let calls = 0;
    server.use(
      http.post(RETURN_URL, () => {
        calls++;

        return calls < 3
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ redirect_url: 'https://connect.tradecentric.com/return' });
      }),
    );
    const tradeCentric = new TradeCentricClient({
      apiUrl: 'https://connect.tradecentric.com/',
      timeoutMs: 1_000,
      retry: { sleep: async () => undefined },
    });

    // Act
    const answer = await tradeCentric.sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    expect(answer).toEqual({ redirect_url: 'https://connect.tradecentric.com/return' });
    expect(calls).toBe(3);
  });

  test('it should fail as a general error when TradeCentric keeps answering 503', async () => {
    // Arrange
    server.use(http.post(RETURN_URL, () => new HttpResponse(null, { status: 503 })));
    const tradeCentric = new TradeCentricClient({
      apiUrl: 'https://connect.tradecentric.com/',
      timeoutMs: 1_000,
      retry: { maxRetries: 2, sleep: async () => undefined },
    });

    // Act
    const act = tradeCentric.sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorGeneral);
  });

  test('it should fail as a refusal with the status and the body when TradeCentric answers a 4xx', async () => {
    // Arrange
    server.use(http.post(RETURN_URL, () => HttpResponse.json({ message: 'Request is not valid' }, { status: 400 })));

    // Act
    const act = client().sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    await expect(act).rejects.toMatchObject({
      status: 400,
      body: { message: 'Request is not valid' },
    });
    await expect(act).rejects.toBeInstanceOf(TradeCentricRefusalError);
  });

  test('it should keep a 4xx body that is not JSON as text', async () => {
    // Arrange
    server.use(http.post(RETURN_URL, () => new HttpResponse('nope', { status: 422 })));

    // Act
    const act = client().sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    await expect(act).rejects.toMatchObject({ status: 422, body: 'nope' });
  });

  test('it should fail as a bad gateway when TradeCentric cannot be reached', async () => {
    // Arrange
    server.use(http.post(RETURN_URL, () => HttpResponse.error()));

    // Act
    const act = client().sendReturnCart(EXTERNAL_SESSION_ID, returnCart);

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });
});
