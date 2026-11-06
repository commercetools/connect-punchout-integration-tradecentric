import type { Cart, CustomLineItem, LineItem, LocalizedString } from '@commercetools/platform-sdk';
import { getLogger } from '@core/libs/logger/get-logger.js';
import type {
  PunchoutCart,
  PunchoutCartCharge,
  PunchoutCartDraft,
  PunchoutCartLine,
  PunchoutCartLineDraft,
} from '@core/services/types/punchout.type.js';

/**
 * The unit of measure of a line nothing else describes.
 */
const DEFAULT_UNIT_OF_MEASURE = 'EA';

/**
 * The classification scheme of a line that has a classification but no scheme.
 */
const DEFAULT_CLASSIFICATION_SCHEME = 'UNSPSC';

/**
 * The classification of a line the draft and the cart give none for, so the gateway always receives one.
 */
const DEFAULT_CLASSIFICATION = 'unknown';

/**
 * The language of a line whose name has no value in any locale, in a cart without a locale.
 */
const DEFAULT_LOCALE = 'en-US';

/**
 * Converts a commercetools cart into the cart the gateway receives. The draft only describes the lines: what it names
 * overrides what the cart holds for them.
 *
 * A unit price is the net price of its line after the line's own discounts, in whole cents. The total is what the
 * lines, the shipping and the tax add up to, so the cart is always consistent with itself. It can differ by a few cents
 * from the cart's total, because a line total does not always divide into whole cents.
 *
 * @param cart the cart, as commercetools returns it.
 * @param draft what the merchant says about the cart, by line id. What it says about a line the cart does not have is
 * left out.
 */
export const convertPunchoutCart = (cart: Cart, draft: PunchoutCartDraft): PunchoutCart => {
  const lines = convertLines(cart, draft);
  const shipping = getShipping(cart);
  const tax = getTax(cart);
  const total = getTotal(cart, lines, shipping, tax);

  return {
    cartId: cart.id,
    currency: cart.totalPrice.currencyCode,
    total,
    shipping,
    tax,
    lines,
  };
};

/**
 * The lines of the transfer: the line items first, then the custom line items.
 */
const convertLines = (cart: Cart, draft: PunchoutCartDraft): PunchoutCartLine[] => {
  const lineDrafts = draft.lineItems ?? [];

  return [
    ...cart.lineItems.map((lineItem) =>
      convertLineItem(
        cart,
        lineItem,
        lineDrafts.find((lineDraft) => lineDraft.id === lineItem.id),
      ),
    ),
    ...cart.customLineItems.map((customLineItem) =>
      convertCustomLineItem(
        cart,
        customLineItem,
        lineDrafts.find((lineDraft) => lineDraft.id === customLineItem.id),
      ),
    ),
  ];
};

/**
 * The line of the transfer for a line item of the cart.
 */
const convertLineItem = (
  cart: Cart,
  lineItem: LineItem,
  lineDraft: PunchoutCartLineDraft | undefined,
): PunchoutCartLine => {
  const sku = lineItem.variant.sku ?? lineItem.productKey ?? lineItem.productId;
  const locale = resolveLineLocale(lineItem.name, cart.locale);

  return {
    id: lineItem.id,
    sku,
    quantity: lineItem.quantity,
    unitPrice: getUnitPrice(cart, lineItem),
    description: getDescription(lineItem.name, sku, locale, lineDraft),
    language: locale,
    unitOfMeasure: getUnitOfMeasureFromLineItem(lineItem, locale, lineDraft),
    classification: getClassificationFromLineItem(lineItem, locale, lineDraft) ?? DEFAULT_CLASSIFICATION,
    classificationScheme: getClassificationSchemeFromLineItem(lineItem, locale, lineDraft),
    manufacturerName: getManufacturerNameFromLineItem(lineItem, locale, lineDraft),
    manufacturerPartNumber: getManufacturerPartNumberFromLineItem(lineItem, locale, lineDraft),
    leadTimeDays: getLeadTimeDaysFromLineItem(lineItem, locale, lineDraft),
    imageUrl: lineItem.variant.images?.[0]?.url,
  };
};

/**
 * The line of the transfer for a custom line item of the cart. It has no product, so the slug is the sku.
 */
