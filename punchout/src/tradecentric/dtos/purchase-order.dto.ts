import { LongText, MAX_LINES, Text } from '@core/dtos/common.dto.js';
import Type, { type Static } from 'typebox';

const AddressDto = Type.Object({
  address_id: Type.Optional(Text()),
  address_name: Type.Optional(Text()),
  deliver_to: Type.Optional(Text()),
  streets: Text(),
  city: Text(),
  state: Type.Optional(Text()),
  postalcode: Text(),
  country: Text(),
  country_code: Text(),
  email: Type.Optional(Text()),
  phone: Type.Optional(Text()),
});
export type AddressDto = Static<typeof AddressDto>;

/**
 * TradeCentric's purchase order (Purchase Order: Standard JSON payload).
 */
export const TradeCentricPurchaseOrderDraft = Type.Object({
  mode: Type.Optional(Text()),
  shared_secret: Type.Optional(Text()),
  header: Type.Object({
    from_domain: Type.Optional(Text()),
    from_identity: Type.Optional(Text()),
    to_domain: Type.Optional(Text()),
    to_identity: Type.Optional(Text()),
    shared_secret: Type.Optional(Text()),
    po_payload_id: Type.Optional(Text()),
    po_order_id: Text({ minLength: 1 }),
    po_order_type: Type.Union([Type.Literal('new'), Type.Literal('update'), Type.Literal('delete')]),
    order_request_id: Type.Number(),
  }),
  details: Type.Object({
    total: Type.Number(),
    currency: Text(),
    shipping: Type.Optional(Type.Number()),
    tax: Type.Optional(Type.Number()),
    ship_to: Type.Optional(AddressDto),
    bill_to: Type.Optional(AddressDto),
  }),
  items: Type.Array(
    Type.Object({
      line_number: Text({ minLength: 1 }),
      quantity: Type.Number(),
      supplier_id: Text({ minLength: 1 }),
      supplier_aux_id: Type.Optional(Text()),
      unitprice: Type.Optional(Type.Number()),
      currency: Type.Optional(Text()),
      description: Type.Optional(LongText()),
      uom: Type.Optional(Text()),
      comments: Type.Optional(LongText()),
      session_key: Type.Optional(Text()),
      cart_position: Type.Optional(Type.Number()),
      extra_data: Type.Optional(
        Type.Object({ requested_delivery_date: Type.Optional(Text()) }, { additionalProperties: Type.Unknown() }),
      ),
    }),
    { minItems: 1, maxItems: MAX_LINES },
  ),
});
export type TradeCentricPurchaseOrderDraft = Static<typeof TradeCentricPurchaseOrderDraft>;

/**
 * What TradeCentric expects back when the purchase order became an order: the merchant's order id.
 */
export type TradeCentricPurchaseOrderCreatedDto = {
  order_id: string;
};

/**
 * What TradeCentric expects back when the purchase order was refused: the reason.
 */
export type TradeCentricPurchaseOrderErrorDto = {
  error: string;
};

/**
 * What TradeCentric expects back: the merchant's order id, or an error.
 */
export type TradeCentricPurchaseOrderDto = TradeCentricPurchaseOrderCreatedDto | TradeCentricPurchaseOrderErrorDto;
