import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { MerchantClient } from '@core/clients/merchant.client.js';
import { getConfig } from '@core/config/config.js';
import { currentCorrelationId } from '@core/libs/fastify/context/correlation-id.plugin.js';
import { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import { PunchoutService } from '@core/services/punchout.service.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { DEFAULT_ORDER_TYPE_KEY } from '@tradecentric/order-custom-type.js';
import { getTradeCentricConfig } from '@tradecentric/tradecentric.config.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';

/**
 * Every instance the connector runs on, created once and shared: the server and the Connect scripts take what they
 * need from here.
 */
export type App = {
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

/**
 * Creates every instance, wiring each one to what it depends on, with the configuration from the environment.
 *
 * @throws ErrorConfiguration naming every missing or invalid environment variable.
 */
export const createApp = (): App => {
  const core = getConfig();
  const tradeCentric = getTradeCentricConfig();

  const clients = {
    commercetools: new CommercetoolsClient({
      projectKey: core.projectKey,
      clientId: core.clientId,
      clientSecret: core.clientSecret,
      scope: core.scope,
      authUrl: core.authUrl,
      apiUrl: core.apiUrl,
      sessionUrl: core.sessionUrl,
      correlationId: currentCorrelationId,
    }),
    merchant: new MerchantClient({
      hmacKey: core.merchantOutboundHmacKey,
      timeoutMs: core.merchantTimeoutMs,
      correlationId: currentCorrelationId,
    }),
    tradeCentric: new TradeCentricClient({
      apiUrl: tradeCentric.apiUrl,
      timeoutMs: tradeCentric.timeoutMs,
    }),
  };

  const tradeCentricService: TradeCentricService = new TradeCentricService({
    tradeCentricClient: clients.tradeCentric,
    merchantErrorUrl: core.merchantErrorUrl,
    orderTypeKey: tradeCentric.orderTypeKey ?? DEFAULT_ORDER_TYPE_KEY,
    punchoutService: () => punchoutService,
  });

  const punchoutService: PunchoutService = new PunchoutService({
    commercetoolsClient: clients.commercetools,
    merchantClient: clients.merchant,
    punchoutGatewayService: tradeCentricService,
  });

  const hooks = {
    merchantAuthentication: new ApiKeyAuthenticationHook(core.merchantInboundApiKey),
    tradeCentricAuthentication: new ApiKeyAuthenticationHook(tradeCentric.inboundApiKey),
  };

  return {
    clients,
    services: {
      punchout: punchoutService,
      tradeCentric: tradeCentricService,
    },
    hooks,
  };
};