const convertCustomLineItem = (
  cart: Cart,
  customLineItem: CustomLineItem,
  lineDraft: PunchoutCartLineDraft | undefined,
): PunchoutCartLine => {
  const locale = resolveLineLocale(customLineItem.name, cart.locale);

  return {
    id: customLineItem.id,
    sku: customLineItem.slug,
    quantity: customLineItem.quantity,
    unitPrice: getUnitPrice(cart, customLineItem),
    description: getDescription(customLineItem.name, customLineItem.slug, locale, lineDraft),
    language: locale,
    unitOfMeasure: getUnitOfMeasureFromCustomLineItem(customLineItem, locale, lineDraft),
    classification: getClassificationFromCustomLineItem(customLineItem, locale, lineDraft) ?? DEFAULT_CLASSIFICATION,
    classificationScheme: getClassificationSchemeFromCustomLineItem(customLineItem, locale, lineDraft),
    manufacturerName: getManufacturerNameFromCustomLineItem(customLineItem, locale, lineDraft),
    manufacturerPartNumber: getManufacturerPartNumberFromCustomLineItem(customLineItem, locale, lineDraft),
    leadTimeDays: getLeadTimeDaysFromCustomLineItem(customLineItem, locale, lineDraft),
  };
};

/**
 * The description of a line: the draft's, else the line's name in its locale, else its sku.
 */
