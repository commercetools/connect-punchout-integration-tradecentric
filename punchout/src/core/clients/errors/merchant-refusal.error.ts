/**
 * The merchant refused what a call asked, with a 4xx. The body is the merchant's, in whatever format it chose, so the
 * connector never answers it to its own caller: it only logs it, next to the status.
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
}
