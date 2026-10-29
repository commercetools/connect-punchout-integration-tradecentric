import { join } from 'node:path';
import { readEnvFile } from './env-file.ts';

const TOOLS_ENV_PATH = join(import.meta.dirname, '..', '.env');

/**
 * The settings every Connect command needs to reach the API.
 */
export type ConnectSettings = {
  CONNECT_REGION: string;
  CONNECT_PROJECT_KEY: string;
  CONNECT_CLIENT_ID: string;
  CONNECT_CLIENT_SECRET: string;
};

/**
 * Authenticated access to the Connect API. Paths are relative to `https://connect.{region}.commercetools.com`.
 */
export type ConnectApi = {
  get<TResponse>(path: string): Promise<TResponse | undefined>;
  post<TResponse>(path: string, body: unknown): Promise<TResponse>;
  delete<TResponse>(path: string): Promise<TResponse>;
};

/**
 * A staged connector. `isPreviewable` moves from `none` to `pending` and then to `true` or `false`.
 */
export type StagedConnector = {
  id: string;
  key: string;
  version: number;
  isPreviewable: string;
  repository: { url: string; tag: string };
};

/**
 * A deployment of the connector in a project.
 */
export type Deployment = {
  id: string;
  key: string;
  version: number;
  status: string;
  applications?: Array<{ applicationName: string; url?: string }>;
};

/**
 * How often and for how long a command waits for Connect.
 */
export type Polling = { intervalMs: number; timeoutMs: number };

/**
 * Reads the tools' settings from `tools/.env`, overridden by the process environment so CI can pass secrets.
 *
 * @param requiredNames the settings the command needs.
 * @returns the value of every required setting.
 * @throws Error naming every required setting that has no value.
 */
export const readToolsConfig = <TName extends string>(requiredNames: readonly TName[]): Record<TName, string> => {
  const fileValues = readEnvFile(TOOLS_ENV_PATH);
  const config: Partial<Record<TName, string>> = {};
  const missingNames: TName[] = [];

  for (const name of requiredNames) {
    const value = process.env[name] || fileValues[name];

    if (value) {
      config[name] = value;
    } else {
      missingNames.push(name);
    }
  }

  if (missingNames.length > 0) {
    throw new Error(`Missing in tools/.env: ${missingNames.join(', ')}`);
  }

  return config as Record<TName, string>;
};

/**
 * Creates a Connect API client that authenticates with the API client's credentials. The access token is requested
 * on the first call and reused for the rest of the run.
 *
 * @param settings the region and the API client.
 * @returns the client.
 */
export const createConnectApi = (settings: ConnectSettings): ConnectApi => {
  const host = `https://connect.${settings.CONNECT_REGION}.commercetools.com`;
  const getToken = cacheAccessToken(settings);

  return {
    async get<TResponse>(path: string) {
      const response = await sendRequest(`${host}${path}`, await getToken(), 'GET');

      if (response.status === 404) {
        return undefined;
      }

      return readResponse<TResponse>(response, 'GET', path);
    },
    async post<TResponse>(path: string, body: unknown) {
      const response = await sendRequest(`${host}${path}`, await getToken(), 'POST', body);

      return readResponse<TResponse>(response, 'POST', path);
    },
    async delete<TResponse>(path: string) {
      const response = await sendRequest(`${host}${path}`, await getToken(), 'DELETE');

      return readResponse<TResponse>(response, 'DELETE', path);
    },
  };
};

/**
 * Finds the staged connector with that key.
 *
 * @param api the Connect API.
 * @param connectorKey the connector's key.
 * @returns the connector, or undefined when it does not exist.
 */
export const findStagedConnector = (api: ConnectApi, connectorKey: string): Promise<StagedConnector | undefined> =>
  api.get<StagedConnector>(`/connectors/drafts/key=${connectorKey}`);

/**
 * Finds the deployment with that key in the project.
 *
 * @param api the Connect API.
 * @param projectKey the project's key.
 * @param deploymentKey the deployment's key.
 * @returns the deployment, or undefined when it does not exist.
 */
export const findDeployment = (
  api: ConnectApi,
  projectKey: string,
  deploymentKey: string,
): Promise<Deployment | undefined> => api.get<Deployment>(`/${projectKey}/deployments/key=${deploymentKey}`);

/**
 * Prints a deployment's status and the URL of each of its applications.
 *
 * @param deployment the deployment.
 */
export const printDeployment = (deployment: Deployment): void => {
  console.log(`Deployment ${deployment.key}: ${deployment.status}`);

  for (const application of deployment.applications ?? []) {
    console.log(`  ${application.applicationName} -> ${application.url ?? '(no URL yet)'}`);
  }
};

/**
 * Wraps the token request so it runs once per run, on the first call.
 *
 * @param settings the region and the API client.
 * @returns a function that resolves to the access token.
 */
const cacheAccessToken = (settings: ConnectSettings): (() => Promise<string>) => {
  let accessToken: Promise<string> | undefined;

  return () => {
    accessToken ??= requestAccessToken(settings);

    return accessToken;
  };
};

/**
 * Requests an access token with the client credentials grant.
 *
 * @param settings the region and the API client.
 * @returns the access token.
 * @throws Error when the auth server refuses the API client.
 */
const requestAccessToken = async (settings: ConnectSettings): Promise<string> => {
  const credentials = Buffer.from(`${settings.CONNECT_CLIENT_ID}:${settings.CONNECT_CLIENT_SECRET}`).toString('base64');
  const response = await fetch(`https://auth.${settings.CONNECT_REGION}.commercetools.com/oauth/token`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${credentials}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (!response.ok) {
    throw new Error(`The auth server refused the API client (${response.status})`);
  }

  const { access_token } = (await response.json()) as { access_token: string };

  return access_token;
};

/**
 * Sends one request with the access token, and the body as JSON when there is one.
 *
 * @param url the full URL.
 * @param accessToken the bearer token.
 * @param method the HTTP method.
 * @param body the request body, if any.
 * @returns the response, whatever its status.
 */
const sendRequest = (url: string, accessToken: string, method: string, body?: unknown): Promise<Response> => {
  const jsonBody = body === undefined ? {} : { body: JSON.stringify(body) };
  const jsonHeader = body === undefined ? {} : { 'content-type': 'application/json' };

  return fetch(url, { method, headers: { authorization: `Bearer ${accessToken}`, ...jsonHeader }, ...jsonBody });
};

/**
 * Reads the JSON body of a successful response.
 *
 * @param response the response.
 * @param method the request's method, for the error message.
 * @param path the request's path, for the error message.
 * @returns the parsed body.
 * @throws Error with the status and the body when the request failed.
 */
const readResponse = async <TResponse>(response: Response, method: string, path: string): Promise<TResponse> => {
  if (!response.ok) {
    throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`);
  }

  return (await response.json()) as TResponse;
};
