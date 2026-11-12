import { getLogger } from '@core/libs/logger/get-logger.js';

/**
 * The status with which a service says it cannot take the call now and did not process it, so sending it again is safe.
 */
const SERVICE_UNAVAILABLE = 503;

export type RetryOpts = {
  /**
   * How many times a call is sent again after a 503, so a call is sent at most `maxRetries + 1` times. 3 by default.
   */
  maxRetries?: number;

  /**
   * The wait before the first retry, doubled before each next one. 250 ms by default.
   */
  baseDelayMs?: number;

  /**
   * The longest wait before a retry, also the cap of a `Retry-After` the service asks for. 5000 ms by default.
   */
  maxDelayMs?: number;

  /**
   * Waits the given milliseconds. Replaced in tests.
   */
  sleep?: (ms: number) => Promise<void>;

  /**
   * A number in [0, 1) that spreads the waits of callers that failed together. Replaced in tests.
   */
  random?: () => number;
};

const DEFAULT_RETRY: Required<RetryOpts> = {
  maxRetries: 3,
  baseDelayMs: 250,
  maxDelayMs: 5_000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random,
};

/**
 * The seconds a `Retry-After` header asks to wait, in milliseconds, or undefined when it is missing or is a date.
 */
const retryAfterMs = (response: Response): number | undefined => {
  const seconds = Number(response.headers.get('retry-after'));

  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : undefined;
};

/**
 * Calls `fetch` and, while the service answers 503, sends the call again after an exponential backoff: the base delay
 * doubled before each retry, spread between half and all of it so that callers that failed together do not retry
 * together, and never below what the service asked in `Retry-After`. Only a 503 is retried. Any other status, and a
 * transport failure such as a timeout, is answered or thrown at once, because the service may have processed the call.
 * Every attempt has its own timeout, and the last 503 is answered when the retries run out.
 *
 * @param url the URL to call.
 * @param init the request, without a signal, which the timeout makes.
 * @param timeoutMs how long each attempt may take.
 * @param retry the retry policy, with the defaults of `RetryOpts` for what is left out.
 * @throws whatever `fetch` throws, such as a `TimeoutError`, on the attempt that fails that way.
 */
export const fetchWithRetry = async (
  url: string,
  init: Omit<RequestInit, 'signal'>,
  timeoutMs: number,
  retry: RetryOpts = {},
): Promise<Response> => {
  const { maxRetries, baseDelayMs, maxDelayMs, sleep, random } = { ...DEFAULT_RETRY, ...retry };
  const send = () => fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });

  let response = await send();

  for (let retries = 0; retries < maxRetries && response.status === SERVICE_UNAVAILABLE; retries++) {
    const backoffMs = baseDelayMs * 2 ** retries;
    const delayMs = Math.min(
      maxDelayMs,
      Math.max(backoffMs / 2 + (random() * backoffMs) / 2, retryAfterMs(response) ?? 0),
    );

    getLogger().warn(
      { url, retry: retries + 1, maxRetries, delayMs },
      'The service answered 503, sending the call again',
    );

    await response.body?.cancel().catch(() => undefined);
    await sleep(delayMs);

    response = await send();
  }

  return response;
};
