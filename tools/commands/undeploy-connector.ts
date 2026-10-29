import {
  createConnectApi,
  type Deployment,
  findDeployment,
  printDeployment,
  readToolsConfig,
} from '../helpers/connect-api.ts';

/**
 * Uninstalls the deployment from the project. Connect runs the connector's preUndeploy script and then removes it.
 *
 * Usage: npm run undeploy-connector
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
    'DEPLOYMENT_KEY',
  ]);
  const api = createConnectApi(config);
  const deployment = await findDeployment(api, config.CONNECT_PROJECT_KEY, config.DEPLOYMENT_KEY);

  if (!deployment) {
    console.log(`Deployment ${config.DEPLOYMENT_KEY} is not installed in ${config.CONNECT_PROJECT_KEY}.`);

    return;
  }

  console.log(`Uninstalling ${deployment.key} from ${config.CONNECT_PROJECT_KEY}…`);
  printDeployment(await api.delete<Deployment>(`/${config.CONNECT_PROJECT_KEY}/deployments/key=${deployment.key}`));
};

await main();
