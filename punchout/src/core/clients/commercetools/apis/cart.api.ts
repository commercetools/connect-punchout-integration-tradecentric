import type { Cart, CartDraft, CartUpdateAction } from '@commercetools/platform-sdk';
import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';
import { CommercetoolsApiError } from '@core/clients/commercetools/errors/commercetools-api.error.js';

/**
 * A cart at a version, as every change to it names it.
 */
export type VersionedCart = {
  id: string;
  version: number;
};

/**
 * How a cart update behaves when the cart changed since it was fetched.
 */
export type CartUpdateOptions = {
  /**
   * Read the cart again and apply the actions at its current version when the version is outdated.
   */
  retryOnConflict?: boolean;
};

/**
 * How many times an update is applied again after a version conflict.
 */
const MAX_CONFLICT_RETRIES = 3;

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
   * Applies update actions to a cart at its version and answers the updated cart. When `retryOnConflict` is set and
   * commercetools answers that the version is outdated, the cart is fetched again and the same actions are applied at its
   * current version, a few times. Set it only for actions that do not depend on what the cart held when it was fetched.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error,
   * the conflict included when it persists.
   */
  update(cart: VersionedCart, actions: CartUpdateAction[], options?: CartUpdateOptions): Promise<Cart>;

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
   * Posts the actions to the cart at its version, and again at the current version after a conflict when asked to.
   */
  async update(cart: VersionedCart, actions: CartUpdateAction[], options: CartUpdateOptions = {}): Promise<Cart> {
    let version = cart.version;

    for (let retries = 0; ; retries += 1) {
      try {
        return await this.postActions({ id: cart.id, version }, actions);
      } catch (error: unknown) {
        if (!options.retryOnConflict || !isVersionConflict(error) || retries >= MAX_CONFLICT_RETRIES) {
          throw error;
        }
        version = (await this.get(cart.id)).version;
      }
    }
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

  /**
   * Posts the actions to the cart at the version, once.
   */
  private async postActions(cart: VersionedCart, actions: CartUpdateAction[]): Promise<Cart> {
    return this.executeRequest(
      this.dependencies.root
        .carts()
        .withId({ ID: cart.id })
        .post({ body: { version: cart.version, actions } }),
    );
  }
}

/**
 * Whether commercetools refused an update because the cart is at another version.
 */
const isVersionConflict = (error: unknown): boolean =>
  error instanceof CommercetoolsApiError && error.httpStatus === 409;
