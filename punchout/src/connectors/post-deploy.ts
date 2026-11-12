import { CommercetoolsClient } from '@core/clients/commercetools/commercetools.client.js';
import { getConfig } from '@core/config/config.js';
import { ensureOrderCustomType } from '@/connectors/actions.js';

/**
 * What the connector sets up in the project after Connect deploys it: the custom type that keeps the purchase order
 * attributes `ORDER_CUSTOM_FIELDS` names on carts and orders. It creates the type `ORDER_CUSTOM_TYPE_KEY` names, or adds
 * the missing fields to it when it exists. It does nothing when no field is copied.
 */
async function postDeploy(): Promise<void> {
  const { orderCustomTypeKey, orderCustomFields, ...core } = getConfig();
  const fieldNames = Object.values(orderCustomFields);

  if (!orderCustomTypeKey || fieldNames.length === 0) {
    process.stdout.write('No purchase order attribute is copied to a custom field\n');

    return;
  }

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

  const type = await ensureOrderCustomType(commercetools.customType, orderCustomTypeKey, fieldNames);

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
