import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { MerchantClient } from '@core/clients/merchant.client.js';
import { type CoreConfig, loadCoreConfig } from '@core/config/config.js';
import type { Environment } from '@core/libs/config/load-config.js';
import { currentCorrelationId } from '@core/libs/fastify/context/correlation-id.plugin.js';
import { ApplicationLogger } from '@core/libs/logger/application.logger.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import { PunchoutService } from '@core/services/punchout.service.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { loadTradeCentricConfig, type TradeCentricConfig } from '@tradecentric/tradecentric.config.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';

/**
 * Every instance the connector runs on, created once and shared: the server and the Connect scripts take what they
 * need from here.
 */
export type App = {
  config: {
    core: CoreConfig;
    tradeCentric: TradeCentricConfig;
  };

  logger: Logger;

  clients: {
    commercetools: CommercetoolsClient;
    merchant: MerchantClient;
    tradeCentric: TradeCentricClient;
  };

  services: {
    punchout: PunchoutService;
    tradeCentric: TradeCentricService;
  };

  hooks: {
    merchantAuthentication: ApiKeyAuthenticationHook;
    tradeCentricAuthentication: ApiKeyAuthenticationHook;
  };
};

export type CreateAppOptions = {
  /**
   * The environment to read the configuration from, `process.env` by default.
   */
  env?: Environment;

  /**
   * Replaces the default JSON logger.
   */
  logger?: Logger;
};

/**
 * Reads the configuration and creates every instance, wiring each one to what it depends on.
 *
 * @param options the environment and, optionally, a logger other than the JSON one.
 * @throws ErrorConfiguration naming every missing or invalid environment variable.
 */
export const createApp = (options: CreateAppOptions = {}): App => {
  const env = options.env ?? process.env;

  const config = {
    core: loadCoreConfig(env),
    tradeCentric: loadTradeCentricConfig(env),
  };

  const logger =
    options.logger ??
    new ApplicationLogger({
      projectKey: config.core.projectKey,
      correlationId: currentCorrelationId,
      level: config.core.logLevel,
    });

  const clients = {
    commercetools: new CommercetoolsClient({
      projectKey: config.core.projectKey,
      clientId: config.core.clientId,
      clientSecret: config.core.clientSecret,
      scope: config.core.scope,
      authUrl: config.core.authUrl,
      apiUrl: config.core.apiUrl,
      sessionUrl: config.core.sessionUrl,
      correlationId: currentCorrelationId,
    }),
    merchant: new MerchantClient({
      hmacKey: config.core.merchantOutboundHmacKey,
      timeoutMs: config.core.merchantTimeoutMs,
      correlationId: currentCorrelationId,
    }),
    tradeCentric: new TradeCentricClient({
      apiUrl: config.tradeCentric.apiUrl,
      timeoutMs: config.tradeCentric.timeoutMs,
    }),
  };

  const tradeCentricService: TradeCentricService = new TradeCentricService({
    tradeCentricClient: clients.tradeCentric,
    outboundApiKey: config.tradeCentric.outboundApiKey,
    punchoutService: () => punchoutService,
  });

  const punchoutService: PunchoutService = new PunchoutService({
    config: config.core,
    commercetoolsClient: clients.commercetools,
    merchantClient: clients.merchant,
    punchoutGatewayService: tradeCentricService,
    logger,
  });

  const hooks = {
    merchantAuthentication: new ApiKeyAuthenticationHook(config.core.merchantInboundApiKey),
    tradeCentricAuthentication: new ApiKeyAuthenticationHook(config.tradeCentric.inboundApiKey),
  };

  return {
    config,
    logger,
    clients,
    services: {
      punchout: punchoutService,
      tradeCentric: tradeCentricService,
    },
    hooks,
  };
};
