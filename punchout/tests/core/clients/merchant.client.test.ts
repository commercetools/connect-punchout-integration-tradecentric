import { MerchantRefusalError } from '@core/clients/errors/merchant-refusal.error.js';
import { MerchantClient } from '@core/clients/merchant.client.js';
import { ErrorBadGateway } from '@core/libs/errors/app.error.js';
import { SIGNATURE_HEADER, verifySignature } from '@core/libs/security/authentication/hmac.js';
import { delay, HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const HOOK_URL = 'https://shop.test/api/punchout/purchase-orders';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const client = () =>
  new MerchantClient({ hmacKey: 'hmac-key', timeoutMs: 1_000, correlationId: () => 'corr-1', now: () => 1_700_000 });

describe('MerchantClient.post', () => {
  test('it should send the call again with the same signature and correlation id when the merchant answers 503', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      http.post(HOOK_URL, ({ request }) => {
        requests.push(request.clone());

        return requests.length < 2
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ orderId: 'order-1' });
      }),
    );
    const merchantClient = new MerchantClient({
      hmacKey: 'hmac-key',
      timeoutMs: 1_000,
      correlationId: () => 'corr-1',
      now: () => 1_700_000,
      retry: { sleep: async () => undefined },
    });

    // Act
    const answer = await merchantClient.post<{ orderId: string }>(HOOK_URL, { poNumber: 'PO-1' });

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
    expect(requests).toHaveLength(2);
    expect((requests[1] as Request).headers.get(SIGNATURE_HEADER)).toBe(
      (requests[0] as Request).headers.get(SIGNATURE_HEADER),
    );
    expect((requests[1] as Request).headers.get('x-correlation-id')).toBe('corr-1');
  });

  test('it should fail as a bad gateway when the merchant keeps answering 503', async () => {
    // Arrange
    server.use(http.post(HOOK_URL, () => new HttpResponse(null, { status: 503 })));
    const merchantClient = new MerchantClient({
      hmacKey: 'hmac-key',
      timeoutMs: 1_000,
      correlationId: () => 'corr-1',
      retry: { maxRetries: 2, sleep: async () => undefined },
    });

    // Act
    const act = merchantClient.post(HOOK_URL, { poNumber: 'PO-1' });

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });

  test('it should generate a correlation id when there is none to carry', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      http.post(HOOK_URL, async ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json({});
      }),
    );
    const merchantClient = new MerchantClient({
      hmacKey: 'hmac-key',
      timeoutMs: 1_000,
      correlationId: () => undefined,
    });

    // Act
    await merchantClient.post(HOOK_URL, { poNumber: 'PO-1' });

    // Assert
    expect((requests[0] as Request).headers.get('x-correlation-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('it should post the payload signed with the HMAC key and carrying the correlation id', async () => {
    // Arrange
    const requests: Request[] = [];
    server.use(
      http.post(HOOK_URL, async ({ request }) => {
        requests.push(request.clone());

        return HttpResponse.json({ orderId: 'order-1' });
      }),
    );

    // Act
    const answer = await client().post<{ orderId: string }>(HOOK_URL, { poNumber: 'PO-1' });

    // Assert
    expect(answer).toEqual({ orderId: 'order-1' });
    const request = requests[0] as Request;
    const body = await request.text();
    expect(body).toBe('{"poNumber":"PO-1"}');
    expect(request.headers.get('x-correlation-id')).toBe('corr-1');
    expect(
      verifySignature(body, request.headers.get(SIGNATURE_HEADER) ?? '', 'hmac-key', {
        now: 1_700,
        toleranceSeconds: 300,
      }),
    ).toBe(true);
  });

  test('it should fail as a refusal carrying the status and the JSON body, whatever its format, when the merchant refuses', async () => {
    // Arrange
    server.use(http.post(HOOK_URL, () => HttpResponse.json({ reason: 'SKU-9 is discontinued' }, { status: 422 })));

    // Act
    const act = client().post(HOOK_URL, {});

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: MerchantRefusalError,
      status: 422,
      body: { reason: 'SKU-9 is discontinued' },
    });
  });

  test('it should fail as a refusal carrying the body as text when the merchant refuses with something that is not JSON', async () => {
    // Arrange
    server.use(http.post(HOOK_URL, () => HttpResponse.text('Bad request', { status: 400 })));

    // Act
    const act = client().post(HOOK_URL, {});

    // Assert
    await expect(act).rejects.toMatchObject({ constructor: MerchantRefusalError, status: 400, body: 'Bad request' });
  });

  test.each([401, 403, 404, 405])(
    'it should fail as a bad gateway, not as a refusal, when the merchant answers %i',
    async (status) => {
      // Arrange
      server.use(http.post(HOOK_URL, () => HttpResponse.json({ message: 'Not for you' }, { status })));

      // Act
      const act = client().post(HOOK_URL, {});

      // Assert
      await expect(act).rejects.toMatchObject({
        constructor: ErrorBadGateway,
        message: `The merchant answered ${status}, so it did not accept the call`,
      });
    },
  );

  test('it should fail as a bad gateway when the merchant fails', async () => {
    // Arrange
    server.use(http.post(HOOK_URL, () => HttpResponse.json({ message: 'boom' }, { status: 500 })));

    // Act
    const act = client().post(HOOK_URL, {});

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });

  test('it should fail as a bad gateway when the merchant cannot be reached', async () => {
    // Arrange
    server.use(http.post(HOOK_URL, () => HttpResponse.error()));

    // Act
    const act = client().post(HOOK_URL, {});

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorBadGateway);
  });

  test('it should fail as a bad gateway saying how long it waited when the merchant does not answer in time', async () => {
    // Arrange
    server.use(
      http.post(HOOK_URL, async () => {
        await delay(500);

        return HttpResponse.json({});
      }),
    );
    const slowClient = new MerchantClient({
      hmacKey: 'hmac-key',
      timeoutMs: 50,
      correlationId: () => 'corr-1',
      now: () => 1_700_000,
    });

    // Act
    const act = slowClient.post(HOOK_URL, {});

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorBadGateway,
      message: 'The merchant did not answer within 50 ms',
    });
  });

  test('it should fail as a bad gateway when the merchant answers something that is not JSON', async () => {
    // Arrange
    server.use(http.post(HOOK_URL, () => new HttpResponse('<html>ok</html>', { status: 200 })));

    // Act
    const act = client().post(HOOK_URL, {});

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorBadGateway,
      message: 'The merchant answered something that is not JSON',
    });
  });
});
