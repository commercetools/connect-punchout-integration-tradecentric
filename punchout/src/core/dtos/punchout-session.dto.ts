import { MAX_LINES, Text } from '@core/dtos/common.dto.js';
import Type, { type Static } from 'typebox';

/**
 * The schemas of the punchout session routes.
 */

export const PunchoutSessionParams = Type.Object({ id: Text({ minLength: 1 }) });
export type PunchoutSessionParams = Static<typeof PunchoutSessionParams>;

/**
 * What the merchant may say about the product of one line. Every field it leaves out is read from the cart.
 */
const PunchoutCartProduct = Type.Object(
  {
    description: Type.Optional(Text({ minLength: 1 })),
    unitOfMeasure: Type.Optional(Text({ minLength: 1 })),
    classification: Type.Optional(Text({ minLength: 1 })),
    classificationScheme: Type.Optional(Text({ minLength: 1 })),
    manufacturerName: Type.Optional(Text({ minLength: 1 })),
    manufacturerPartNumber: Type.Optional(Text({ minLength: 1 })),
  },
  { additionalProperties: false },
);

/**
 * What the merchant may say about one line, a line item or a custom line item of the cart. Every field it leaves out is
 * read from the cart.
 */
const PunchoutCartLine = Type.Object(
  {
    id: Text({ minLength: 1 }),
    leadTimeDays: Type.Optional(Type.Integer({ minimum: 0 })),
    product: Type.Optional(PunchoutCartProduct),
  },
  { additionalProperties: false },
);

export const PunchoutCartBody = Type.Object(
  {
    id: Text({ minLength: 1 }),
    lineItems: Type.Optional(Type.Array(PunchoutCartLine, { maxItems: MAX_LINES })),
  },
  { additionalProperties: false },
);
