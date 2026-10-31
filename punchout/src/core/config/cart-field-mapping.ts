import { ErrorConfiguration } from '@core/libs/errors/app.error.js';
import jsonata from 'jsonata';
import Type, { type Static } from 'typebox';
import { Value } from 'typebox/value';

/**
 * The descriptive fields of a cart transfer line that the connector reads from the cart.
 */
export const CART_FIELDS = [
  'unitOfMeasure',
  'classification',
  'classificationScheme',
  'manufacturerName',
  'manufacturerPartNumber',
  'leadTimeDays',
] as const;

export type CartField = (typeof CART_FIELDS)[number];

/**
 * The JSONata path each cart field is read from, evaluated against the line item or custom line item with the cart as
 * `$cart`. The lead time depends on the line's address and stock, so it is read from the line, not from the product.
 */
export const DEFAULT_CART_FIELD_PATHS: Record<CartField, string> = {
  unitOfMeasure: "variant.attributes[name='unit-of-measure'].value",
  classification: "variant.attributes[name='classification'].value",
  classificationScheme: "variant.attributes[name='classification-scheme'].value",
  manufacturerName: "variant.attributes[name='manufacturer'].value",
  manufacturerPartNumber: "variant.attributes[name='manufacturer-part-number'].value",
  leadTimeDays: 'custom.fields.leadTimeDays',
};

/**
 * The compiled path each cart field is read from.
 */
export type CartFieldMapping = Record<CartField, jsonata.Expression>;

/**
 * The limits of one evaluation, so a path that loops or builds huge sequences fails fast instead of holding the request.
 */
const EVALUATION_LIMITS: jsonata.JsonataOptions = { timeout: 100, stack: 100, sequence: 10_000 };

/**
 * The JSONata path a cart field is read from.
 */
const Path = () => Type.Optional(Type.String({ minLength: 1, maxLength: 1024 }));

/**
 * What `CART_FIELD_MAPPING` may hold: a path for any of the cart fields, and nothing else.
 */
const CartFieldMappingSchema = Type.Object(
  {
    unitOfMeasure: Path(),
    classification: Path(),
    classificationScheme: Path(),
    manufacturerName: Path(),
    manufacturerPartNumber: Path(),
    leadTimeDays: Path(),
  },
  { additionalProperties: false },
);

/**
 * Compiles the paths `CART_FIELD_MAPPING` gives over the default paths.
 *
 * @param value the JSON object of the variable, if set.
 * @throws ErrorConfiguration naming `CART_FIELD_MAPPING` when it is not JSON, names an unknown field, gives a value that
 * is not a path or a path that does not compile. Its value is never included.
 */
export const compileCartFieldMapping = (value: string | undefined): CartFieldMapping => {
  const paths: Record<CartField, string> = { ...DEFAULT_CART_FIELD_PATHS, ...parseMapping(value) };

  return Object.fromEntries(CART_FIELDS.map((field) => [field, compilePath(paths[field])])) as CartFieldMapping;
};

/**
 * The paths `CART_FIELD_MAPPING` gives, by field.
 *
 * @throws ErrorConfiguration naming `CART_FIELD_MAPPING` when it is not a JSON object of paths for known fields.
 */
const parseMapping = (value: string | undefined): Static<typeof CartFieldMappingSchema> => {
  if (value === undefined) {
    return {};
  }

  const parsed = parseJson(value);

  if (!Value.Check(CartFieldMappingSchema, parsed)) {
    throw new ErrorConfiguration(['CART_FIELD_MAPPING']);
  }

  return parsed;
};

/**
 * A path compiled with the evaluation limits.
 *
 * @throws ErrorConfiguration naming `CART_FIELD_MAPPING` when the path does not compile.
 */
const compilePath = (path: string): jsonata.Expression => {
  try {
    return jsonata(path, EVALUATION_LIMITS);
  } catch {
    throw new ErrorConfiguration(['CART_FIELD_MAPPING']);
  }
};

/**
 * The value a JSON text holds, or undefined when it does not parse.
 */
const parseJson = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};
