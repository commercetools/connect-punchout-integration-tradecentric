import type { Order } from '@commercetools/platform-sdk';
import type { VersionedCart } from '@core/clients/commercetools/apis/cart.api.js';
import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';
import { quotePredicateText } from '@core/clients/commercetools/apis/query-predicate.js';

/**
 * The orders of the project, as the connector reads and creates them.
 */
export interface OrderApi {
  /**
   * The order with a purchase order number, or undefined when there is none.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  findByPurchaseOrderNumber(purchaseOrderNumber: string): Promise<Order | undefined>;

  /**
   * Creates an order from a cart at its version, with an order number when one is given.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  createFromCart(cart: VersionedCart, orderNumber?: string): Promise<Order>;
}

/**
 * The Order API on the commercetools platform SDK.
 */
export class DefaultOrderApi extends CommercetoolsBaseApi implements OrderApi {
  /**
   * Queries the orders by `purchaseOrderNumber`, with the number quoted so it cannot change the predicate.
   */
  async findByPurchaseOrderNumber(purchaseOrderNumber: string): Promise<Order | undefined> {
    const page = await this.executeRequest(
      this.dependencies.root
        .orders()
        .get({ queryArgs: { where: `purchaseOrderNumber=${quotePredicateText(purchaseOrderNumber)}`, limit: 1 } }),
    );

    return page.results[0];
  }

  /**
   * Posts an order from cart draft to the orders endpoint.
   */
  async createFromCart(cart: VersionedCart, orderNumber?: string): Promise<Order> {
    return this.executeRequest(
      this.dependencies.root.orders().post({
        body: {
          cart: { typeId: 'cart', id: cart.id },
          version: cart.version,
          ...(orderNumber ? { orderNumber } : {}),
        },
      }),
    );
  }
}
