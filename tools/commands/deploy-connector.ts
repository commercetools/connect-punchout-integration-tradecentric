import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  type ConnectApi,
  createConnectApi,
  type Deployment,
  findDeployment,
  findStagedConnector,
  type Polling,
  printDeployment,
  readToolsConfig,
  type StagedConnector,
} from '../helpers/connect-api.ts';
import { readEnvFile } from '../helpers/env-file.ts';

/**
 * Installs the staged connector in the project, or redeploys the existing deployment with the connector's current
 * tag, configured with the values of an env file, `punchout/.env` by default, and waits until Connect reports it
 * deployed.
 *
 * Usage: npm run deploy-connector [<env file>]
 */

const APPLICATION_NAME = 'punchout';
const CONNECT_YAML_PATH = join(import.meta.dirname, '..', '..', 'connect.yaml');
const SERVICE_ENV_PATH = join(import.meta.dirname, '..', '..', 'punchout', '.env');
const POLL_INTERVAL_MS = 10_000;
const WAIT_TIMEOUT_MS = 900_000;

/**
 * One configuration value of a deployment, as the Connect API takes it.
 */
export type ConfigurationValue = { key: string; value: string };

/**
 * The configuration of one application of a deployment, as the Connect API takes it.
 */
export type ApplicationConfiguration = {
  applicationName: string;
  standardConfiguration: ConfigurationValue[];
  securedConfiguration: ConfigurationValue[];
};

/**
 * Which connector to install, under which key and where.
 */
export type DeploymentSettings = {
  projectKey: string;
  deploymentKey: string;
  region: string;
  configuration: ApplicationConfiguration;
};

/**
 * Runs the command.
 */
const main = async (): Promise<void> => {
  const { envFilePath } = readArguments();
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

  if (!connector) {
    throw new Error(`Connector ${config.CONNECTOR_KEY} does not exist. Run npm run create-connector first.`);
  }

  const settings: DeploymentSettings = {
    projectKey: config.CONNECT_PROJECT_KEY,
    deploymentKey: config.DEPLOYMENT_KEY,
    region: config.CONNECT_REGION,
    configuration: buildApplicationConfiguration(
      readFileSync(CONNECT_YAML_PATH, 'utf8'),
      APPLICATION_NAME,
      readEnvFile(envFilePath),
    ),
  };

  console.log(`Deploying ${connector.key} at ${connector.repository.tag} as ${settings.deploymentKey}…`);
  await installOrRedeploy(api, connector, settings);
  const deployment = await waitUntilDeployed(api, settings, {
    intervalMs: POLL_INTERVAL_MS,
    timeoutMs: WAIT_TIMEOUT_MS,
  });

  printDeployment(deployment);
};

/**
 * Reads the command-line arguments. The env file can be given as the first argument without a name, so
 * `npm run deploy-connector ../punchout/.env.staging` works without the `--` that npm needs before named options.
 *
 * @param args the arguments, without node and the script.
 * @returns the env file with the deployment's configuration, `punchout/.env` by default or a path relative to the
 * working directory.
 */
export const readArguments = (
  args: string[] = process.argv.slice(2),
): { envFilePath: string } => {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'env-file': { type: 'string' },
    },
  });

  const envFile = values['env-file'] ?? positionals[0];

  return {
    envFilePath: envFile ? resolve(process.cwd(), envFile) : SERVICE_ENV_PATH,
  };
};

/**
 * Builds the configuration of a deployment: every key `connect.yaml` declares for the application that has a value
 * in the environment. Keys without a value are left out, so Connect applies their defaults.
 *
 * @param connectYaml the text of `connect.yaml`.
 * @param applicationName the application's name, such as `punchout`.
 * @param envValues where the values come from, usually `punchout/.env`.
 * @returns the configuration, split into standard and secured values as `connect.yaml` declares them.
 */
export const buildApplicationConfiguration = (
  connectYaml: string,
  applicationName: string,
  envValues: Record<string, string>,
): ApplicationConfiguration => {
  const { standardKeys, securedKeys } = getConfigurationKeys(connectYaml, applicationName);

  return {
    applicationName,
    standardConfiguration: pickConfigurationValues(standardKeys, envValues),
    securedConfiguration: pickConfigurationValues(securedKeys, envValues),
  };
};

/**
 * Reads the configuration keys `connect.yaml` declares for one application. Reads only the `- key:` entries, which
 * is all the tools need, so it does not depend on a YAML library.
 *
 * @param connectYaml the text of `connect.yaml`.
 * @param applicationName the application's name.
 * @returns the standard and the secured keys.
 * @throws Error when the file declares no such application.
 */
export const getConfigurationKeys = (
  connectYaml: string,
  applicationName: string,
): { standardKeys: string[]; securedKeys: string[] } => {
  const applicationLines = getApplicationLines(connectYaml, applicationName);

  return {
    standardKeys: getSectionKeys(applicationLines, 'standardConfiguration'),
    securedKeys: getSectionKeys(applicationLines, 'securedConfiguration'),
  };
};

/**
 * Cuts one application's block out of `connect.yaml`, from its `- name:` line to the next application or root key.
 *
 * @param connectYaml the text of `connect.yaml`.
 * @param applicationName the application's name.
 * @returns the lines of the block.
 * @throws Error when the file declares no such application.
 */
