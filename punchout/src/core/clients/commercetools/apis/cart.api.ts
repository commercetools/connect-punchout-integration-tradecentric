import type { Cart } from '@commercetools/platform-sdk';
import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';

/**
 * The carts of the project, as the connector reads them.
 */
export interface CartApi {
  /**
   * The cart with an id.
   *
   * @throws ErrorNotFound when no cart has the id.
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  get(id: string): Promise<Cart>;
}

/**
 * The Cart API on the commercetools platform SDK.
 */
export class DefaultCartApi extends CommercetoolsBaseApi implements CartApi {
  /**
   * Reads a cart by id.
   */
  async get(id: string): Promise<Cart> {
    return this.executeRequest(this.dependencies.root.carts().withId({ ID: id }).get(), { resource: 'cart', id });
  }
}
