import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  type ConnectorSettings,
  createOrUpdateConnector,
  readArguments,
  requestPreviewBuild,
  waitUntilPreviewable,
} from '../../commands/create-connector.ts';
import type { StagedConnector } from '../../helpers/connect-api.ts';
import { createFakeConnectApi } from '../helpers/fake-connect-api.ts';

const settings: ConnectorSettings = {
  connectorKey: 'punchout-tradecentric',
  repository: { url: 'git@github.com:acme/repo.git', tag: 'v0.2.0' },
  creatorEmail: 'dev@acme.test',
  projectKey: 'demo',
  region: 'europe-west1.gcp',
};

const polling = { intervalMs: 0, timeoutMs: 1_000 };

/**
 * Builds a staged connector with sensible defaults.
 */
const buildConnector = (overrides: Partial<StagedConnector> = {}): StagedConnector => ({
  id: 'con-1',
  key: 'punchout-tradecentric',
  version: 3,
  isPreviewable: 'none',
  repository: { url: 'git@github.com:acme/repo.git', tag: 'v0.1.0' },
  ...overrides,
});

describe('createOrUpdateConnector', () => {
  test('it should create the connector when it does not exist', async () => {
    // Arrange
    const { api, sentRequests } = createFakeConnectApi((request) =>
      request.method === 'GET' ? undefined : buildConnector(),
    );

    // Act
    await createOrUpdateConnector(api, settings);

    // Assert
    assert.deepEqual(sentRequests, [
      { method: 'GET', path: '/connectors/drafts/key=punchout-tradecentric' },
      {
        method: 'POST',
        path: '/connectors/drafts',
        body: {
          key: 'punchout-tradecentric',
          name: 'PunchOut through TradeCentric',
          description: "Connects a merchant's B2B site to TradeCentric for PunchOut",
          creator: { email: 'dev@acme.test' },
          repository: { url: 'git@github.com:acme/repo.git', tag: 'v0.2.0' },
          privateProjects: ['europe-west1.gcp:demo'],
          supportedRegions: ['europe-west1.gcp'],
        },
      },
    ]);
  });

  test('it should point an existing connector at the tag', async () => {
    // Arrange
    const { api, sentRequests } = createFakeConnectApi(() => buildConnector());

    // Act
    await createOrUpdateConnector(api, settings);

    // Assert
    assert.deepEqual(sentRequests[1], {
      method: 'POST',
      path: '/connectors/drafts/key=punchout-tradecentric',
      body: {
        version: 3,
        actions: [{ action: 'setRepository', url: 'git@github.com:acme/repo.git', tag: 'v0.2.0' }],
      },
    });
  });
});

describe('requestPreviewBuild', () => {
  test('it should ask Connect to make the current version previewable', async () => {
    // Arrange
    const { api, sentRequests } = createFakeConnectApi(() => buildConnector({ isPreviewable: 'pending' }));

    // Act
    await requestPreviewBuild(api, buildConnector({ version: 4 }));

    // Assert
    assert.deepEqual(sentRequests, [
      {
        method: 'POST',
        path: '/connectors/drafts/key=punchout-tradecentric',
        body: { version: 4, actions: [{ action: 'updatePreviewable' }] },
      },
    ]);
  });
});

describe('waitUntilPreviewable', () => {
  test('it should poll until the connector is previewable', async () => {
    // Arrange
    const states = ['pending', 'pending', 'true'];
    const { api, sentRequests } = createFakeConnectApi(() =>
      buildConnector({ isPreviewable: states.shift() ?? 'true' }),
    );

    // Act
    const connector = await waitUntilPreviewable(api, 'punchout-tradecentric', polling);

    // Assert
    assert.equal(connector.isPreviewable, 'true');
    assert.equal(sentRequests.length, 3);
  });

  test('it should fail when Connect cannot build the tag', async () => {
    // Arrange
    const { api } = createFakeConnectApi(() => buildConnector({ isPreviewable: 'false' }));

    // Act and assert
    await assert.rejects(waitUntilPreviewable(api, 'punchout-tradecentric', polling), /not previewable/);
  });

  test('it should fail when the build does not finish in time', async () => {
    // Arrange
    const { api } = createFakeConnectApi(() => buildConnector({ isPreviewable: 'pending' }));

    // Act and assert
    await assert.rejects(
      waitUntilPreviewable(api, 'punchout-tradecentric', { intervalMs: 5, timeoutMs: 20 }),
      /still pending/,
    );
  });
});

describe('readArguments', () => {
  test('uses latest when there are no arguments', () => {
    assert.deepEqual(readArguments([]), { tag: 'latest' });
  });

  test('reads the tag from the first argument without a name', () => {
    assert.deepEqual(readArguments(['v0.1.0']), { tag: 'v0.1.0' });
  });

  test('reads the tag from --tag', () => {
    assert.deepEqual(readArguments(['--tag', 'v0.2.0']), { tag: 'v0.2.0' });
  });

  test('prefers --tag over the argument without a name', () => {
    assert.equal(readArguments(['v0.1.0', '--tag', 'v0.2.0']).tag, 'v0.2.0');
  });
});
