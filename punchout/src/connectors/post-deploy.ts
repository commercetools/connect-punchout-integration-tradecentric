import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { getConfig } from '@core/config/config.js';
import { ensureOrderCustomType } from '@tradecentric/order-custom-type.js';
import { getTradeCentricConfig } from '@tradecentric/tradecentric.config.js';

/**
 * What the connector sets up in the project after Connect deploys it: the custom type that keeps the TradeCentric order
 * id on carts and orders. It creates the type, or adds the field to the type TRADECENTRIC_ORDER_TYPE_KEY names.
 */
async function postDeploy(): Promise<void> {
  const core = getConfig();
  const commercetools = new CommercetoolsClient({
    projectKey: core.projectKey,
    clientId: core.clientId,
    clientSecret: core.clientSecret,
    scope: core.scope,
    authUrl: core.authUrl,
    apiUrl: core.apiUrl,
    sessionUrl: core.sessionUrl,
    correlationId: () => undefined,
  });

  const type = await ensureOrderCustomType(commercetools.root, getTradeCentricConfig().orderTypeKey);

  process.stdout.write(`Custom type "${type.key}" is ready\n`);
}

/**
 * Runs the post-deploy script and fails the deployment if it throws.
 */
async function run(): Promise<void> {
  try {
    await postDeploy();
  } catch (error) {
    if (error instanceof Error) {
      process.stderr.write(`Post-deploy failed: ${error.message}\n`);
    }

    process.exitCode = 1;
  }
}

await run();
