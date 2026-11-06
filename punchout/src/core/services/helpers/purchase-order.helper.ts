import type { Cart, CustomLineItem, LineItem, Money } from '@commercetools/platform-sdk';
import type { PurchaseOrder, PurchaseOrderLine } from '@core/services/types/punchout.type.js';

/**
 * A purchase order line with the line item or custom line item of the original cart its line item id points to. A line
 * whose id is none of the original cart's has neither.
 */
export type MatchedOrderLine = {
  line: PurchaseOrderLine;
  lineItem?: LineItem;
  customLineItem?: CustomLineItem;
};

/**
 * The purchase order line that came from the line item or custom line item of the original cart with the given id, which
 * is the key of the one built from it in the new cart.
 */
export const findOrderLine = (order: PurchaseOrder, lineItemId: string | undefined): PurchaseOrderLine | undefined =>
  lineItemId === undefined ? undefined : order.lineItems.find((line) => line.lineItemId === lineItemId);

/**
 * Whether the net price of one unit of a line item or custom line item, after discounts and before tax, is the
 * expected unit price. Prices are compared in cents.
 */
export const matchLineItemExpectedPrice = (lineItem: LineItem | CustomLineItem, expectedUnitPrice: Money): boolean => {
  const netTotalCents = lineItem.taxedPrice?.totalNet.centAmount ?? lineItem.totalPrice.centAmount;
  const netUnitCents = Math.round(netTotalCents / lineItem.quantity);

  return netUnitCents === expectedUnitPrice.centAmount;
};

/**
 * The purchase order lines that are neither a line item nor a custom line item of the original cart, because they carry
 * no line item id or one the cart does not have.
 *
 * @param order the purchase order.
 * @param originalCart the cart the purchase order comes from.
 */
export const findPurchaseOrderLinesOutsideCart = (order: PurchaseOrder, originalCart: Cart): PurchaseOrderLine[] =>
  matchOrderLines(order, originalCart)
    .filter(({ lineItem, customLineItem }) => !lineItem && !customLineItem)
    .map(({ line }) => line);

/**
 * Matches every purchase order line to the line item or custom line item of the original cart its line item id
 * points to.
 */
export const matchOrderLines = (order: PurchaseOrder, originalCart: Cart): MatchedOrderLine[] =>
  order.lineItems.map((line) => ({
    line,
    lineItem: originalCart.lineItems.find((item) => item.id === line.lineItemId),
    customLineItem: originalCart.customLineItems.find((item) => item.id === line.lineItemId),
  }));
