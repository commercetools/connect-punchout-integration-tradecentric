import { MerchantClient } from '@core/clients/merchant.client.js';
import { ErrorBadGateway, ErrorInvalidInput } from '@core/libs/errors/app.error.js';
import { SIGNATURE_HEADER, verifySignature } from '@core/libs/security/authentication/hmac.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const HOOK_URL = 'https://shop.test/api/punchout/purchase-orders';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const client = () =>
  new MerchantClient({ hmacKey: 'hmac-key', timeoutMs: 1_000, correlationId: () => 'corr-1', now: () => 1_700_000 });

describe('MerchantClient.post', () => {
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

  test("it should fail as invalid input with the merchant's message when it refuses", async () => {
    // Arrange
    server.use(http.post(HOOK_URL, () => HttpResponse.json({ message: 'SKU-9 is discontinued' }, { status: 422 })));

    // Act
    const act = client().post(HOOK_URL, {});

    // Assert
    await expect(act).rejects.toBeInstanceOf(ErrorInvalidInput);
    await expect(client().post(HOOK_URL, {})).rejects.toThrow('SKU-9 is discontinued');
  });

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
});
