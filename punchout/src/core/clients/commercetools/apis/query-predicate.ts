/**
 * A text as a quoted literal of a commercetools query predicate. Quotes and backslashes are escaped, so the text
 * cannot change the predicate.
 *
 * @param text any text, such as an email or a SKU.
 */
export const quotePredicateText = (text: string): string => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
