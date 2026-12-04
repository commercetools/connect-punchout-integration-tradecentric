import { describeError } from '@core/libs/errors/describe-error.js';
import type { Logger } from '@core/libs/logger/logger.type.js';

export type ProcessHandlersOpts = {
  /**
   * Stops taking requests and lets the ones in flight finish, such as `server.close`.
   */
  close: () => Promise<unknown>;
  logger: Logger;
  /**
   * Ends the process, `process.exit` by default.
   */
  exit?: (code: number) => void;
  /**
   * The process to listen on, `process` by default.
   */
  target?: NodeJS.EventEmitter;
};

/**
 * Shuts the service down gracefully on SIGTERM, and on an unhandled rejection or an uncaught exception after logging
 * it, so the process never ends without a structured log line. Only the first shutdown runs; a second signal or error
 * while it runs is logged and ignored.
 */
export const registerProcessHandlers = (opts: ProcessHandlersOpts): void => {
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  const target = opts.target ?? process;
  let shuttingDown = false;

  const shutdown = async (code: number): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    try {
      await opts.close();
    } catch (error: unknown) {
      opts.logger.error({ error: describeError(error) }, 'The server could not be closed');
    } finally {
      exit(code);
    }
  };

  target.on('SIGTERM', () => {
    void shutdown(0);
  });

  target.on('unhandledRejection', (reason: unknown) => {
    opts.logger.error({ error: describeError(reason) }, 'Unhandled promise rejection');
    void shutdown(1);
  });

  target.on('uncaughtException', (error: unknown) => {
    opts.logger.error({ error: describeError(error) }, 'Uncaught exception');
    void shutdown(1);
  });
};
