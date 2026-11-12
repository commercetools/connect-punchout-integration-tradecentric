import type { Cart } from '@commercetools/platform-sdk';
import type { OrderHookRequest, PurchaseOrder, PurchaseOrderIssue } from '@core/services/types/punchout.type.js';

/**
 * The request the order hook of the merchant receives. It names the carts by id, as the merchant reads them from
 * commercetools with its own API client.
 *
 * @param originalCart the cart the purchase order comes from.
 * @param cart the new cart built from the purchase order, with its prices.
 * @param issues what the connector detected, empty when it detected nothing.
 * @param order the purchase order.
 */
export const convertOrderHookRequest = (
  originalCart: Cart,
  cart: Cart,
  issues: PurchaseOrderIssue[],
  order: PurchaseOrder,
): OrderHookRequest => ({
  originalCartId: originalCart.id,
  cartId: cart.id,
  issues,
  purchaseOrder: order,
});