const getApplicationLines = (connectYaml: string, applicationName: string): string[] => {
  const lines = connectYaml.split('\n');
  const startIndex = lines.findIndex((line) => line.trim() === `- name: ${applicationName}`);

  if (startIndex === -1) {
    throw new Error(`connect.yaml declares no application named ${applicationName}`);
  }

  const endIndex = lines.findIndex(
    (line, index) => index > startIndex && (/^\s{2}- name:/.test(line) || /^\S/.test(line)),
  );

  return lines.slice(startIndex, endIndex === -1 ? undefined : endIndex);
};

/**
 * Lists the keys under one configuration section of an application block.
 *
 * @param applicationLines the lines of the application's block.
 * @param sectionName `standardConfiguration` or `securedConfiguration`.
 * @returns the keys, in the order the file lists them.
 */
const getSectionKeys = (
  applicationLines: string[],
  sectionName: 'standardConfiguration' | 'securedConfiguration',
): string[] => {
  const headerIndex = applicationLines.findIndex((line) => line.trim().startsWith(`${sectionName}:`));
  const headerLine = applicationLines[headerIndex];

  if (headerLine === undefined || headerLine.trim().endsWith('[]')) {
    return [];
  }

  const sectionIndent = getIndent(headerLine);
  const keys: string[] = [];

  for (const line of applicationLines.slice(headerIndex + 1)) {
    if (line.trim() !== '' && getIndent(line) <= sectionIndent) {
      break;
    }

    const keyMatch = /^\s*- key:\s*(\S+)/.exec(line);

    if (keyMatch?.[1]) {
      keys.push(keyMatch[1]);
    }
  }

  return keys;
};

/**
 * Counts the spaces a line starts with.
 *
 * @param line the line.
 * @returns the indentation width.
 */
const getIndent = (line: string): number => line.length - line.trimStart().length;

/**
 * Pairs each key that has a non-empty value in the environment with that value.
 *
 * @param keys the configuration keys.
 * @param envValues the environment.
 * @returns the configuration values, in the order of the keys.
 */
const pickConfigurationValues = (keys: string[], envValues: Record<string, string>): ConfigurationValue[] =>
  keys.flatMap((key) => {
    const value = envValues[key];

    return value ? [{ key, value }] : [];
  });

/**
 * Installs the staged connector when the project has no deployment with that key, or redeploys the existing one so
 * it picks up the connector's current tag and the new configuration.
 *
 * @param api the Connect API.
 * @param connector the staged connector.
 * @param settings the deployment's settings.
 * @returns the deployment, as Connect answers right after the request.
 */
export const installOrRedeploy = async (
  api: ConnectApi,
  connector: StagedConnector,
  settings: DeploymentSettings,
): Promise<Deployment> => {
  const existingDeployment = await findDeployment(api, settings.projectKey, settings.deploymentKey);

  if (existingDeployment) {
    return redeploy(api, existingDeployment, settings);
  }

  return installConnector(api, connector, settings);
};

/**
 * Creates a deployment of the staged connector.
 *
 * @param api the Connect API.
 * @param connector the staged connector.
 * @param settings the deployment's settings.
 * @returns the new deployment.
 */
const installConnector = (
  api: ConnectApi,
  connector: StagedConnector,
  settings: DeploymentSettings,
): Promise<Deployment> =>
  api.post<Deployment>(`/${settings.projectKey}/deployments`, {
    key: settings.deploymentKey,
    connector: { id: connector.id, version: connector.version, staged: true },
    region: settings.region,
    configurations: [settings.configuration],
  });

/**
 * Redeploys an existing deployment with the connector's current version and new configuration values.
 *
 * @param api the Connect API.
 * @param deployment the existing deployment, for its current version.
 * @param settings the deployment's settings.
 * @returns the deployment, now redeploying.
 */
const redeploy = (api: ConnectApi, deployment: Deployment, settings: DeploymentSettings): Promise<Deployment> =>
  api.post<Deployment>(`/${settings.projectKey}/deployments/key=${settings.deploymentKey}`, {
    version: deployment.version,
    actions: [
      {
        action: 'redeploy',
        updateConnector: true,
        skipScripts: false,
        configurationValues: [settings.configuration],
      },
    ],
  });

/**
 * Polls the deployment until Connect reports it deployed.
 *
 * @param api the Connect API.
 * @param settings the deployment's settings.
 * @param polling how often and for how long to poll.
 * @returns the deployed deployment.
 * @throws Error when the deployment fails or does not finish in time.
 */
export const waitUntilDeployed = async (
  api: ConnectApi,
  settings: DeploymentSettings,
  polling: Polling,
): Promise<Deployment> => {
  const deadline = Date.now() + polling.timeoutMs;

  while (Date.now() < deadline) {
    const deployment = await findDeployment(api, settings.projectKey, settings.deploymentKey);

    if (deployment?.status === 'Deployed') {
      return deployment;
    }

    if (deployment?.status === 'Failed') {
      throw new Error(`Deployment ${settings.deploymentKey} failed`);
    }

    await sleep(polling.intervalMs);
  }

  throw new Error(`Deployment ${settings.deploymentKey} was not deployed after ${polling.timeoutMs / 1000} seconds`);
};

if (import.meta.main) {
  await main();
}
