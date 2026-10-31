import type { Cart } from '@commercetools/platform-sdk';

/**
 * The custom field of a transferred cart that sets how many days its purchase order can come after the cart's creation
 * before a changed price refuses it.
 */
const MAX_AGE_FIELD = 'purchaseOrderMaxAgeDays';

/**
 * The number of days the cart's custom field `purchaseOrderMaxAgeDays` gives, so a merchant can set the limit per cart
 * over the connector's default.
 *
 * @param cart the transferred cart, as commercetools returns it.
 * @returns undefined when the cart has no such field or it is not a whole number of at least 1.
 */
export const readPurchaseOrderMaxAgeDays = (cart: Cart): number | undefined => {
  const days = cart.custom?.fields[MAX_AGE_FIELD];

  return typeof days === 'number' && Number.isInteger(days) && days >= 1 ? days : undefined;
};
