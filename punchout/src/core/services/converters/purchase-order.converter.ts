import type {
  BaseAddress,
  Cart,
  CartChangeCustomLineItemMoneyAction,
  CartDraft,
  CartSetLineItemPriceAction,
  CustomFields,
  CustomFieldsDraft,
  CustomLineItem,
  CustomLineItemDraft,
  LineItem,
  LineItemDraft,
  Money,
} from '@commercetools/platform-sdk';
import { matchOrderLines } from '@core/services/helpers/purchase-order.helper.js';
import type {
  Address,
  PurchaseOrder,
  PurchaseOrderFieldMapping,
  PurchaseOrderFieldSource,
  PurchaseOrderLine,
} from '@core/services/types/punchout.type.js';

/**
 * The cart a purchase order becomes. The purchase order gives the currency, the number, the addresses and the lines,
 * by SKU and quantity. The original cart, the one the buyer transferred, gives the customer context: the customer,
 * business unit, store, country, locale and shipping method, and the addresses when the purchase order has none. A line
 * that comes from a line item of the original cart is a line item keyed by that line item's id, and gets its supply
 * channel, distribution channel, inventory mode, external price and custom fields. A line that comes from a custom line
 * item of the original cart is a custom line item, also keyed by its id. Any other line is a line item by SKU, without
 * key.
 *
 * @param order the purchase order, with a SKU on every line.
 * @param originalCart the cart the purchase order comes from.
 * @param custom the custom fields of the cart, which commercetools copies to the order.
 */
export const convertPurchaseOrderCartDraft = (
  order: PurchaseOrder,
  originalCart: Cart,
  custom?: CustomFieldsDraft,
): CartDraft => {
  const matchedLines = matchOrderLines(order, originalCart);
  const shippingMethodId = originalCart.shippingInfo?.shippingMethod?.id;

  return {
    currency: order.amount.currencyCode,
    customerId: originalCart.customerId,
    businessUnit: originalCart.businessUnit
      ? { typeId: 'business-unit', key: originalCart.businessUnit.key }
      : undefined,
    store: originalCart.store ? { typeId: 'store', key: originalCart.store.key } : undefined,
    country: originalCart.country,
    locale: originalCart.locale,
    shippingAddress: order.shippingAddress ? convertAddressDraft(order.shippingAddress) : originalCart.shippingAddress,
    billingAddress: order.billingAddress ? convertAddressDraft(order.billingAddress) : originalCart.billingAddress,
    shippingMethod: shippingMethodId ? { typeId: 'shipping-method', id: shippingMethodId } : undefined,
    lineItems: matchedLines
      .filter(({ customLineItem }) => !customLineItem)
      .map(({ line, lineItem }) => convertLineItemDraft(line, lineItem)),
    customLineItems: matchedLines.flatMap(({ line, customLineItem }) =>
      customLineItem ? [convertCustomLineItemDraft(line, customLineItem)] : [],
    ),
    purchaseOrderNumber: order.poNumber,
    custom,
    origin: 'Merchant',
  };
};

/**
 * The action that sets a unit price on a line item as an external price, in the currency of the line item.
 */
export const convertExternalPriceAction = (lineItem: LineItem, unitPrice: Money): CartSetLineItemPriceAction => {
  const { currencyCode, fractionDigits } = lineItem.totalPrice;

  return {
    action: 'setLineItemPrice',
    lineItemId: lineItem.id,
    externalPrice: {
      type: 'centPrecision',
      currencyCode,
      centAmount: unitPrice.centAmount,
      fractionDigits,
    },
  };
};

/**
 * The action that sets a unit price on a custom line item, in the currency of the custom line item.
 */
export const convertCustomLineItemMoneyAction = (
  customLineItem: CustomLineItem,
  unitPrice: Money,
): CartChangeCustomLineItemMoneyAction => {
  const { currencyCode, fractionDigits } = customLineItem.totalPrice;

  return {
    action: 'changeCustomLineItemMoney',
    customLineItemId: customLineItem.id,
    money: {
      type: 'centPrecision',
      currencyCode,
      centAmount: unitPrice.centAmount,
      fractionDigits,
    },
  };
};

/**
 * The line item draft of a purchase order line. What the line item of the original cart had that decides stock and
 * price carries over: its supply and distribution channels, inventory mode, external price and custom fields.
 */
const convertLineItemDraft = (line: PurchaseOrderLine, original?: LineItem): LineItemDraft => ({
  key: original?.id,
  sku: line.sku,
  quantity: line.quantity,
  ...(original && {
    supplyChannel: original.supplyChannel && {
      typeId: 'channel',
      id: original.supplyChannel.id,
    },
    distributionChannel: original.distributionChannel && {
      typeId: 'channel',
      id: original.distributionChannel.id,
    },
    inventoryMode: original.inventoryMode,
    externalPrice: original.priceMode === 'ExternalPrice' ? original.price.value : undefined,
    custom: convertCustomFieldsDraft(original.custom),
  }),
});

/**
 * The custom line item draft of a purchase order line that comes from a custom line item of the original cart. The
 * purchase order gives the quantity and the unit price, if it has one.
 */
const convertCustomLineItemDraft = (line: PurchaseOrderLine, original: CustomLineItem): CustomLineItemDraft => ({
  key: original.id,
  name: original.name,
  slug: original.slug,
  quantity: line.quantity,
  money: line.unitPrice ?? original.money,
  taxCategory: original.taxCategory && {
    typeId: 'tax-category',
    id: original.taxCategory.id,
  },
  custom: convertCustomFieldsDraft(original.custom),
});

/**
 * The custom fields a purchase order gives its cart, so the order keeps them: each attribute the mapping names, copied
 * to its field of the custom type. An attribute the purchase order lacks is left out.
 *
 * @param order the purchase order.
 * @param typeKey the key of the custom type that has the fields.
 * @param mapping the custom field each purchase order attribute is copied to.
 * @returns undefined when the mapping copies nothing.
 */
export const convertPurchaseOrderCustomFields = (
  order: PurchaseOrder,
  typeKey: string | undefined,
  mapping: PurchaseOrderFieldMapping,
): CustomFieldsDraft | undefined => {
  if (!typeKey) {
    return undefined;
  }

  const fields: Record<string, string> = {};

  for (const [source, field] of Object.entries(mapping) as [PurchaseOrderFieldSource, string][]) {
    const value = order[source];

    if (value !== undefined) {
      fields[field] = value;
    }
  }

  return Object.keys(fields).length > 0 ? { type: { typeId: 'type', key: typeKey }, fields } : undefined;
};

/**
 * The custom fields of a resource as a draft of the same ones, or none when it has no custom fields.
 */
const convertCustomFieldsDraft = (custom?: CustomFields): CustomFieldsDraft | undefined =>
  custom && {
    type: { typeId: 'type', id: custom.type.id },
    fields: custom.fields,
  };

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
