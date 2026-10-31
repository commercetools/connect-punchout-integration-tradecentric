import type { CartApi } from '@core/clients/commercetools/apis/cart.api.js';
import type { CustomerApi } from '@core/clients/commercetools/apis/customer.api.js';
import type { OrderApi } from '@core/clients/commercetools/apis/order.api.js';
import type { ProductApi } from '@core/clients/commercetools/apis/product.api.js';
import type { SessionApi } from '@core/clients/commercetools/apis/session.api.js';
import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { MerchantClient } from '@core/clients/merchant.client.js';
import type { CoreConfig } from '@core/config/config.js';
import type { PunchoutGatewayService } from '@core/gateway/gateway.service.type.js';
import type { Logger } from '@core/libs/logger/logger.type.js';
import { createServer } from '@core/server/server.js';
import { PunchoutService } from '@core/services/punchout.service.js';
import { testConfig } from '@tests/helpers/config.helper.js';
import type { FastifyInstance } from 'fastify';

/**
 * A logger whose calls can be asserted.
 */
export const fakeLogger = (): Logger => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

/**
 * A gateway service whose calls can be asserted.
 */
export const fakePunchoutGatewayService = (): PunchoutGatewayService => ({
  sendCartTransfer: vi.fn(),
});

/**
 * A Session API whose calls can be asserted.
 */
export const fakeSessionApi = (): SessionApi => ({
  create: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
});

/**
 * A Customer API whose calls can be asserted.
 */
export const fakeCustomerApi = (): CustomerApi => ({
  findByEmail: vi.fn(),
});

/**
 * A Cart API whose calls can be asserted.
 */
export const fakeCartApi = (): CartApi => ({
  get: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
});

/**
 * An Order API whose calls can be asserted, with no order yet.
 */
export const fakeOrderApi = (): OrderApi => ({
  findByPurchaseOrderNumber: vi.fn().mockResolvedValue(undefined),
  createFromCart: vi.fn(),
});

/**
 * A Product API whose calls can be asserted, where every SKU is a published product's.
 */
export const fakeProductApi = (): ProductApi => ({
  findPublishedSkus: vi.fn(async (skus: string[]) => skus),
});

/**
 * A merchant client on the test configuration whose calls can be asserted. It fails unless a test says what the
 * merchant answers.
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

/**
 * A PunchOut service on the test configuration, with fakes for the commercetools APIs, the merchant client and the
 * gateway service unless given.
 */
export const aPunchoutService = (options: PunchoutServiceTestOptions = {}): PunchoutService => {
  const config = options.config ?? testConfig();
  const sessionApi = options.sessionApi ?? fakeSessionApi();
  const customerApi = options.customerApi ?? fakeCustomerApi();
  const cartApi = options.cartApi ?? fakeCartApi();
  const orderApi = options.orderApi ?? fakeOrderApi();
  const productApi = options.productApi ?? fakeProductApi();

  return new PunchoutService({
    config,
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
    logger: options.logger ?? fakeLogger(),
  });
};

/**
 * The core server with a fake logger, for tests that register their own routes.
 */
export const createTestServer = (logger: Logger = fakeLogger()): Promise<FastifyInstance> => createServer({ logger });
