import type { Order } from '@commercetools/platform-sdk';
import type { VersionedCart } from '@core/clients/commercetools/apis/cart.api.js';
import { convertCommercetoolsError } from '@core/clients/commercetools/apis/commercetools-error.js';
import { quotePredicateText } from '@core/clients/commercetools/apis/query-predicate.js';
import type { ApiDependencies } from '@core/clients/commercetools/commercetools.client.js';
import { ErrorBadGateway } from '@core/libs/errors/app.error.js';

/**
 * The orders of the project, as the connector reads and creates them.
 */
export interface OrderApi {
  /**
   * The order with a purchase order number, or undefined when there is none.
   *
   * @throws ErrorBadGateway when commercetools fails.
   */
  findByPurchaseOrderNumber(purchaseOrderNumber: string): Promise<Order | undefined>;

  /**
   * Creates an order from a cart at its version, with an order number when one is given.
   *
   * @throws ErrorInvalidOperation with commercetools' message when commercetools refuses the cart.
   * @throws ErrorBadGateway when commercetools fails.
   */
  createFromCart(cart: VersionedCart, orderNumber?: string): Promise<Order>;
}

/**
 * The Order API on the commercetools platform SDK.
 */
export class DefaultOrderApi implements OrderApi {
  /**
   * @param dependencies the platform SDK root, shared with the rest of the client.
   */
  constructor(private readonly dependencies: ApiDependencies) {}

  /**
   * Queries the orders by `purchaseOrderNumber`, with the number quoted so it cannot change the predicate.
   */
  async findByPurchaseOrderNumber(purchaseOrderNumber: string): Promise<Order | undefined> {
    const response = await this.dependencies.root
      .orders()
      .get({ queryArgs: { where: `purchaseOrderNumber=${quotePredicateText(purchaseOrderNumber)}`, limit: 1 } })
      .execute()
      .catch((cause: unknown) => {
        throw new ErrorBadGateway('The commercetools Order API failed', { cause });
      });

    return response.body.results[0];
  }

  /**
   * Posts an order from cart draft to the orders endpoint.
   */
  async createFromCart(cart: VersionedCart, orderNumber?: string): Promise<Order> {
    const response = await this.dependencies.root
      .orders()
      .post({
        body: {
          cart: { typeId: 'cart', id: cart.id },
          version: cart.version,
          ...(orderNumber ? { orderNumber } : {}),
        },
      })
      .execute()
      .catch((cause: unknown) => {
        throw convertCommercetoolsError(cause, 'The commercetools Order API failed');
      });

    return response.body;
  }
}
