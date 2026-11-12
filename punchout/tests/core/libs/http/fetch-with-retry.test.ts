import { fetchWithRetry } from '@core/libs/http/fetch-with-retry.js';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';

const URL = 'https://service.test/api';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const answers = (...responses: Array<() => Response>) => {
  const queue = [...responses];
  const calls = { count: 0 };
  server.use(
    http.post(URL, () => {
      calls.count++;
      const next = queue.length > 1 ? queue.shift() : queue[0];

      return (next as () => Response)();
    }),
  );

  return calls;
};

const ok = () => HttpResponse.json({ ok: true });
const unavailable = (headers?: Record<string, string>) => () => new HttpResponse(null, { status: 503, headers });

const send = (retry: Parameters<typeof fetchWithRetry>[3]) =>
  fetchWithRetry(URL, { method: 'POST', body: '{}' }, 1_000, retry);

describe('fetchWithRetry', () => {
  test('it should answer at once when the service does not answer 503', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    const calls = answers(ok);

    // Act
    const response = await send({ sleep });

    // Assert
    expect(response.status).toBe(200);
    expect(calls.count).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  test('it should send the call again after a 503 and answer the one that succeeds', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    const calls = answers(unavailable(), unavailable(), ok);

    // Act
    const response = await send({ sleep });

    // Assert
    expect(response.status).toBe(200);
    expect(calls.count).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  test('it should double the wait before each retry and answer the last 503 when the retries run out', async () => {
    // Arrange
    const sleep = vi.fn(async (_ms: number) => undefined);
    const calls = answers(unavailable());

    // Act
    const response = await send({ maxRetries: 3, baseDelayMs: 100, sleep, random: () => 1 });

    // Assert
    expect(response.status).toBe(503);
    expect(calls.count).toBe(4);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 200, 400]);
  });

  test('it should wait between half and all of the backoff', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    answers(unavailable(), ok);

    // Act
    await send({ baseDelayMs: 100, sleep, random: () => 0 });

    // Assert
    expect(sleep).toHaveBeenCalledWith(50);
  });

  test('it should never wait less than the Retry-After the service asks', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    answers(unavailable({ 'retry-after': '2' }), ok);

    // Act
    await send({ baseDelayMs: 100, sleep, random: () => 1 });

    // Assert
    expect(sleep).toHaveBeenCalledWith(2_000);
  });

  test('it should cap the wait at the longest delay, even for a longer Retry-After', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    answers(unavailable({ 'retry-after': '60' }), ok);

    // Act
    await send({ maxDelayMs: 1_500, sleep });

    // Assert
    expect(sleep).toHaveBeenCalledWith(1_500);
  });

  test('it should ignore a Retry-After that is a date', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    answers(unavailable({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }), ok);

    // Act
    await send({ baseDelayMs: 100, sleep, random: () => 1 });

    // Assert
    expect(sleep).toHaveBeenCalledWith(100);
  });

  test('it should not retry any other error status', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    const calls = answers(() => new HttpResponse(null, { status: 500 }));

    // Act
    const response = await send({ sleep });

    // Assert
    expect(response.status).toBe(500);
    expect(calls.count).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  test('it should not retry a transport failure, which may have reached the service', async () => {
    // Arrange
    const sleep = vi.fn(async () => undefined);
    const calls = answers(() => HttpResponse.error());

    // Act
    const act = send({ sleep });

    // Assert
    await expect(act).rejects.toThrow();
    expect(calls.count).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  test('it should not send the call again when no retries are allowed', async () => {
    // Arrange
    const calls = answers(unavailable());

    // Act
    const response = await send({ maxRetries: 0 });

    // Assert
    expect(response.status).toBe(503);
    expect(calls.count).toBe(1);
  });
});
