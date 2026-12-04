import type { AccessTokenProvider } from '@core/clients/commercetools/access-token.provider.js';
import { getCommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { convertTransportError } from '@core/clients/commercetools/errors/transport-error.js';
import type { Session, SessionDraft, SessionUpdateAction } from '@core/clients/commercetools/types/session.type.js';
import { ErrorNotFound } from '@core/libs/errors/app.error.js';
import { readJson } from '@core/libs/http/read-json.js';

/**
 * The commercetools Session API, as the rest of the connector depends on it.
 */
export interface SessionApi {
  /**
   * Creates a session from a draft.
   */
  create(draft: SessionDraft): Promise<Session>;
  /**
   * Reads a session, whatever its state. Fails with ErrorNotFound when it does not exist.
   */
  get(id: string): Promise<Session>;
  /**
   * Applies update actions to a session. Fails with ErrorNotFound when it does not exist.
   */
  update(id: string, actions: SessionUpdateAction[]): Promise<Session>;
}

export type SessionApiOpts = {
  sessionUrl: string;
  projectKey: string;
  tokens: AccessTokenProvider;
};

/**
 * The default Session API, called over HTTP because the platform SDK does not cover it. Every call carries a bearer
 * token and is retried once with a new token if the current one is refused.
 */
export class DefaultSessionApi implements SessionApi {
  private readonly baseUrl: string;
  private readonly tokens: AccessTokenProvider;

  /**
   * @param opts where the Session API is and how to authenticate against it.
   */
  constructor(opts: SessionApiOpts) {
    this.baseUrl = `${opts.sessionUrl.replace(/\/+$/, '')}/${opts.projectKey}/sessions`;
    this.tokens = opts.tokens;
  }

  /**
   * Creates a session.
   *
   * @param draft the metadata to keep, and optionally the cart and the customer.
   * @throws CommercetoolsApiError with commercetools' code, message and status when the Session API answers an error.
   */
  async create(draft: SessionDraft): Promise<Session> {
    return this.send('POST', this.baseUrl, draft);
  }

  /**
   * Reads a session, whatever its state.
   *
   * @throws ErrorNotFound when no session has that id.
   * @throws CommercetoolsApiError with commercetools' code, message and status when the Session API answers an error.
   */
  async get(id: string): Promise<Session> {
    return this.send('GET', `${this.baseUrl}/${encodeURIComponent(id)}`, undefined, id);
  }

  /**
   * Applies update actions to a session, in order. The Session API takes no version, so the last update wins.
   *
   * @throws ErrorNotFound when no session has that id.
   * @throws CommercetoolsApiError with commercetools' code, message and status when the Session API answers an error.
   */
  async update(id: string, actions: SessionUpdateAction[]): Promise<Session> {
    return this.send('POST', `${this.baseUrl}/${encodeURIComponent(id)}`, { actions }, id);
  }

  /**
   * Sends one call, retrying once with a new token on a 401, and turns failures into application errors.
   */
  private async send(method: string, url: string, body?: unknown, id?: string): Promise<Session> {
    let response = await this.fetchWithToken(method, url, body);

    if (response.status === 401) {
      this.tokens.invalidate();
      response = await this.fetchWithToken(method, url, body);
    }

    if (response.status === 404 && id !== undefined) {
      throw new ErrorNotFound('session', id);
    }

    if (!response.ok) {
      throw await getCommercetoolsApiError(response);
    }

    return readJson<Session>(response, 'commercetools Session API');
  }

  /**
   * One HTTP call with the current token.
   */
  private async fetchWithToken(method: string, url: string, body?: unknown): Promise<Response> {
    const token = await this.tokens.getToken();

    return fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch((error: unknown) => {
      throw convertTransportError(error, 'commercetools Session API');
    });
  }
}
