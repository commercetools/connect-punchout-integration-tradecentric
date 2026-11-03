import type { Attribute, Cart, CustomFields, CustomLineItem, LineItem } from '@commercetools/platform-sdk';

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
 * What was found for one line, by field, as the cart holds it. Fields the cart has nothing for are left out.
 */
export type LineFieldValues = Partial<Record<CartField, unknown>>;

/**
 * What was found for every line of a cart, by line id.
 */
export type CartFieldValues = {
  lineItems: Record<string, LineFieldValues>;
  customLineItems: Record<string, LineFieldValues>;
};

/**
 * The fields a line item reads from the attributes of its variant, each from the attribute named like the field. The
 * lead time is not one of them: it depends on the line's address and stock, so a line item carries it in its custom
 * field `leadTimeDays`.
 */
const LINE_ITEM_ATTRIBUTE_FIELDS = CART_FIELDS.filter((field) => field !== 'leadTimeDays');

/**
 * The custom field of a line item that holds its lead time.
 */
const LINE_ITEM_LEAD_TIME_FIELD = 'leadTimeDays';

/**
 * Reads the descriptive fields of every line item and custom line item of a cart, each from a fixed place.
 *
 * A line item has them in the attributes of its variant, named like the fields, and its lead time in its
 * custom field `leadTimeDays`. A custom line item has no variant, so it has all of them in custom fields named like the
 * fields themselves. Nothing else is read, and anything a line does not have is left out for the request or a default
 * to fill.
 *
 * @param cart the cart, as commercetools returns it.
 */
export const readCartFields = (cart: Cart): CartFieldValues => ({
  lineItems: Object.fromEntries(cart.lineItems.map((lineItem) => [lineItem.id, readLineItemFields(lineItem)])),
  customLineItems: Object.fromEntries(
    cart.customLineItems.map((customLineItem) => [customLineItem.id, readCustomLineItemFields(customLineItem)]),
  ),
});

/**
 * What the variant's attributes and the lead time custom field hold for a line item.
 */
const readLineItemFields = (lineItem: LineItem): LineFieldValues => {
  const attributes = lineItem.variant.attributes ?? [];

  const fromAttributes = LINE_ITEM_ATTRIBUTE_FIELDS.map((field) => [field, findAttribute(attributes, field)] as const);

  return withoutUndefined({
    ...Object.fromEntries(fromAttributes),
    leadTimeDays: readCustomField(lineItem.custom, LINE_ITEM_LEAD_TIME_FIELD),
  });
};

/**
 * What the custom fields hold for a custom line item, under the name of each field.
 */
const readCustomLineItemFields = (customLineItem: CustomLineItem): LineFieldValues =>
  withoutUndefined(
    Object.fromEntries(CART_FIELDS.map((field) => [field, readCustomField(customLineItem.custom, field)] as const)),
  );

/**
 * The value of the attribute with a name, if the variant has it.
 */
const findAttribute = (attributes: Attribute[], name: string): unknown =>
  attributes.find((attribute) => attribute.name === name)?.value;

/**
 * The value of a custom field, if the resource has custom fields and the field is set.
 */
const readCustomField = (custom: CustomFields | undefined, name: string): unknown => custom?.fields[name];

/**
 * The object without its undefined fields, so they are left out rather than kept empty.
 */
const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
