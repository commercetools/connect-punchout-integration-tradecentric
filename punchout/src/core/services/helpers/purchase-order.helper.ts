import type { Cart, CustomLineItem, LineItem, Money } from '@commercetools/platform-sdk';
import {
  type PurchaseOrder,
  type PurchaseOrderIssue,
  PurchaseOrderIssueCode,
  type PurchaseOrderLine,
} from '@core/services/types/punchout.type.js';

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
 * The line items and custom line items of the new cart whose net unit price is not the one of their purchase order
 * line, each with the purchase order's unit price.
 */
export type PriceMismatches = {
  lineItems: Map<LineItem, Money>;
  customLineItems: Map<CustomLineItem, Money>;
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

/**
 * The line items and custom line items of the new cart whose net unit price is not the unit price of their purchase
 * order line. A purchase order line without a unit price matches any price.
 *
 * @param order the purchase order.
 * @param cart the new cart, whose lines are keyed by the id of the original cart line they come from.
 */
export const findPriceMismatches = (order: PurchaseOrder, cart: Cart): PriceMismatches => {
  const lineItems = new Map<LineItem, Money>();
  const customLineItems = new Map<CustomLineItem, Money>();

  for (const lineItem of cart.lineItems) {
    const unitPrice = findOrderLine(order, lineItem.key)?.unitPrice;

    if (unitPrice && !matchLineItemExpectedPrice(lineItem, unitPrice)) {
      lineItems.set(lineItem, unitPrice);
    }
  }

  for (const customLineItem of cart.customLineItems) {
    const unitPrice = findOrderLine(order, customLineItem.key)?.unitPrice;

    if (unitPrice && !matchLineItemExpectedPrice(customLineItem, unitPrice)) {
      customLineItems.set(customLineItem, unitPrice);
    }
  }

  return { lineItems, customLineItems };
};

/**
 * Every issue the connector finds with a purchase order and the new cart built from it, in a fixed order.
 *
 * @param order the purchase order.
 * @param originalCart the cart the purchase order comes from.
 * @param cart the new cart built from the purchase order, before its prices are adjusted.
 * @returns an empty list when there is none.
 */
export const detectPurchaseOrderIssues = (order: PurchaseOrder, originalCart: Cart, cart: Cart): PurchaseOrderIssue[] =>
  [
    detectLineItemPriceMismatch(order, cart),
    detectLineItemQuantityMismatch(order, originalCart),
    detectLineItemRemoved(order, originalCart),
    detectLineItemAdded(order, originalCart),
    detectMissingShippingAddress(cart),
    detectMissingShippingMethod(cart),
  ].filter((issue) => issue !== undefined);

/**
 * The lines whose purchase order unit price is not the one commercetools gives them in the new cart, named by the id of
 * the original cart line they come from. A line the original cart does not have has no key in the new cart, so it has
 * no price to compare.
 *
 * @param order the purchase order.
 * @param cart the new cart, before its prices are adjusted.
 * @returns undefined when every price matches.
 */
export const detectLineItemPriceMismatch = (order: PurchaseOrder, cart: Cart): PurchaseOrderIssue | undefined => {
  const { lineItems, customLineItems } = findPriceMismatches(order, cart);
  const lineItemIds = [...lineItems.keys(), ...customLineItems.keys()].flatMap(({ key }) => (key ? [key] : []));

  return lineItemIds.length > 0 ? { code: PurchaseOrderIssueCode.LineItemPriceMismatch, lineItemIds } : undefined;
};

/**
 * The lines of the original cart the purchase order keeps with another quantity. The quantities of the purchase order
 * lines that come from the same cart line add up. A line the purchase order removed or added is not one.
 *
 * @param order the purchase order.
 * @param originalCart the cart the purchase order comes from.
 * @returns undefined when every line the purchase order keeps has its quantity.
 */
export const detectLineItemQuantityMismatch = (
  order: PurchaseOrder,
  originalCart: Cart,
): PurchaseOrderIssue | undefined => {
  const orderedQuantities = sumOrderedQuantities(order);

  const lineItemIds = getOriginalCartLines(originalCart)
    .filter(({ id, quantity }) => orderedQuantities.has(id) && orderedQuantities.get(id) !== quantity)
    .map(({ id }) => id);

  return lineItemIds.length > 0 ? { code: PurchaseOrderIssueCode.LineItemQuantityMismatch, lineItemIds } : undefined;
};

/**
 * The lines of the original cart the purchase order has no line for.
 *
 * @param order the purchase order.
 * @param originalCart the cart the purchase order comes from.
 * @returns undefined when every line of the original cart has a purchase order line.
 */
export const detectLineItemRemoved = (order: PurchaseOrder, originalCart: Cart): PurchaseOrderIssue | undefined => {
  const orderedQuantities = sumOrderedQuantities(order);

  const lineItemIds = getOriginalCartLines(originalCart)
    .filter(({ id }) => !orderedQuantities.has(id))
    .map(({ id }) => id);

  return lineItemIds.length > 0 ? { code: PurchaseOrderIssueCode.LineItemRemoved, lineItemIds } : undefined;
};

/**
 * The purchase order lines that are no line of the original cart, named by their line number.
 *
 * @param order the purchase order.
 * @param originalCart the cart the purchase order comes from.
 * @returns undefined when every purchase order line comes from the original cart.
 */
export const detectLineItemAdded = (order: PurchaseOrder, originalCart: Cart): PurchaseOrderIssue | undefined => {
  const externalLineNumbers = findPurchaseOrderLinesOutsideCart(order, originalCart).map(
    ({ externalLineNumber }) => externalLineNumber,
  );

  return externalLineNumbers.length > 0
    ? { code: PurchaseOrderIssueCode.LineItemAdded, externalLineNumbers }
    : undefined;
};

/**
 * Whether the new cart has no shipping address, which it takes from the purchase order or else the original cart.
 *
 * @returns undefined when it has one.
 */
export const detectMissingShippingAddress = (cart: Cart): PurchaseOrderIssue | undefined =>
  cart.shippingAddress ? undefined : { code: PurchaseOrderIssueCode.MissingShippingAddress };

/**
 * Whether the new cart has no shipping method, which it takes from the original cart.
 *
 * @returns undefined when it has one.
 */
export const detectMissingShippingMethod = (cart: Cart): PurchaseOrderIssue | undefined =>
  cart.shippingInfo?.shippingMethod ? undefined : { code: PurchaseOrderIssueCode.MissingShippingMethod };

/**
 * The line items and custom line items of the original cart.
 */
const getOriginalCartLines = (originalCart: Cart): Array<LineItem | CustomLineItem> => [
  ...originalCart.lineItems,
  ...originalCart.customLineItems,
];

/**
 * The quantity the purchase order orders from each line of the original cart it keeps, added up when several purchase
 * order lines come from the same one. A cart line the purchase order does not have is not in it.
 */
const sumOrderedQuantities = (order: PurchaseOrder): Map<string, number> => {
  const quantities = new Map<string, number>();

  for (const line of order.lineItems) {
    if (line.lineItemId !== undefined) {
      quantities.set(line.lineItemId, (quantities.get(line.lineItemId) ?? 0) + line.quantity);
    }
  }

  return quantities;
};
