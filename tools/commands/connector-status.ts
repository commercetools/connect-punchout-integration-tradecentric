import {
  createConnectApi,
  findDeployment,
  findStagedConnector,
  printDeployment,
  readToolsConfig,
} from '../helpers/connect-api.ts';

/**
 * Shows the staged connector's tag and build state, and the deployment's status and URL.
 *
 * Usage: npm run connector-status
 */

/**
 * Runs the command.
 */
const main = async (): Promise<void> => {
  const config = readToolsConfig([
    'CONNECT_REGION',
    'CONNECT_PROJECT_KEY',
    'CONNECT_CLIENT_ID',
    'CONNECT_CLIENT_SECRET',
    'CONNECTOR_KEY',
    'DEPLOYMENT_KEY',
  ]);
  const api = createConnectApi(config);

  const connector = await findStagedConnector(api, config.CONNECTOR_KEY);

  if (connector) {
    console.log(
      `Connector ${connector.key}: ${connector.repository.tag}, version ${connector.version}, isPreviewable ${connector.isPreviewable}`,
    );
  } else {
    console.log(`Connector ${config.CONNECTOR_KEY} does not exist.`);
  }

  const deployment = await findDeployment(api, config.CONNECT_PROJECT_KEY, config.DEPLOYMENT_KEY);

  if (deployment) {
    printDeployment(deployment);
  } else {
    console.log(`Deployment ${config.DEPLOYMENT_KEY} is not installed in ${config.CONNECT_PROJECT_KEY}.`);
  }
};

await main();
