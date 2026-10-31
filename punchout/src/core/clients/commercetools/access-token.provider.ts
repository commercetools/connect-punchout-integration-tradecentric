import { readCommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { ErrorGeneral } from '@core/libs/errors/app.error.js';

export type AccessTokenProviderOptions = {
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
  private readonly now: () => number;
  private readonly options: AccessTokenProviderOptions;

  /**
   * @param options the API client's credentials and where to exchange them.
   */
  constructor(options: AccessTokenProviderOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  /**
   * A valid access token, from the cache or from the auth server.
   *
   * @throws CommercetoolsApiError with the auth server's code, message and status when it refuses the credentials.
   * @throws ErrorGeneral when the auth server cannot be reached.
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
    const { authUrl, clientId, clientSecret, scope } = this.options;
    const body = new URLSearchParams({ grant_type: 'client_credentials', ...(scope ? { scope } : {}) });
    const response = await fetch(`${authUrl.replace(/\/+$/, '')}/oauth/token`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    }).catch((cause: unknown) => {
      throw new ErrorGeneral('The commercetools auth server could not be reached', { cause });
    });

    if (!response.ok) {
      throw await readCommercetoolsApiError(response);
    }

    const json = (await response.json()) as { access_token: string; expires_in: number };

    return { value: json.access_token, expiresAt: this.now() + json.expires_in * 1000 };
  }
}
