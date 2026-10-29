import { MAX_LINES, Text, Url } from '@core/dtos/common.dto.js';
import Type, { type Static } from 'typebox';

/**
 * The schemas of the punchout session routes. Amounts are decimal numbers in the currency's major unit.
 */

export const PunchoutSessionParams = Type.Object({ id: Text({ minLength: 1 }) });
export type PunchoutSessionParams = Static<typeof PunchoutSessionParams>;

export const CartTransferBody = Type.Object({
  currency: Text({ pattern: '^[A-Z]{3}$' }),
  shipping: Type.Optional(Type.Number({ minimum: 0 })),
  tax: Type.Optional(Type.Number({ minimum: 0 })),
  lines: Type.Array(
    Type.Object({
      lineId: Text({ minLength: 1 }),
      sku: Text({ minLength: 1 }),
      quantity: Type.Number({ exclusiveMinimum: 0 }),
      unitPrice: Type.Number({ minimum: 0 }),
      description: Text({ minLength: 1 }),
      unitOfMeasure: Type.Optional(Text()),
      classification: Type.Optional(Text()),
      imageUrl: Type.Optional(Url()),
    }),
    { minItems: 1, maxItems: MAX_LINES },
  ),
});
export type CartTransferBody = Static<typeof CartTransferBody>;
