import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  type ConnectApi,
  createConnectApi,
  findStagedConnector,
  type Polling,
  readToolsConfig,
  type StagedConnector,
} from '../helpers/connect-api.ts';

/**
 * Creates the staged connector, or points the existing one at a tag, and waits until Connect has built that tag so
 * the project can install it before the connector is published.
 *
 * Usage: npm run create-connector -- [--tag <tag>] [--timeout <seconds>]
 */

const CONNECTOR_NAME = 'PunchOut through TradeCentric';
const CONNECTOR_DESCRIPTION = "Connects a merchant's B2B site to TradeCentric for PunchOut";
const POLL_INTERVAL_MS = 5_000;

/**
 * What the connector is made of: where Connect clones it from, who creates it and where it can be installed.
 */
export type ConnectorSettings = {
  connectorKey: string;
  repository: { url: string; tag: string };
  creatorEmail: string;
  projectKey: string;
  region: string;
};

/**
 * Runs the command.
 */
const main = async (): Promise<void> => {
  const { tag, timeoutSeconds } = readArguments();
  const config = readToolsConfig([
    'CONNECT_REGION',
    'CONNECT_PROJECT_KEY',
    'CONNECT_CLIENT_ID',
    'CONNECT_CLIENT_SECRET',
    'CONNECTOR_KEY',
    'CONNECTOR_REPOSITORY',
    'CONNECTOR_CREATOR_EMAIL',
  ]);
  const api = createConnectApi(config);
  const settings: ConnectorSettings = {
    connectorKey: config.CONNECTOR_KEY,
    repository: { url: config.CONNECTOR_REPOSITORY, tag },
    creatorEmail: config.CONNECTOR_CREATOR_EMAIL,
    projectKey: config.CONNECT_PROJECT_KEY,
    region: config.CONNECT_REGION,
  };

  console.log(`Pointing connector ${settings.connectorKey} at ${tag}…`);
  const connector = await createOrUpdateConnector(api, settings);

  console.log('Waiting until Connect has built it…');
  await requestPreviewBuild(api, connector);
  const previewable = await waitUntilPreviewable(api, settings.connectorKey, {
    intervalMs: POLL_INTERVAL_MS,
    timeoutMs: timeoutSeconds * 1000,
  });

  console.log(`${previewable.key} is previewable at ${previewable.repository.tag} (version ${previewable.version}).`);
};

/**
 * Reads the command-line arguments.
 *
 * @returns the tag to build, `latest` by default, and how many seconds to wait, 600 by default.
 */
const readArguments = (): { tag: string; timeoutSeconds: number } => {
  const { values } = parseArgs({
    options: {
      tag: { type: 'string', default: 'latest' },
      timeout: { type: 'string', default: '600' },
    },
  });

  return { tag: values.tag, timeoutSeconds: Number(values.timeout) };
};

/**
 * Creates the staged connector at the repository and tag, or points the existing one at them.
 *
 * @param api the Connect API.
 * @param settings the connector's settings.
 * @returns the connector after the change.
 */
export const createOrUpdateConnector = async (
  api: ConnectApi,
  settings: ConnectorSettings,
): Promise<StagedConnector> => {
  const existingConnector = await findStagedConnector(api, settings.connectorKey);

  if (existingConnector) {
    return setRepository(api, existingConnector, settings.repository);
  }

  return createConnector(api, settings);
};

/**
 * Creates the staged connector, private to the project.
 *
 * @param api the Connect API.
 * @param settings the connector's settings.
 * @returns the new connector.
 */
const createConnector = (api: ConnectApi, settings: ConnectorSettings): Promise<StagedConnector> =>
  api.post<StagedConnector>('/connectors/drafts', {
    key: settings.connectorKey,
    name: CONNECTOR_NAME,
    description: CONNECTOR_DESCRIPTION,
    creator: { email: settings.creatorEmail },
    repository: settings.repository,
    privateProjects: [`${settings.region}:${settings.projectKey}`],
    supportedRegions: [settings.region],
  });

/**
 * Points an existing staged connector at a repository and tag.
 *
 * @param api the Connect API.
 * @param connector the connector, for its key and current version.
 * @param repository the repository URL and the tag.
 * @returns the updated connector.
 */
const setRepository = (
  api: ConnectApi,
  connector: StagedConnector,
  repository: ConnectorSettings['repository'],
): Promise<StagedConnector> =>
  api.post<StagedConnector>(`/connectors/drafts/key=${connector.key}`, {
    version: connector.version,
    actions: [{ action: 'setRepository', url: repository.url, tag: repository.tag }],
  });

/**
 * Asks Connect to build the connector's current tag, which makes it installable before it is published.
 *
 * @param api the Connect API.
 * @param connector the connector, for its key and current version.
 * @returns the connector, now pending.
 */
export const requestPreviewBuild = (api: ConnectApi, connector: StagedConnector): Promise<StagedConnector> =>
  api.post<StagedConnector>(`/connectors/drafts/key=${connector.key}`, {
    version: connector.version,
    actions: [{ action: 'updatePreviewable' }],
  });

/**
 * Polls the staged connector until Connect has finished building it.
 *
 * @param api the Connect API.
 * @param connectorKey the connector's key.
 * @param polling how often and for how long to poll.
 * @returns the previewable connector.
 * @throws Error when the build fails or does not finish in time.
 */
export const waitUntilPreviewable = async (
  api: ConnectApi,
  connectorKey: string,
  polling: Polling,
): Promise<StagedConnector> => {
  const deadline = Date.now() + polling.timeoutMs;

  while (Date.now() < deadline) {
    const connector = await findStagedConnector(api, connectorKey);

    if (connector?.isPreviewable === 'true') {
      return connector;
    }

    if (connector && connector.isPreviewable !== 'pending') {
      throw new Error(`Connector ${connectorKey} is not previewable: isPreviewable is ${connector.isPreviewable}`);
    }

    await sleep(polling.intervalMs);
  }

  throw new Error(`Connector ${connectorKey} was still pending after ${polling.timeoutMs / 1000} seconds`);
};

if (import.meta.main) {
  await main();
}
