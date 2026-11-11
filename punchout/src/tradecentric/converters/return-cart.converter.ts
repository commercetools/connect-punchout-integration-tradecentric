import type { PunchoutCart, PunchoutCartLine } from '@core/services/types/punchout.type.js';
import type { ReturnCartItem, ReturnCartRequest } from '@tradecentric/clients/types/return-cart.type.js';

/**
 * Converts the cart transfer into TradeCentric's return cart. The cart cannot be edited from the e-procurement system,
 * so `edit_mode` is always 0. The classification and its scheme are always sent, as null when the transfer has none.
 * The other fields the transfer does not carry are left out.
 *
 * @param transfer the cart, in the connector's types.
 */
export const convertReturnCart = (transfer: PunchoutCart): ReturnCartRequest => ({
  body: {
    total: transfer.total,
    currency: transfer.currency,
    data: {
      edit_mode: 0 as const,
      shipping: transfer.shipping?.price,
      tax: transfer.tax?.price,
    },
    items: transfer.lines.map((line) => convertReturnCartItem(line, transfer)),
  },
});

/**
 * Converts one cart line into a return cart item. The cart id and the id of the line travel as the auxiliary id, so they
 * come back on the purchase order line.
 */
const convertReturnCartItem = (line: PunchoutCartLine, transfer: PunchoutCart): ReturnCartItem => {
  const data = {
    manufacturer: line.manufacturerName,
    manufacturer_id: line.manufacturerPartNumber,
    lead_time: line.leadTimeDays,
    image_url: line.imageUrl,
  };
  const hasData = Object.values(data).some((value) => value !== undefined);

  return {
    quantity: line.quantity,
    supplierid: line.sku,
    supplierauxid: convertToSupplierAuxId(transfer.cartId, line.id),
    description: line.description,
    unitprice: line.unitPrice,
    currency: transfer.currency,
    uom: line.unitOfMeasure,
    classification: line.classification ?? null,
    classdomain: line.classificationScheme ?? null,
    language: line.language,
    data: hasData ? data : undefined,
  };
};

/**
 * The supplier auxiliary id (`supplierauxid`) of a transferred cart line: the cart id and the id of the line, joined
 * with a dot. Two commercetools ids take 73 characters, within the 100 TradeCentric accepts. TradeCentric sends it
 * back as `supplier_aux_id` on the purchase order line, so the purchase order can be traced back to the cart line.
 *
 * @param cartId the commercetools cart id.
 * @param cartLineId the id of the line item or custom line item.
 */
const convertToSupplierAuxId = (cartId: string, cartLineId: string): string => `${cartId}.${cartLineId}`;
