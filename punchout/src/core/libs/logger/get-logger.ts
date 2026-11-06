import { getConfig } from '@core/config/config.js';
import { currentCorrelationId } from '@core/libs/fastify/context/correlation-id.plugin.js';
import { ApplicationLogger } from '@core/libs/logger/application.logger.js';
import type { Logger } from '@core/libs/logger/logger.type.js';

let logger: Logger | undefined;

/**
 * The JSON logger the connector writes to, built from the core configuration the first time it is asked for.
 */
export const getLogger = (): Logger => {
  logger ??= new ApplicationLogger({
    projectKey: getConfig().projectKey,
    correlationId: currentCorrelationId,
    level: getConfig().logLevel,
  });

  return logger;
};
