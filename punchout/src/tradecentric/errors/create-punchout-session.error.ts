import { AppError, type AppErrorOptions } from '@core/libs/errors/app.error.js';

/**
 * A punchout session that could not be created, such as one for a buyer the merchant does not know. TradeCentric sends
 * the buyer to `errorUrl`, the merchant's error page, instead of the store.
 */
export class ErrorCreatePunchoutSession extends AppError {
  readonly errorUrl: string;

  /**
   * @param message why the session could not be created, for TradeCentric's and the merchant's support teams.
   * @param errorUrl the merchant's error page for this failure.
   */
  constructor(message: string, errorUrl: string, options: AppErrorOptions = {}) {
    super('CreatePunchoutSession', 400, message, options);
    this.errorUrl = errorUrl;
  }
}
