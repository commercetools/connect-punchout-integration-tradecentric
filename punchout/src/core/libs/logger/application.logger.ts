import { createApplicationLogger } from '@commercetools-backend/loggers';
import { type LogContext, logContextFormat } from '@core/libs/logger/log-context.format.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import type { Logger as WinstonLogger } from 'winston';

export type ApplicationLoggerOptions = LogContext & {
  level?: string;
  silent?: boolean;
};

/**
 * The default logger: `@commercetools-backend/loggers`, as connect-payments-sdk uses it, writing JSON lines
 * through `logContextFormat`.
 */
export class ApplicationLogger implements Logger {
  private readonly logger: WinstonLogger;

  /**
   * @param options where the log lines come from and how verbose they are.
   */
  constructor(options: ApplicationLoggerOptions) {
    this.logger = createApplicationLogger({
      json: true,
      formatters: [logContextFormat(options)],
      ...(options.level ? { level: options.level } : {}),
      ...(options.silent ? { silent: options.silent } : {}),
    });
  }

  /**
   * Writes a debug line.
   */
  debug(obj: object, message: string): void {
    this.logger.debug(message, obj);
  }

  /**
   * Writes an info line.
   */
  info(obj: object, message: string): void {
    this.logger.info(message, obj);
  }

  /**
   * Writes a warning line.
   */
  warn(obj: object, message: string): void {
    this.logger.warn(message, obj);
  }

  /**
   * Writes an error line.
   */
  error(obj: object, message: string): void {
    this.logger.error(message, obj);
  }
}
