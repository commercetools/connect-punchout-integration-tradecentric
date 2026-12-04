import { getCommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { convertTransportError } from '@core/clients/commercetools/errors/transport-error.js';
import { readJson } from '@core/libs/http/read-json.js';

export type AccessTokenProviderOpts = {
  authUrl: string;
  clientId: string;
  clientSecret: string;
  /**
   * Space separated scopes. Empty asks for every scope the API client has.
   */
  scope: string;
  now?: () => number;
};

/**
 * How long before its expiry a token stops being handed out.
 */
const EXPIRY_MARGIN_MS = 60_000;

/**
 * Hands out commercetools access tokens obtained with the client credentials grant, reusing each one until a minute
 * before it expires. For the commercetools APIs the platform SDK does not cover, such as the Session API.
 */
export class AccessTokenProvider {
  private token: { value: string; expiresAt: number } | undefined;
  private readonly authUrl: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly scope: string;
  private readonly now: () => number;

  /**
   * @param opts the API client's credentials and where to exchange them.
   */
  constructor(opts: AccessTokenProviderOpts) {
    this.authUrl = opts.authUrl;
    this.clientId = opts.clientId;
    this.clientSecret = opts.clientSecret;
    this.scope = opts.scope;
    this.now = opts.now ?? Date.now;
  }

  /**
   * A valid access token, from the cache or from the auth server.
   *
   * @throws CommercetoolsApiError with the auth server's code, message and status when it refuses the credentials.
   * @throws ErrorGatewayTimeout, ErrorBadGateway or ErrorGeneral when the auth server does not answer.
   * @throws ErrorBadGateway when the auth server answers a body that is not JSON.
   */
  async getToken(): Promise<string> {
    if (this.token && this.now() < this.token.expiresAt - EXPIRY_MARGIN_MS) {
      return this.token.value;
    }

    this.token = await this.requestToken();

    return this.token.value;
  }

  /**
   * Forgets the cached token, so the next call asks for a new one. For a token an API refused.
   */
  invalidate(): void {
    this.token = undefined;
  }

  /**
   * Exchanges the client credentials for a token.
   */
  private async requestToken(): Promise<{ value: string; expiresAt: number }> {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      ...(this.scope ? { scope: this.scope } : {}),
    });
    const response = await fetch(`${this.authUrl.replace(/\/+$/, '')}/oauth/token`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    }).catch((error: unknown) => {
      throw convertTransportError(error, 'commercetools auth server');
    });

    if (!response.ok) {
      throw await getCommercetoolsApiError(response);
    }

    const json = await readJson<{ access_token: string; expires_in: number }>(response, 'commercetools auth server');

    return { value: json.access_token, expiresAt: this.now() + json.expires_in * 1000 };
  }
}
