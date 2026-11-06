import type { CartApi } from '@core/clients/commercetools/apis/cart.api.js';
import type { CustomerApi } from '@core/clients/commercetools/apis/customer.api.js';
import type { OrderApi } from '@core/clients/commercetools/apis/order.api.js';
import type { ProductApi } from '@core/clients/commercetools/apis/product.api.js';
import type { SessionApi } from '@core/clients/commercetools/apis/session.api.js';
import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { MerchantClient } from '@core/clients/merchant.client.js';
import { type CoreConfig, getConfig } from '@core/config/config.js';
import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import { getLogger } from '@core/libs/logger/get-logger.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import { PunchoutService } from '@core/services/punchout.service.js';
import { MERCHANT_INBOUND_API_KEY, TRADECENTRIC_INBOUND_API_KEY, testConfig } from '@tests/helpers/config.helper.js';
import { TradeCentricClient } from '@tradecentric/clients/tradecentric.client.js';
import { TradeCentricService } from '@tradecentric/tradecentric.service.js';
import type { FastifyInstance } from 'fastify';
import { createServer, type ServerApp } from '@/server.js';

export const fakeLogger = (): Logger => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

export const fakePunchoutGatewayService = (): PunchoutGatewayService => ({
  sendCart: vi.fn(),
});

export const fakeSessionApi = (): SessionApi => ({
  create: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
});

export const fakeCustomerApi = (): CustomerApi => ({
  findByIdOrKey: vi.fn(),
  findByEmail: vi.fn(),
});

export const fakeCartApi = (): CartApi => ({
  get: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
});

/**
 * Makes the cart API answer an update with the cart it reads, frozen or not as the update asks, one version later.
 */
export const freezeCartsOnUpdate = (cartApi: CartApi): void => {
  vi.mocked(cartApi.update).mockImplementation(async (cart, actions) => ({
    ...(await cartApi.get(cart.id)),
    cartState: actions[0]?.action === 'freezeCart' ? 'Frozen' : 'Active',
    version: cart.version + 1,
  }));
};

/**
 * An Order API with no order yet.
 */
export const fakeOrderApi = (): OrderApi => ({
  findByPurchaseOrderNumber: vi.fn().mockResolvedValue(undefined),
  createFromCart: vi.fn(),
});

/**
 * A Product API where every SKU is published.
 */
export const fakeProductApi = (): ProductApi => ({
  findPublishedSkus: vi.fn(async (skus: string[]) => skus),
});

/**
 * A merchant client that fails unless a test says what the merchant answers.
 */
export const fakeMerchantClient = (): MerchantClient => {
  const config = testConfig();
  const merchantClient = new MerchantClient({
    hmacKey: config.merchantOutboundHmacKey,
    timeoutMs: config.merchantTimeoutMs,
    correlationId: () => undefined,
  });
  vi.spyOn(merchantClient, 'post').mockRejectedValue(new Error('The test did not expect a merchant call'));

  return merchantClient;
};

export type PunchoutServiceTestOptions = {
  config?: CoreConfig;
  logger?: Logger;
  sessionApi?: SessionApi;
  customerApi?: CustomerApi;
  cartApi?: CartApi;
  orderApi?: OrderApi;
  productApi?: ProductApi;
  merchantClient?: MerchantClient;
  punchoutGatewayService?: PunchoutGatewayService;
};

export const aPunchoutService = (options: PunchoutServiceTestOptions = {}): PunchoutService => {
  const config = options.config ?? testConfig();
  const logger = options.logger ?? fakeLogger();
  vi.mocked(getConfig).mockReturnValue(config);
  vi.mocked(getLogger).mockReturnValue(logger);
  const sessionApi = options.sessionApi ?? fakeSessionApi();
  const customerApi = options.customerApi ?? fakeCustomerApi();
  const cartApi = options.cartApi ?? fakeCartApi();
  const orderApi = options.orderApi ?? fakeOrderApi();
  const productApi = options.productApi ?? fakeProductApi();

  return new PunchoutService({
    commercetoolsClient: new CommercetoolsClient({
      projectKey: config.projectKey,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      scope: config.scope,
      authUrl: config.authUrl,
      apiUrl: config.apiUrl,
      sessionUrl: config.sessionUrl,
      correlationId: () => undefined,
      apis: {
        session: () => sessionApi,
        customer: () => customerApi,
        cart: () => cartApi,
        order: () => orderApi,
        product: () => productApi,
      },
    }),
    merchantClient: options.merchantClient ?? fakeMerchantClient(),
    punchoutGatewayService: options.punchoutGatewayService ?? fakePunchoutGatewayService(),
  });
};

/**
 * The connector's instances for route tests: the punchout service and TradeCentric's, each one by default, with the
 * API keys of the config helper.
 */
export const aConnector = (
  options: { punchoutService?: PunchoutService; tradeCentricService?: TradeCentricService } = {},
): ServerApp => {
  const punchoutService = options.punchoutService ?? aPunchoutService();
  const tradeCentricService =
    options.tradeCentricService ??
    new TradeCentricService({
      tradeCentricClient: new TradeCentricClient({ apiUrl: 'https://connect.tradecentric.com', timeoutMs: 1_000 }),
      merchantErrorUrl: testConfig().merchantErrorUrl,
      punchoutService: () => punchoutService,
    });

  return {
    hooks: {
      merchantAuthentication: new ApiKeyAuthenticationHook(MERCHANT_INBOUND_API_KEY),
      tradeCentricAuthentication: new ApiKeyAuthenticationHook(TRADECENTRIC_INBOUND_API_KEY),
    },
    services: { punchout: punchoutService, tradeCentric: tradeCentricService },
  };
};

/**
 * The core server with the connector's routes, and a fake logger, for tests of the routes.
 */
export const createTestServer = async (
  logger: Logger = fakeLogger(),
  app: ServerApp = aConnector(),
): Promise<FastifyInstance> => {
  vi.mocked(getLogger).mockReturnValue(logger);

  return createServer(app);
};
