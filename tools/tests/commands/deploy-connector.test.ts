import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import {
  buildApplicationConfiguration,
  type DeploymentSettings,
  getConfigurationKeys,
  installOrRedeploy,
  readArguments,
  waitUntilDeployed,
} from '../../commands/deploy-connector.ts';
import type { Deployment, StagedConnector } from '../../helpers/connect-api.ts';
import { createFakeConnectApi } from '../helpers/fake-connect-api.ts';

const connectYaml = `deployAs:
  - name: punchout
    applicationType: service
    endpoint: /
    configuration:
      standardConfiguration:
        - key: CTP_SESSION_URL
          description: Session API URL
          required: true
        - key: MERCHANT_START_URL
          required: true
      securedConfiguration:
        - key: MERCHANT_INBOUND_API_KEY
          required: true

inheritAs:
  apiClient:
    scopes:
      - manage_sessions
`;

const connector: StagedConnector = {
  id: 'con-1',
  key: 'punchout-tradecentric',
  version: 4,
  isPreviewable: 'true',
  repository: { url: 'git@github.com:acme/repo.git', tag: 'latest' },
};

const settings: DeploymentSettings = {
  projectKey: 'demo',
  deploymentKey: 'punchout',
  region: 'europe-west1.gcp',
  configuration: {
    applicationName: 'punchout',
    standardConfiguration: [{ key: 'MERCHANT_START_URL', value: 'https://shop.test/start' }],
    securedConfiguration: [],
  },
};

const polling = { intervalMs: 0, timeoutMs: 1_000 };

/**
 * Builds a deployment with sensible defaults.
 */
const buildDeployment = (overrides: Partial<Deployment> = {}): Deployment => ({
  id: 'dep-1',
  key: 'punchout',
  version: 7,
  status: 'Deploying',
  applications: [{ applicationName: 'punchout', url: 'https://service.test' }],
  ...overrides,
});

describe('readArguments', () => {
  test('it should read the configuration from punchout/.env by default', () => {
    // Act
    const args = readArguments([]);

    // Assert
    assert.equal(args.envFilePath, join(import.meta.dirname, '..', '..', '..', 'punchout', '.env'));
  });

  test('it should read the configuration from the env file it is given, relative to the working directory', () => {
    // Act
    const args = readArguments(['--env-file', '../punchout/.env.connect']);

    // Assert
    assert.equal(args.envFilePath, resolve(process.cwd(), '../punchout/.env.connect'));
  });

  test('it should read the env file from the first argument without a name', () => {
    // Act
    const args = readArguments(['../punchout/.env.connect']);

    // Assert
    assert.equal(args.envFilePath, resolve(process.cwd(), '../punchout/.env.connect'));
  });

  test('it should prefer --env-file over the argument without a name', () => {
    // Act
    const args = readArguments(['../punchout/.env.one', '--env-file', '../punchout/.env.two']);

    // Assert
    assert.equal(args.envFilePath, resolve(process.cwd(), '../punchout/.env.two'));
  });
});

describe('getConfigurationKeys', () => {
  test('it should list the standard and secured keys of an application', () => {
    // Act
    const keys = getConfigurationKeys(connectYaml, 'punchout');

    // Assert
    assert.deepEqual(keys, {
      standardKeys: ['CTP_SESSION_URL', 'MERCHANT_START_URL'],
      securedKeys: ['MERCHANT_INBOUND_API_KEY'],
    });
  });

  test('it should fail for an application the file does not declare', () => {
    // Act and assert
    assert.throws(() => getConfigurationKeys(connectYaml, 'enabler'), /enabler/);
  });
});

describe('buildApplicationConfiguration', () => {
  test('it should take the declared keys that have a value from the environment', () => {
    // Arrange
    const envValues = {
      CTP_SESSION_URL: 'https://session',
      MERCHANT_START_URL: '',
      MERCHANT_INBOUND_API_KEY: 'k',
      OTHER: 'x',
    };

    // Act
    const configuration = buildApplicationConfiguration(connectYaml, 'punchout', envValues);

    // Assert
    assert.deepEqual(configuration, {
      applicationName: 'punchout',
      standardConfiguration: [{ key: 'CTP_SESSION_URL', value: 'https://session' }],
      securedConfiguration: [{ key: 'MERCHANT_INBOUND_API_KEY', value: 'k' }],
    });
  });
});

describe('installOrRedeploy', () => {
  test('it should install the staged connector when there is no deployment', async () => {
    // Arrange
    const { api, sentRequests } = createFakeConnectApi((request) =>
      request.method === 'GET' ? undefined : buildDeployment(),
    );

    // Act
    await installOrRedeploy(api, connector, settings);

    // Assert
    assert.deepEqual(sentRequests, [
      { method: 'GET', path: '/demo/deployments/key=punchout' },
      {
        method: 'POST',
        path: '/demo/deployments',
        body: {
          key: 'punchout',
          connector: { id: 'con-1', version: 4, staged: true },
          region: 'europe-west1.gcp',
          configurations: [settings.configuration],
        },
      },
    ]);
  });

  test('it should redeploy an existing deployment with the new configuration', async () => {
    // Arrange
    const { api, sentRequests } = createFakeConnectApi(() => buildDeployment({ status: 'Deployed' }));

    // Act
    await installOrRedeploy(api, connector, settings);

    // Assert
    assert.deepEqual(sentRequests[1], {
      method: 'POST',
      path: '/demo/deployments/key=punchout',
      body: {
        version: 7,
        actions: [
          {
            action: 'redeploy',
            updateConnector: true,
            skipScripts: false,
            configurationValues: [settings.configuration],
          },
        ],
      },
    });
  });
});

describe('waitUntilDeployed', () => {
  test('it should poll until the deployment is deployed', async () => {
    // Arrange
    const statuses = ['Deploying', 'Deploying', 'Deployed'];
    const { api, sentRequests } = createFakeConnectApi(() =>
      buildDeployment({ status: statuses.shift() ?? 'Deployed' }),
    );

    // Act
    const deployment = await waitUntilDeployed(api, settings, polling);

    // Assert
    assert.equal(deployment.status, 'Deployed');
    assert.equal(sentRequests.length, 3);
  });

  test('it should fail when the deployment fails', async () => {
    // Arrange
    const statuses = ['Deploying', 'Failed'];
    const { api } = createFakeConnectApi(() => buildDeployment({ status: statuses.shift() ?? 'Failed' }));

    // Act and assert
    await assert.rejects(waitUntilDeployed(api, settings, polling), /failed/);
  });
});
