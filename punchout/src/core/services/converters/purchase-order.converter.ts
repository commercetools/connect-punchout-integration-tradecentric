import type { BaseAddress, Cart, CartDraft, CartSetLineItemPriceAction, LineItem } from '@commercetools/platform-sdk';
import { convertExternalLineIdToCartLine } from '@core/services/converters/external-line-id.converter.js';
import type { Address, PurchaseOrder } from '@core/services/types/punchout.type.js';

/**
 * The cart a purchase order becomes. The purchase order gives the currency, the number, the addresses and the lines,
 * by SKU and quantity. The original cart, the one the buyer transferred, gives the customer context: the customer,
 * business unit, store, country, locale and shipping method, and the addresses when the purchase order has none. Each
 * line item is keyed by the position of its purchase order line, so the two can be matched afterwards.
 *
 * @param order the purchase order, with a SKU on every line.
 * @param originalCart the cart the purchase order comes from.
 */
export const convertPurchaseOrderCartDraft = (order: PurchaseOrder, originalCart: Cart): CartDraft => {
  const shippingMethodId = originalCart.shippingInfo?.shippingMethod?.id;

  return {
    currency: order.currency,
    customerId: originalCart.customerId,
    businessUnit: originalCart.businessUnit
      ? { typeId: 'business-unit', key: originalCart.businessUnit.key }
      : undefined,
    store: originalCart.store ? { typeId: 'store', key: originalCart.store.key } : undefined,
    country: originalCart.country,
    locale: originalCart.locale,
    shippingAddress: order.shipTo ? convertAddressDraft(order.shipTo) : originalCart.shippingAddress,
    billingAddress: order.billTo ? convertAddressDraft(order.billTo) : originalCart.billingAddress,
    shippingMethod: shippingMethodId ? { typeId: 'shipping-method', id: shippingMethodId } : undefined,
    lineItems: order.lines.map((line, index) => ({ key: lineItemKey(index), sku: line.sku, quantity: line.quantity })),
    purchaseOrderNumber: order.poNumber,
    origin: 'Merchant',
  };
};

/**
 * The actions that give every line item the unit price of its purchase order line, as an external price, when its net
 * unit price differs. Prices are compared in cents, in the fraction digits of the line's currency.
 *
 * @param cart the cart `convertPurchaseOrderCartDraft` built, as commercetools priced it.
 * @param order the purchase order the cart was built from.
 */
export const convertExternalPriceActions = (cart: Cart, order: PurchaseOrder): CartSetLineItemPriceAction[] =>
  order.lines.flatMap((line, index) => {
    const lineItem = cart.lineItems.find((item) => item.key === lineItemKey(index));

    if (!lineItem || line.unitPrice === undefined) {
      return [];
    }

    return convertExternalPriceAction(lineItem, line.unitPrice);
  });

/**
 * The action that sets the purchase order's unit price on a line item, or none when the line item already has it.
 */
const convertExternalPriceAction = (lineItem: LineItem, unitPrice: number): CartSetLineItemPriceAction[] => {
  const { currencyCode, fractionDigits } = lineItem.totalPrice;
  const netTotalCents = lineItem.taxedPrice?.totalNet.centAmount ?? lineItem.totalPrice.centAmount;

  const netUnitCents = Math.round(netTotalCents / lineItem.quantity);
  const orderUnitCents = Math.round(unitPrice * 10 ** fractionDigits);

  if (netUnitCents === orderUnitCents) {
    return [];
  }

  return [
    {
      action: 'setLineItemPrice',
      lineItemId: lineItem.id,
      externalPrice: { type: 'centPrecision', currencyCode, centAmount: orderUnitCents, fractionDigits },
    },
  ];
};

/**
 * The SKUs of the purchase order lines whose unit price has changed since the cart was transferred. A unit price is the
 * price of the product before tax and discounts, so it is the line item's price, not what its total works out to. The
 * line of the transferred cart comes from the line id the purchase order line carries, and lines without one, or whose
 * line id is not one of a line item, are left out because there is nothing to compare them with.
 *
 * @param originalCart the cart the buyer transferred.
 * @param cart the cart `convertPurchaseOrderCartDraft` built, as commercetools priced it now.
 * @param order the purchase order the cart was built from.
 */
export const findChangedPriceSkus = (originalCart: Cart, cart: Cart, order: PurchaseOrder): string[] =>
  order.lines.flatMap((line, index) => {
    const cartLine = line.lineId ? convertExternalLineIdToCartLine(line.lineId) : undefined;
    const originalLineItem = cartLine ? originalCart.lineItems[cartLine.lineNumber - 1] : undefined;
    const lineItem = cart.lineItems.find((item) => item.key === lineItemKey(index));

    if (!originalLineItem || !lineItem) {
      return [];
    }

    const { centAmount, currencyCode } = originalLineItem.price.value;
    const unchanged =
      lineItem.price.value.centAmount === centAmount && lineItem.price.value.currencyCode === currencyCode;

    return unchanged ? [] : [line.sku ?? lineItem.variant.sku ?? lineItem.productId];
  });

/**
 * The key of the line item built from the purchase order line at a position.
 */
const lineItemKey = (index: number): string => `line-${index + 1}`;

/**
 * A purchase order address as a commercetools address. The address name, usually the site or the company, becomes the
 * company, and the buyer's id of the address its external id.
 */
const convertAddressDraft = (address: Address): BaseAddress => ({
  externalId: address.id,
  company: address.name,
  streetName: address.streets,
  city: address.city,
  state: address.state,
  postalCode: address.postalCode,
  country: address.countryCode,
});
