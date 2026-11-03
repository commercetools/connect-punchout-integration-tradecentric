import type { Cart, CartDraft, CartUpdateAction } from '@commercetools/platform-sdk';
import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';

/**
 * A cart at a version, as every change to it names it.
 */
export type VersionedCart = {
  id: string;
  version: number;
};

/**
 * The carts of the project, as the connector reads and writes them.
 */
export interface CartApi {
  /**
   * The cart with an id.
   *
   * @throws ErrorNotFound when no cart has the id.
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  get(id: string): Promise<Cart>;

  /**
   * Creates a cart and answers it.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  create(draft: CartDraft): Promise<Cart>;

  /**
   * Applies update actions to a cart at its version and answers the updated cart.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  update(cart: VersionedCart, actions: CartUpdateAction[]): Promise<Cart>;

  /**
   * Deletes a cart at its version.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  delete(cart: VersionedCart): Promise<void>;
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

  /**
   * Posts the draft to the carts endpoint.
   */
  async create(draft: CartDraft): Promise<Cart> {
    return this.executeRequest(this.dependencies.root.carts().post({ body: draft }));
  }

  /**
   * Posts the actions to the cart at its version.
   */
  async update(cart: VersionedCart, actions: CartUpdateAction[]): Promise<Cart> {
    return this.executeRequest(
      this.dependencies.root
        .carts()
        .withId({ ID: cart.id })
        .post({ body: { version: cart.version, actions } }),
    );
  }

  /**
   * Deletes the cart at its version.
   */
  async delete(cart: VersionedCart): Promise<void> {
    await this.executeRequest(
      this.dependencies.root
        .carts()
        .withId({ ID: cart.id })
        .delete({ queryArgs: { version: cart.version } }),
    );
  }
}
