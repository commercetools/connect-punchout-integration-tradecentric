import { MAX_LINES, Text } from '@core/dtos/common.dto.js';
import Type, { type Static } from 'typebox';

/**
 * The schemas of the punchout session routes.
 */

export const PunchoutSessionParams = Type.Object({ id: Text({ minLength: 1 }) });
export type PunchoutSessionParams = Static<typeof PunchoutSessionParams>;

/**
 * What the merchant may say about one line of the cart. Every field it leaves out is read from the cart, and amounts
 * always are.
 */
const CartTransferLine = Type.Object(
  {
    id: Text({ minLength: 1 }),
    description: Type.Optional(Text({ minLength: 1 })),
    unitOfMeasure: Type.Optional(Text({ minLength: 1 })),
    classification: Type.Optional(Text({ minLength: 1 })),
    classificationScheme: Type.Optional(Text({ minLength: 1 })),
    manufacturerName: Type.Optional(Text({ minLength: 1 })),
    manufacturerPartNumber: Type.Optional(Text({ minLength: 1 })),
    leadTimeDays: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export const CartTransferBody = Type.Object(
  {
    cartId: Text({ minLength: 1 }),
    shippingDescription: Type.Optional(Text({ minLength: 1 })),
    taxDescription: Type.Optional(Text({ minLength: 1 })),
    lineItems: Type.Optional(Type.Array(CartTransferLine, { maxItems: MAX_LINES })),
    customLineItems: Type.Optional(Type.Array(CartTransferLine, { maxItems: MAX_LINES })),
  },
  { additionalProperties: false },
);
export type CartTransferBody = Static<typeof CartTransferBody>;
