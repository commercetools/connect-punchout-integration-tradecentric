import type { CustomerApi } from '@core/clients/commercetools/apis/customer.api.js';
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
  sendPurchaseOrderAck: vi.fn(),
});

/**
 * A Session API whose calls can be asserted.
 */
export const fakeSessionApi = (): SessionApi => ({
  create: vi.fn(),
  get: vi.fn(),
});

/**
 * A Customer API whose calls can be asserted.
 */
export const fakeCustomerApi = (): CustomerApi => ({
  findByEmail: vi.fn(),
});

export type PunchoutServiceTestOptions = {
  logger?: Logger;
  sessionApi?: SessionApi;
  customerApi?: CustomerApi;
  punchoutGatewayService?: PunchoutGatewayService;
};

/**
 * A PunchOut service on the test configuration, with fakes for the Session API and the gateway service unless given.
 */
export const aPunchoutService = (options: PunchoutServiceTestOptions = {}): PunchoutService => {
  const config = testConfig();
  const sessionApi = options.sessionApi ?? fakeSessionApi();
  const customerApi = options.customerApi ?? fakeCustomerApi();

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
      apis: { session: () => sessionApi, customer: () => customerApi },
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
