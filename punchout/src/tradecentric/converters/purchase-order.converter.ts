import type { Address, PurchaseOrder, PurchaseOrderLine } from '@core/services/types/punchout.type.js';
import type { AddressDto, PurchaseOrderDto } from '@tradecentric/dtos/purchase-order.dto.js';

/**
 * Converts TradeCentric's purchase order into the one core understands. The shared secrets it carries are dropped.
 *
 * @param request a validated purchase order.
 */
export const convertPurchaseOrder = (request: PurchaseOrderDto): PurchaseOrder => {
  const { header, details } = request;

  return {
    externalId: String(header.order_request_id),
    poNumber: header.po_order_id,
    orderDate: header.po_order_date,
    type: header.po_order_type,
    currency: details.currency,
    total: details.total,
    shipTo: convertAddress(details.ship_to),
    billTo: convertAddress(details.bill_to),
    contact: details.contact
      ? { name: details.contact.deliver_to, email: details.contact.email, phone: details.contact.phone }
      : undefined,
    lines: request.items.map(convertPurchaseOrderLine),
    extras: {
      mode: request.mode,
      payloadId: header.po_payload_id,
      from: { domain: header.from_domain, identity: header.from_identity },
      to: { domain: header.to_domain, identity: header.to_identity },
      shipping: details.shipping,
      tax: details.tax,
    },
  };
};

/**
 * Converts one line of a purchase order. `supplier_aux_id` is the line id the merchant sent in the return cart.
 */
const convertPurchaseOrderLine = (item: PurchaseOrderDto['items'][number]): PurchaseOrderLine => ({
  lineNumber: item.line_number,
  quantity: item.quantity,
  sku: item.supplier_id,
  lineId: item.supplier_aux_id,
  unitPrice: item.unitprice,
  description: item.description,
  unitOfMeasure: item.uom,
  externalSessionId: item.session_key,
  requestedDeliveryDate: item.extra_data?.requested_delivery_date,
  comments: item.comments,
});

/**
 * Converts an address of a purchase order.
 */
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
