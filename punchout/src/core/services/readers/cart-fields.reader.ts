import type { Cart, CustomLineItem, LineItem } from '@commercetools/platform-sdk';
import { CART_FIELDS, type CartField, type CartFieldMapping } from '@core/config/cart-field-mapping.js';
import type { Logger } from '@core/libs/logger/logger.type.js';

/**
 * What the field mapping found for one line, by field, as the cart holds it. Fields it found nothing for are left out.
 */
export type LineFieldValues = Partial<Record<CartField, unknown>>;

/**
 * What the field mapping found for every line of a cart, by line id.
 */
export type CartFieldValues = {
  lineItems: Record<string, LineFieldValues>;
  customLineItems: Record<string, LineFieldValues>;
};

/**
 * Evaluates the path of every cart field against every line item and custom line item of a cart, with the cart bound
 * as `$cart`. A path that fails is treated as finding nothing and logged as a warning, without its error message, which
 * may quote cart data.
 *
 * @param cart the cart, as commercetools returns it.
 * @param mapping the compiled path of each cart field.
 * @param logger where a failing path is reported.
 */
export const readCartFields = async (
  cart: Cart,
  mapping: CartFieldMapping,
  logger: Logger,
): Promise<CartFieldValues> => {
  const readLine = (line: LineItem | CustomLineItem) => readLineFields(line, cart, mapping, logger);

  const lineItems = await Promise.all(cart.lineItems.map(readLine));
  const customLineItems = await Promise.all(cart.customLineItems.map(readLine));

  return { lineItems: Object.fromEntries(lineItems), customLineItems: Object.fromEntries(customLineItems) };
};

/**
 * The id of a line and what every cart field's path finds in it.
 */
const readLineFields = async (
  line: LineItem | CustomLineItem,
  cart: Cart,
  mapping: CartFieldMapping,
  logger: Logger,
): Promise<[string, LineFieldValues]> => {
  const entries = await Promise.all(
    CART_FIELDS.map(async (field) => [field, await evaluateField(field, line, cart, mapping, logger)] as const),
  );

  return [line.id, Object.fromEntries(entries.filter(([, value]) => value !== undefined))];
};

/**
 * What a cart field's path finds in a line, or undefined when it finds nothing or fails.
 */
const evaluateField = async (
  field: CartField,
  line: LineItem | CustomLineItem,
  cart: Cart,
  mapping: CartFieldMapping,
  logger: Logger,
): Promise<unknown> => {
  try {
    return await mapping[field].evaluate(line, { cart });
  } catch (error: unknown) {
    logger.warn({ field, lineId: line.id, code: readErrorCode(error) }, 'A cart field path could not be evaluated');

    return undefined;
  }
};

/**
 * The JSONata code of an evaluation error, such as `D3137`, which says what failed without quoting any data.
 */
const readErrorCode = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null || !('code' in error) || typeof error.code !== 'string') {
    return undefined;
  }

  return error.code;
};
