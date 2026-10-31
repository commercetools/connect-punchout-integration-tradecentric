import type { Cart } from '@commercetools/platform-sdk';
import type { ApiDependencies } from '@core/clients/commercetools/commercetools.client.js';
import { ErrorBadGateway, ErrorNotFound } from '@core/libs/errors/app.error.js';

/**
 * The carts of the project, as the connector reads them.
 */
export interface CartApi {
  /**
   * The cart with an id.
   *
   * @throws ErrorNotFound when no cart has the id.
   * @throws ErrorBadGateway when commercetools fails.
   */
  get(id: string): Promise<Cart>;
}

/**
 * The Cart API on the commercetools platform SDK.
 */
export class DefaultCartApi implements CartApi {
  private readonly dependencies: ApiDependencies;

  /**
   * @param dependencies the platform SDK root, shared with the rest of the client.
   */
  constructor(dependencies: ApiDependencies) {
    this.dependencies = dependencies;
  }

  /**
   * Reads a cart by id.
   */
  async get(id: string): Promise<Cart> {
    try {
      const response = await this.dependencies.root.carts().withId({ ID: id }).get().execute();

      return response.body;
    } catch (cause: unknown) {
      if (isNotFound(cause)) {
        throw new ErrorNotFound('cart', id, { cause });
      }

      throw new ErrorBadGateway('The commercetools Cart API failed', { cause });
    }
  }
}

/**
 * Whether the platform SDK failed because the resource does not exist.
 */
const isNotFound = (cause: unknown): boolean =>
  typeof cause === 'object' && cause !== null && 'statusCode' in cause && cause.statusCode === 404;