const getDescription = (
  name: LocalizedString,
  sku: string,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string => lineDraft?.product?.description ?? resolveLocalized(name, locale) ?? sku;

/**
 * The unit of measure of a line item: the draft's, else the attribute `unitOfMeasure` of its variant, else the default.
 */
const getUnitOfMeasureFromLineItem = (
  lineItem: LineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string => {
  const draftValue = lineDraft?.product?.unitOfMeasure;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const attributeValue = normalizeText(findAttribute(lineItem, 'unitOfMeasure'), locale);
  if (attributeValue !== undefined) {
    return attributeValue;
  }

  return DEFAULT_UNIT_OF_MEASURE;
};

/**
 * The classification of a line item: the draft's, else the attribute `classification` of its variant. Undefined when
 * it has none.
 */
const getClassificationFromLineItem = (
  lineItem: LineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.classification;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const attributeValue = normalizeText(findAttribute(lineItem, 'classification'), locale);
  if (attributeValue !== undefined) {
    return attributeValue;
  }

  return undefined;
};

/**
 * The classification scheme of a line item: the draft's, else the attribute `classificationScheme` of its variant,
 * else the default when the line has a classification. Undefined otherwise.
 */
const getClassificationSchemeFromLineItem = (
  lineItem: LineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.classificationScheme;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const attributeValue = normalizeText(findAttribute(lineItem, 'classificationScheme'), locale);
  if (attributeValue !== undefined) {
    return attributeValue;
  }

  const hasClassification = getClassificationFromLineItem(lineItem, locale, lineDraft) !== undefined;
  if (hasClassification) {
    return DEFAULT_CLASSIFICATION_SCHEME;
  }

  return undefined;
};

/**
 * The manufacturer name of a line item: the draft's, else the attribute `manufacturerName` of its variant. Undefined
 * when it has none.
 */
const getManufacturerNameFromLineItem = (
  lineItem: LineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.manufacturerName;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const attributeValue = normalizeText(findAttribute(lineItem, 'manufacturerName'), locale);
  if (attributeValue !== undefined) {
    return attributeValue;
  }

  return undefined;
};

/**
 * The manufacturer part number of a line item: the draft's, else the attribute `manufacturerPartNumber` of its
 * variant. Undefined when it has none.
 */
const getManufacturerPartNumberFromLineItem = (
  lineItem: LineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.manufacturerPartNumber;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const attributeValue = normalizeText(findAttribute(lineItem, 'manufacturerPartNumber'), locale);
  if (attributeValue !== undefined) {
    return attributeValue;
  }

  return undefined;
};

/**
 * The lead time of a line item in days: the draft's, else its custom field `leadTimeDays`, which a line item carries
 * because the lead time depends on the line's address and stock.
 */
const getLeadTimeDaysFromLineItem = (
  lineItem: LineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): number | undefined => {
  const draftValue = lineDraft?.leadTimeDays;
  if (draftValue !== undefined) {
    return draftValue;
  }

  return normalizeLeadTimeDays(lineItem.custom?.fields.leadTimeDays, locale);
};

/**
 * The unit of measure of a custom line item: the draft's, else its custom field `unitOfMeasure`, else the default.
 */
const getUnitOfMeasureFromCustomLineItem = (
  customLineItem: CustomLineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string => {
  const draftValue = lineDraft?.product?.unitOfMeasure;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const customFieldValue = normalizeText(customLineItem.custom?.fields.unitOfMeasure, locale);
  if (customFieldValue !== undefined) {
    return customFieldValue;
  }

  return DEFAULT_UNIT_OF_MEASURE;
};

/**
 * The classification of a custom line item: the draft's, else its custom field `classification`. Undefined when it
 * has none.
 */
const getClassificationFromCustomLineItem = (
  customLineItem: CustomLineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.classification;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const customFieldValue = normalizeText(customLineItem.custom?.fields.classification, locale);
  if (customFieldValue !== undefined) {
    return customFieldValue;
  }

  return undefined;
};

/**
 * The classification scheme of a custom line item: the draft's, else its custom field `classificationScheme`, else
 * the default when the line has a classification. Undefined otherwise.
 */
const getClassificationSchemeFromCustomLineItem = (
  customLineItem: CustomLineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.classificationScheme;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const customFieldValue = normalizeText(customLineItem.custom?.fields.classificationScheme, locale);
  if (customFieldValue !== undefined) {
    return customFieldValue;
  }

  const hasClassification = getClassificationFromCustomLineItem(customLineItem, locale, lineDraft) !== undefined;
  if (hasClassification) {
    return DEFAULT_CLASSIFICATION_SCHEME;
  }

  return undefined;
};

/**
 * The manufacturer name of a custom line item: the draft's, else its custom field `manufacturerName`. Undefined when
 * it has none.
 */
const getManufacturerNameFromCustomLineItem = (
  customLineItem: CustomLineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.manufacturerName;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const customFieldValue = normalizeText(customLineItem.custom?.fields.manufacturerName, locale);
  if (customFieldValue !== undefined) {
    return customFieldValue;
  }

  return undefined;
};

/**
 * The manufacturer part number of a custom line item: the draft's, else its custom field `manufacturerPartNumber`.
 * Undefined when it has none.
 */
const getManufacturerPartNumberFromCustomLineItem = (
  customLineItem: CustomLineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): string | undefined => {
  const draftValue = lineDraft?.product?.manufacturerPartNumber;
  if (draftValue !== undefined) {
    return draftValue;
  }

  const customFieldValue = normalizeText(customLineItem.custom?.fields.manufacturerPartNumber, locale);
  if (customFieldValue !== undefined) {
    return customFieldValue;
  }

  return undefined;
};

/**
 * The lead time of a custom line item in days: the draft's, else its custom field `leadTimeDays`.
 */
const getLeadTimeDaysFromCustomLineItem = (
  customLineItem: CustomLineItem,
  locale: string,
  lineDraft: PunchoutCartLineDraft | undefined,
): number | undefined => {
  const draftValue = lineDraft?.leadTimeDays;
  if (draftValue !== undefined) {
    return draftValue;
  }

  return normalizeLeadTimeDays(customLineItem.custom?.fields.leadTimeDays, locale);
};

/**
 * The value of the attribute of a line item's variant with a name, if the variant has it.
 */
const findAttribute = (lineItem: LineItem, name: string): unknown =>
  lineItem.variant.attributes?.find((attribute) => attribute.name === name)?.value;

/**
 * The net price of one unit of a line after the line's own discounts, rounded to whole cents.
 */
const getUnitPrice = (cart: Cart, line: LineItem | CustomLineItem): number =>
  toAmount(cart, Math.round((line.taxedPrice?.totalNet.centAmount ?? line.totalPrice.centAmount) / line.quantity));

/**
 * The net shipping of the cart: one per address of a cart shipped to several, else its single shipping. Undefined when
 * the cart has none. A shipping is net of tax when tax is known, else net of its discount.
 */
const getShipping = (cart: Cart): PunchoutCartCharge | undefined => {
  const shippingInfos =
    cart.shipping.length > 0 ? cart.shipping.map(({ shippingInfo }) => shippingInfo) : [cart.shippingInfo];

  const netCents = shippingInfos.flatMap((shippingInfo) =>
    shippingInfo
      ? [
          shippingInfo.taxedPrice?.totalNet.centAmount ??
            shippingInfo.discountedPrice?.value.centAmount ??
            shippingInfo.price.centAmount,
        ]
      : [],
  );

  if (netCents.length === 0) {
    return undefined;
  }

  return { price: toAmount(cart, sum(netCents)) };
};

/**
 * The tax of the cart, or its gross less its net when commercetools leaves the total tax out. Undefined when
 * commercetools has not calculated it.
 */
const getTax = (cart: Cart): PunchoutCartCharge | undefined => {
  const { taxedPrice } = cart;

  if (!taxedPrice) {
    return undefined;
  }

  const taxCents = taxedPrice.totalTax?.centAmount ?? taxedPrice.totalGross.centAmount - taxedPrice.totalNet.centAmount;

  return { price: toAmount(cart, taxCents) };
};

/**
 * What the lines, the shipping and the tax add up to. A discount on the whole cart sits in no line, so it is left out,
 * and logged.
 */
const getTotal = (
  cart: Cart,
  lines: PunchoutCartLine[],
  shipping: PunchoutCartCharge | undefined,
  tax: PunchoutCartCharge | undefined,
): number => {
  if (cart.discountOnTotalPrice) {
    getLogger().warn(
      { cartId: cart.id },
      'The cart has a discount on its whole price, which sits in no line and is left out of the transfer',
    );
  }

  const linesTotal = sum(lines.map((line) => line.unitPrice * line.quantity));

  return roundAmount(cart, linesTotal + (shipping?.price ?? 0) + (tax?.price ?? 0));
};

/**
 * The locale a line is described in, without asking commercetools: the cart's locale when the line's name has a value
 * in it, else the name's first English locale (`en` or `en-*`) with a value, else its first locale with a value. A name
 * with no value at all falls back to the cart's locale, else English.
 *
 * @param name the line's name.
 * @param cartLocale the cart's locale, if it has one.
 */
const resolveLineLocale = (name: LocalizedString, cartLocale: string | undefined): string => {
  const localesWithValue = Object.keys(name).filter((locale) => {
    const value = name[locale];

    return typeof value === 'string' && value !== '';
  });

  if (cartLocale && localesWithValue.includes(cartLocale)) {
    return cartLocale;
  }

  return localesWithValue.find(isEnglishLocale) ?? localesWithValue[0] ?? cartLocale ?? DEFAULT_LOCALE;
};

const isEnglishLocale = (locale: string): boolean => locale === 'en' || locale.startsWith('en-');

/**
 * A value the cart holds as text: text that is not empty, a number, the key of an enum, or the locale's value of a
 * localized text.
 */
const normalizeText = (value: unknown, locale: string): string | undefined => {
  const normalized = normalizeValue(value, locale);

  return normalized === undefined ? undefined : String(normalized);
};

/**
 * A value the cart holds as a lead time in days: a finite number that is not negative, or text that is one.
 */
const normalizeLeadTimeDays = (value: unknown, locale: string): number | undefined => {
  const normalized = normalizeValue(value, locale);

  const days = typeof normalized === 'string' && normalized.trim() !== '' ? Number(normalized) : normalized;

  return typeof days === 'number' && Number.isFinite(days) && days >= 0 ? days : undefined;
};

/**
 * A value the cart holds as a single value: text that is not empty, a finite number, the key of an enum, or the
 * locale's value of a localized text. Anything else is undefined.
 */
const normalizeValue = (value: unknown, locale: string): string | number | undefined => {
  if (typeof value === 'string') {
    return value === '' ? undefined : value;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  if ('key' in value && typeof value.key === 'string') {
    return value.key === '' ? undefined : value.key;
  }

  return resolveLocalized(value, locale);
};

/**
 * The value of a localized text in a locale, else its first value that is not empty.
 */
const resolveLocalized = (value: object, locale: string): string | undefined => {
  const texts = value as Record<string, unknown>;
  const inLocale = texts[locale];

  if (typeof inLocale === 'string' && inLocale !== '') {
    return inLocale;
  }

  return Object.values(texts).find((text): text is string => typeof text === 'string' && text !== '');
};

/**
 * An amount in cents as a decimal number in the cart currency's major unit.
 */
const toAmount = (cart: Cart, cents: number): number => roundAmount(cart, cents / 10 ** cart.totalPrice.fractionDigits);

/**
 * An amount rounded to the decimals of the cart currency, free of floating point noise.
 */
const roundAmount = (cart: Cart, amount: number): number => Number(amount.toFixed(cart.totalPrice.fractionDigits));

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
