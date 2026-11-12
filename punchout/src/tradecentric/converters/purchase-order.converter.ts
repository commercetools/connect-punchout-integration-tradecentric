import type { Money } from '@commercetools/platform-sdk';
import { ErrorInvalidInput } from '@core/libs/errors/app.error.js';
import type { Address, PurchaseOrder, PurchaseOrderLine } from '@core/services/types/punchout.type.js';
import type { AddressDto, TradeCentricPurchaseOrderDraft } from '@tradecentric/dtos/purchase-order.dto.js';
import { convertOrderCustomFields } from '@tradecentric/order-custom-type.js';

type TradeCentricPurchaseOrderItem = TradeCentricPurchaseOrderDraft['items'][number];

/**
 * The cart and the cart line a supplier auxiliary id points to.
 */
type CartLineRef = {
  cartId: string;
  cartLineId: string;
};

/**
 * A cart id, a dot and the id of a line of that cart, such as
 * `a1b2c3d4-e5f6-4711-8899-aabbccddeeff.6a1c5f0e-6a38-4b1b-9a39-2d4c5a0b9f11`.
 */
const SUPPLIER_AUX_ID = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(.+)$/;

/**
 * Converts TradeCentric's purchase order into the one core understands. What commercetools has no use for, such as the
 * shared secrets, the mode and the sender and receiver identities, is dropped. The cart the lines come from is the one the first
 * line's supplier auxiliary id carries, and the cart line each one comes from is its own id's. The connector sent
 * those ids in the return cart.
 *
 * @param draft a validated purchase order.
 * @param orderTypeKey the key of the custom type whose field keeps the TradeCentric order id on the cart and the order.
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
export const convertPurchaseOrder = (draft: TradeCentricPurchaseOrderDraft, orderTypeKey: string): PurchaseOrder => {
  const { header, details } = draft;
  const { currency } = details;

  return {
    externalId: String(header.order_request_id),
    poNumber: header.po_order_id,
    custom: convertOrderCustomFields(orderTypeKey, String(header.order_request_id)),
    type: header.po_order_type,
    cartId: getCartId(draft),
    externalSessionId: getExternalSessionId(draft),
    amount: convertMoney(details.total, currency),
    shipping: getShipping(draft),
    tax: getTax(draft),
    shippingAddress: convertAddress(details.ship_to),
    billingAddress: convertAddress(details.bill_to),
    lineItems: draft.items.map((item) => convertPurchaseOrderLine(item, currency)),
  };
};

/**
 * The cart the purchase order comes from, which the `supplier_aux_id` of its first line that has one the connector sent
 * carries. Undefined when no line has it. A line the buyer's company added has none, so the first line is not always
 * the one.
 */
const getCartId = (draft: TradeCentricPurchaseOrderDraft): string | undefined =>
  draft.items
    .map((item) => convertSupplierAuxIdToCartLine(item.supplier_aux_id)?.cartId)
    .find((cartId) => cartId !== undefined);

/**
 * The session the purchase order comes from, which the `session_key` of its first line that has one carries. A purchase
 * order comes from one session, so the lines agree. Undefined when no line has it.
 */
const getExternalSessionId = (draft: TradeCentricPurchaseOrderDraft): string | undefined =>
  draft.items.find((item) => item.session_key !== undefined)?.session_key;

/**
 * The shipping of the purchase order, or undefined when TradeCentric sends none.
 *
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
const getShipping = (draft: TradeCentricPurchaseOrderDraft): Money | undefined => {
  const { shipping, currency } = draft.details;

  if (shipping === undefined) {
    return undefined;
  }

  return convertMoney(shipping, currency);
};

/**
 * The tax of the purchase order, or undefined when TradeCentric sends none.
 *
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
const getTax = (draft: TradeCentricPurchaseOrderDraft): Money | undefined => {
  const { tax, currency } = draft.details;

  if (tax === undefined) {
    return undefined;
  }

  return convertMoney(tax, currency);
};

/**
 * What the `extra_data` of a line carries besides the requested delivery date, kept as it arrived. Undefined when it
 * carries nothing else.
 */
const getLineAdditionalData = (item: TradeCentricPurchaseOrderItem): Record<string, unknown> | undefined => {
  const { requested_delivery_date: _requestedDeliveryDate, ...additionalData } = item.extra_data ?? {};

  return Object.keys(additionalData).length > 0 ? additionalData : undefined;
};

/**
 * Converts one line of a purchase order. The cart line it comes from is the one its `supplier_aux_id`, the id the
 * connector sent in the return cart, carries, if any.
 */
const convertPurchaseOrderLine = (item: TradeCentricPurchaseOrderItem, orderCurrency: string): PurchaseOrderLine => ({
  lineItemId: convertSupplierAuxIdToCartLine(item.supplier_aux_id)?.cartLineId,
  externalLineNumber: item.line_number,
  sku: item.supplier_id,
  quantity: item.quantity,
  unitPrice: item.unitprice === undefined ? undefined : convertMoney(item.unitprice, item.currency ?? orderCurrency),
  requestedDeliveryDate: item.extra_data?.requested_delivery_date,
  comments: item.comments,
  additionalData: getLineAdditionalData(item),
});

/**
 * An amount in a currency's major unit as commercetools money: whole cents, in the currency's own fraction digits.
 *
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
const convertMoney = (amount: number, currencyCode: string): Money => {
  const fractionDigits = getFractionDigits(currencyCode);

  return { centAmount: Math.round(amount * 10 ** fractionDigits), currencyCode };
};

/**
 * The number of digits after the decimal point the currency has, such as 2 for USD and 0 for JPY.
 *
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
const getFractionDigits = (currencyCode: string): number => {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency: currencyCode }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch (error: unknown) {
    throw new ErrorInvalidInput(`'${currencyCode}' is not a currency code`, { cause: error });
  }
};

const convertAddress = (address: AddressDto | undefined): Address | undefined => {
  if (!address) {
    return undefined;
  }

  return {
    id: address.address_id,
    name: address.address_name,
    streets: address.streets,
    city: address.city,
    state: address.state,
    postalCode: address.postalcode,
    country: address.country,
    countryCode: address.country_code,
  };
};

/**
 * The cart id and the cart line id a supplier auxiliary id carries, as the return cart built it. Undefined when the id
 * is not one of those, such as the id of a line the buyer's company added.
 *
 * @param supplierAuxId the id as the purchase order line carries it, if it carries one.
 */
const convertSupplierAuxIdToCartLine = (supplierAuxId: string | undefined): CartLineRef | undefined => {
  if (!supplierAuxId) {
    return undefined;
  }

  const match = SUPPLIER_AUX_ID.exec(supplierAuxId);

  if (!match?.[1] || !match[2]) {
    return undefined;
  }

  return { cartId: match[1], cartLineId: match[2] };
};
