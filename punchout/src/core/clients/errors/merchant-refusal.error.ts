/**
 * What a log line keeps of a merchant's refusal: its code and message, wherever the body has them.
 */
export type MerchantRefusalSummary = {
  code?: string;
  message?: string;
};

/**
 * How long a refusal message may be in a log line.
 */
const MAX_MESSAGE_LENGTH = 200;

/**
 * The merchant refused what a call asked, with a 4xx. The body is the merchant's, in whatever format it chose, and can
 * echo the customer or the purchase order it refused, so the connector never answers it to its own caller and only logs
 * its summary, next to the status.
 */
export class MerchantRefusalError extends Error {
  readonly status: number;
  readonly body: unknown;

  /**
   * @param status the 4xx status the merchant answered.
   * @param body the response body, parsed when it is JSON, else as text.
   */
  constructor(status: number, body: unknown) {
    super(`The merchant refused the call with ${status}`);
    this.name = 'MerchantRefusalError';
    this.status = status;
    this.body = body;
  }

  /**
   * The code and message of the refusal, read from the body itself or from the first entry of its `errors` array, as
   * the commercetools error format has them. The message is cut to 200 characters. Nothing else of the body is kept.
   */
  get summary(): MerchantRefusalSummary {
    const body = isObject(this.body) ? this.body : {};
    const entry = Array.isArray(body.errors) && isObject(body.errors[0]) ? body.errors[0] : {};
    const code = readText(body.code) ?? readText(entry.code);
    const message = readText(body.message) ?? readText(entry.message);

    return {
      ...(code ? { code } : {}),
      ...(message ? { message: message.slice(0, MAX_MESSAGE_LENGTH) } : {}),
    };
  }
}

/**
 * Whether the value is an object whose keys can be read.
 */
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * The value when it is a text, else undefined.
 */
const readText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
