import { redactSecrets } from '@core/libs/logger/redact.js';
import { type Format, format } from 'logform';

export type LogContext = {
  projectKey: string;
  /**
   * The correlation id of the request being served, if any.
   */
  correlationId: () => string | undefined;
};

/**
 * A log format that adds the project key and the correlation id to every line and redacts its credentials.
 * Winston's own keys, which are symbols, are kept.
 *
 * @param context where the log lines come from.
 */
export const logContextFormat = (context: LogContext): Format =>
  format((info) => {
    const correlationId = context.correlationId();
    const fields = { ...info, projectKey: context.projectKey, ...(correlationId ? { correlationId } : {}) };

    return Object.assign(info, redactSecrets(fields));
  })();
