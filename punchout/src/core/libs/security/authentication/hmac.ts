import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-punchout-signature';

export type VerifyOptions = {
  /**
   * Current time in seconds.
   */
  now: number;
  /**
   * How old a signature may be, in seconds, before it is refused as a replay.
   */
  toleranceSeconds: number;
};

const SIGNATURE = /^t=(\d+),v1=([0-9a-f]{64})$/;

/**
 * The hex HMAC SHA-256 of `<timestamp>.<body>`.
 */
const hmac = (body: string, key: string, timestamp: number): string =>
  createHmac('sha256', key).update(`${timestamp}.${body}`).digest('hex');

/**
 * Signs a request body for the merchant, as `t=<timestamp>,v1=<hex HMAC SHA-256 of "<timestamp>.<body>">`. The
 * timestamp lets the receiver refuse replays.
 *
 * @param body the exact bytes that are sent.
 * @param key the HMAC key shared with the merchant.
 * @param timestamp seconds since the epoch.
 */
export const signBody = (body: string, key: string, timestamp: number): string =>
  `t=${timestamp},v1=${hmac(body, key, timestamp)}`;

/**
 * Checks a signature made by `signBody`, in constant time. The reference a merchant implements on its side.
 *
 * @param body the exact bytes received.
 * @param signature the value of the signature header.
 * @param key the HMAC key shared with the connector.
 */
export const verifySignature = (body: string, signature: string, key: string, options: VerifyOptions): boolean => {
  const match = SIGNATURE.exec(signature);

  if (!match) {
    return false;
  }

  const timestamp = Number(match[1]);

  if (Math.abs(options.now - timestamp) > options.toleranceSeconds) {
    return false;
  }

  const expected = Buffer.from(hmac(body, key, timestamp), 'hex');

  return timingSafeEqual(expected, Buffer.from(match[2] ?? '', 'hex'));
};
