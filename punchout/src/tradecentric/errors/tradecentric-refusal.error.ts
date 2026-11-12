import { AppError } from '@core/libs/errors/app.error.js';

/**
 * The reason TradeCentric gives in the body of a refusal, in its `message` or else its `error`, or undefined when the
 * body is not a JSON object or gives none.
 */
const reasonOf = (body: unknown): string | undefined => {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }

  const { message, error } = body as Record<string, unknown>;
  const reason = [message, error].find((value): value is string => typeof value === 'string' && value.trim() !== '');

  return reason?.trim();
};

/**
 * TradeCentric refused what a call asked, with a 4xx, such as a return cart it does not accept. It is answered as a
 * `TradeCentricRefusal` with a 400, with the reason TradeCentric gave when its body has one, else a generic message with the status.
 * The whole body is only logged, next to the status.
 */
export class TradeCentricRefusalError extends AppError {
  readonly status: number;
  readonly body: unknown;

  /**
   * @param status the 4xx status TradeCentric answered.
   * @param body the response body, parsed when it is JSON, else as text.
   */
  constructor(status: number, body: unknown) {
    const reason = reasonOf(body);

    super(
      'TradeCentricRefusal',
      400,
      reason ? `TradeCentric refused the call: ${reason}` : `TradeCentric refused the call with ${status}`,
      { privateFields: { status, body } },
    );
    this.status = status;
    this.body = body;
  }
}
