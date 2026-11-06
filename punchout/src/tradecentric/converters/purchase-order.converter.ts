import type { Money } from '@commercetools/platform-sdk';
import { ErrorInvalidInput } from '@core/libs/errors/app.error.js';
import type {
  Address,
  PurchaseOrder,
  PurchaseOrderCharge,
  PurchaseOrderLine,
} from '@core/services/types/punchout.type.js';
import type { AddressDto, TradeCentricPurchaseOrderDraft } from '@tradecentric/dtos/purchase-order.dto.js';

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
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
export const convertPurchaseOrder = (draft: TradeCentricPurchaseOrderDraft): PurchaseOrder => {
  const { header, details } = draft;
  const { currency } = details;

  return {
    externalId: String(header.order_request_id),
    poNumber: header.po_order_id,
    type: header.po_order_type,
    cartId: getCartId(draft),
    amount: convertMoney(details.total, currency),
    shipping: getShipping(draft),
    tax: getTax(draft),
    shippingAddress: convertAddress(details.ship_to),
    billingAddress: convertAddress(details.bill_to),
    lineItems: draft.items.map((item) => convertPurchaseOrderLine(item, currency)),
  };
};

/**
 * The cart the purchase order comes from, which the `supplier_aux_id` of its first line carries. Undefined when that
 * line has none, or one the connector did not send.
 */
const getCartId = (draft: TradeCentricPurchaseOrderDraft): string | undefined =>
  convertSupplierAuxIdToCartLine(draft.items[0]?.supplier_aux_id)?.cartId;

/**
 * The shipping of the purchase order, or undefined when TradeCentric sends none.
 *
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
const getShipping = (draft: TradeCentricPurchaseOrderDraft): PurchaseOrderCharge | undefined => {
  const { shipping, currency } = draft.details;

  if (shipping === undefined) {
    return undefined;
  }

  return { price: convertMoney(shipping, currency) };
};

/**
 * The tax of the purchase order, or undefined when TradeCentric sends none.
 *
 * @throws ErrorInvalidInput when the currency is not a currency code.
 */
const getTax = (draft: TradeCentricPurchaseOrderDraft): PurchaseOrderCharge | undefined => {
  const { tax, currency } = draft.details;

  if (tax === undefined) {
    return undefined;
  }

  return { price: convertMoney(tax, currency) };
};

/**
 * Converts one line of a purchase order. The cart line it comes from is the one its `supplier_aux_id`, the id the
 * connector sent in the return cart, carries, if any.
 */
const convertPurchaseOrderLine = (item: TradeCentricPurchaseOrderItem, orderCurrency: string): PurchaseOrderLine => ({
  lineItemId: convertSupplierAuxIdToCartLine(item.supplier_aux_id)?.cartLineId,
  externalLineNumber: item.line_number,
  quantity: item.quantity,
  unitPrice: item.unitprice === undefined ? undefined : convertMoney(item.unitprice, item.currency ?? orderCurrency),
  externalSessionId: item.session_key,
  requestedDeliveryDate: item.extra_data?.requested_delivery_date,
  comments: item.comments,
  product: { sku: item.supplier_id, description: item.description, unitOfMeasure: item.uom },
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
