import type { CartTransfer, CartTransferLine } from '@core/services/types/punchout.type.js';
import type { ReturnCartItem, ReturnCartRequest } from '@tradecentric/clients/types/return-cart.type.js';

/**
 * Converts the cart transfer into TradeCentric's return cart. The cart cannot be edited from the e-procurement system,
 * so `edit_mode` is always 0. Fields the transfer does not carry are left out.
 *
 * @param transfer the cart, in the connector's types.
 */
export const convertReturnCart = (transfer: CartTransfer): ReturnCartRequest => ({
  body: {
    total: transfer.total,
    currency: transfer.currency,
    data: withoutUndefined({
      edit_mode: 0 as const,
      shipping: transfer.shipping,
      shipping_description: transfer.shippingDescription,
      tax: transfer.tax,
      tax_description: transfer.taxDescription,
    }),
    items: transfer.lines.map((line) => convertReturnCartItem(line, transfer.currency)),
  },
});

/**
 * Converts one cart line into a return cart item. The external line id travels as the auxiliary id, so it comes back
 * on the purchase order line.
 */
const convertReturnCartItem = (line: CartTransferLine, currency: string): ReturnCartItem => {
  const data = withoutUndefined({
    manufacturer: line.manufacturerName,
    manufacturer_id: line.manufacturerPartNumber,
    lead_time: line.leadTimeDays,
    image_url: line.imageUrl,
  });

  return withoutUndefined({
    quantity: line.quantity,
    supplierid: line.sku,
    supplierauxid: line.externalLineId,
    description: line.description,
    unitprice: line.unitPrice,
    currency,
    uom: line.unitOfMeasure,
    classification: line.classification,
    classdomain: line.classificationScheme,
    language: line.language,
    data: Object.keys(data).length > 0 ? data : undefined,
  });
};

/**
 * The object without its undefined fields, so TradeCentric does not receive them empty.
 */
const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
