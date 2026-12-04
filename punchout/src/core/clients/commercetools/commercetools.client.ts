import { randomUUID } from 'node:crypto';
import { type ByProjectKeyRequestBuilder, createApiBuilderFromCtpClient } from '@commercetools/platform-sdk';
import { ClientBuilder, type Middleware, type RetryMiddlewareOptions } from '@commercetools/ts-client';
import { AccessTokenProvider } from '@core/clients/commercetools/access-token.provider.js';
import { type CartApi, DefaultCartApi } from '@core/clients/commercetools/apis/cart.api.js';
import { type CustomTypeApi, DefaultCustomTypeApi } from '@core/clients/commercetools/apis/custom-type.api.js';
import { type CustomerApi, DefaultCustomerApi } from '@core/clients/commercetools/apis/customer.api.js';
import { DefaultOrderApi, type OrderApi } from '@core/clients/commercetools/apis/order.api.js';
import { DefaultSessionApi, type SessionApi } from '@core/clients/commercetools/apis/session.api.js';

/**
 * What a resource API is built from, so a replacement can reuse the client's token and hosts.
 */
export type ApiDependencies = {
  root: ByProjectKeyRequestBuilder;
  tokens: AccessTokenProvider;
  projectKey: string;
  sessionUrl: string;
};

/**
 * A factory per resource API. Each one replaces the default implementation of that API.
 */
export type ApiFactories = {
  session?: (dependencies: ApiDependencies) => SessionApi;
  customer?: (dependencies: ApiDependencies) => CustomerApi;
  cart?: (dependencies: ApiDependencies) => CartApi;
  order?: (dependencies: ApiDependencies) => OrderApi;
  customType?: (dependencies: ApiDependencies) => CustomTypeApi;
};

export type CommercetoolsClientOpts = {
  projectKey: string;
  clientId: string;
  clientSecret: string;
  /**
   * Space separated scopes. Empty asks for every scope the API client has.
   */
  scope: string;
  authUrl: string;
  apiUrl: string;
  sessionUrl: string;
  /**
   * The correlation id of the request being served, if any. A new one is generated otherwise.
   */
  correlationId: () => string | undefined;
  /**
   * Retry policy of the project API. Retries 503s with the SDK defaults when left out.
   */
  retry?: RetryMiddlewareOptions;
  /**
   * Run on every project API call, after authentication and before the HTTP call.
   */
  middlewares?: Middleware[];
  /**
   * Replacements for the default resource APIs.
   */
  apis?: ApiFactories;
};

/**
 * Every commercetools API the connector calls, configured from outside. Resource APIs are built on first use, from the
 * factory in `apis` or the default; `root` is the platform SDK itself, for anything no resource API covers.
 * The project API and the Session API share one access token.
 */
export class CommercetoolsClient {
  readonly root: ByProjectKeyRequestBuilder;
  private readonly dependencies: ApiDependencies;
  private sessionApi: SessionApi | undefined;
  private customerApi: CustomerApi | undefined;
  private cartApi: CartApi | undefined;
  private orderApi: OrderApi | undefined;
  private customTypeApi: CustomTypeApi | undefined;
  private readonly apis: ApiFactories | undefined;

  /**
   * @param opts credentials, hosts and the extension points of the client.
   */
  constructor(opts: CommercetoolsClientOpts) {
    this.apis = opts.apis;
    const tokens = new AccessTokenProvider({
      authUrl: opts.authUrl,
      clientId: opts.clientId,
      clientSecret: opts.clientSecret,
      scope: opts.scope,
    });
    this.root = createRoot(opts, tokens);
    this.dependencies = { root: this.root, tokens, projectKey: opts.projectKey, sessionUrl: opts.sessionUrl };
  }

  /**
   * The Session API.
   */
  get session(): SessionApi {
    this.sessionApi ??= this.apis?.session?.(this.dependencies) ?? new DefaultSessionApi(this.dependencies);

    return this.sessionApi;
  }

  /**
   * The Customer API.
   */
  get customer(): CustomerApi {
    this.customerApi ??= this.apis?.customer?.(this.dependencies) ?? new DefaultCustomerApi(this.dependencies);

    return this.customerApi;
  }

  /**
   * The Cart API.
   */
  get cart(): CartApi {
    this.cartApi ??= this.apis?.cart?.(this.dependencies) ?? new DefaultCartApi(this.dependencies);

    return this.cartApi;
  }

  /**
   * The Order API.
   */
  get order(): OrderApi {
    this.orderApi ??= this.apis?.order?.(this.dependencies) ?? new DefaultOrderApi(this.dependencies);

    return this.orderApi;
  }

  /**
   * The Custom Type API.
   */
  get customType(): CustomTypeApi {
    this.customTypeApi ??= this.apis?.customType?.(this.dependencies) ?? new DefaultCustomTypeApi(this.dependencies);

    return this.customTypeApi;
  }
}

/**
 * A middleware that authenticates every call with the shared token and renews it once if the API refuses it.
 */
const authMiddleware =
  (tokens: AccessTokenProvider): Middleware =>
  (next) =>
  async (request) => {
    const withToken = async () =>
      next({ ...request, headers: { ...request.headers, Authorization: `Bearer ${await tokens.getToken()}` } });
    const response = await withToken();

    if (response.statusCode !== 401) {
      return response;
    }

    tokens.invalidate();

    return withToken();
  };

/**
 * Builds the platform SDK root on the shared token, the correlation id and the caller's middlewares. The SDK errors
 * leave the request out, since its URI and body can carry buyer data, such as an email in a query predicate or the
 * addresses of a cart draft.
 */
const createRoot = (opts: CommercetoolsClientOpts, tokens: AccessTokenProvider): ByProjectKeyRequestBuilder => {
  const builder = new ClientBuilder()
    .withMiddleware(authMiddleware(tokens))
    .withCorrelationIdMiddleware({ generate: () => opts.correlationId() ?? randomUUID() });
  for (const middleware of opts.middlewares ?? []) {
    builder.withMiddleware(middleware);
  }

  const client = builder
    .withHttpMiddleware({
      host: opts.apiUrl,
      httpClient: fetch,
      enableRetry: true,
      maskSensitiveHeaderData: true,
      includeRequestInErrorResponse: false,
      ...(opts.retry ? { retryConfig: opts.retry } : {}),
    })
    .build();
  return createApiBuilderFromCtpClient(client).withProjectKey({ projectKey: opts.projectKey });
};
