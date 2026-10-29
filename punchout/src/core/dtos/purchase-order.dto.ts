import { LongText, MAX_LINES, Text } from '@core/dtos/common.dto.js';
import Type, { type Static } from 'typebox';

/**
 * The schemas of the purchase order routes. Amounts are decimal numbers in the currency's major unit.
 */

export const PurchaseOrderParams = Type.Object({ id: Text({ minLength: 1 }) });
export type PurchaseOrderParams = Static<typeof PurchaseOrderParams>;

const Status = Type.Union([Type.Literal('accepted'), Type.Literal('rejected'), Type.Literal('changed')]);

export const PurchaseOrderAckBody = Type.Object({
  status: Status,
  orderId: Text({ minLength: 1 }),
  lines: Type.Array(
    Type.Object({
      lineNumber: Text({ minLength: 1 }),
      status: Type.Union([Status, Type.Literal('backordered')]),
      quantity: Type.Number({ minimum: 0 }),
      sku: Type.Optional(Text()),
      unitPrice: Type.Optional(Type.Number({ minimum: 0 })),
      shipmentDate: Type.Optional(Text()),
      comment: Type.Optional(LongText()),
    }),
    { maxItems: MAX_LINES },
  ),
});
export type PurchaseOrderAckBody = Static<typeof PurchaseOrderAckBody>;
