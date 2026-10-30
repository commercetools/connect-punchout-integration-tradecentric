import type { CartApi } from '@core/clients/commercetools/apis/cart.api.js';
import type { CustomerApi } from '@core/clients/commercetools/apis/customer.api.js';
import type { ProjectApi } from '@core/clients/commercetools/apis/project.api.js';
import type { SessionApi } from '@core/clients/commercetools/apis/session.api.js';
import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { MerchantClient } from '@core/clients/merchant.client.js';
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
});

/**
 * A Project API whose calls can be asserted, for a project in `en-US` and `de-DE`.
 */
export const fakeProjectApi = (): ProjectApi => ({
  getSettings: vi.fn().mockResolvedValue({ languages: ['en-US', 'de-DE'] }),
});

export type PunchoutServiceTestOptions = {
  logger?: Logger;
  sessionApi?: SessionApi;
  customerApi?: CustomerApi;
  cartApi?: CartApi;
  projectApi?: ProjectApi;
  punchoutGatewayService?: PunchoutGatewayService;
};

/**
 * A PunchOut service on the test configuration, with fakes for the commercetools APIs and the gateway service unless
 * given.
 */
export const aPunchoutService = (options: PunchoutServiceTestOptions = {}): PunchoutService => {
  const config = testConfig();
  const sessionApi = options.sessionApi ?? fakeSessionApi();
  const customerApi = options.customerApi ?? fakeCustomerApi();
  const cartApi = options.cartApi ?? fakeCartApi();
  const projectApi = options.projectApi ?? fakeProjectApi();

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
        project: () => projectApi,
      },
    }),
    merchantClient: new MerchantClient({
      hmacKey: config.merchantOutboundHmacKey,
      timeoutMs: config.merchantTimeoutMs,
      correlationId: () => undefined,
    }),
    punchoutGatewayService: options.punchoutGatewayService ?? fakePunchoutGatewayService(),
    logger: options.logger ?? fakeLogger(),
  });
};

/**
 * The core server with a fake logger, for tests that register their own routes.
 */
export const createTestServer = (logger: Logger = fakeLogger()): Promise<FastifyInstance> => createServer({ logger });
