import type {
  Attribute,
  Cart,
  CustomLineItem,
  LineItem,
  LocalizedString,
  ShippingInfo,
  TaxPortion,
} from '@commercetools/platform-sdk';
import type { ProductAttributeNames } from '@core/config/config.js';
import type {
  CartTransfer,
  CartTransferLine,
  CartTransferLineRequest,
  CartTransferRequest,
} from '@core/services/types/punchout.type.js';

export type CartTransferOptions = {
  /**
   * The product attributes the descriptive fields of a line item are read from.
   */
  productAttributes: ProductAttributeNames;
};

/**
 * A line item or custom line item, with what the transfer needs from it.
 */
type SourceLine = {
  sku: string;
  quantity: number;
  totalCents: number;
  name: LocalizedString;
  attributes: Attribute[];
  customFields: Record<string, unknown>;
  imageUrl?: string;
  request?: CartTransferLineRequest;
};

/**
 * The custom field of a line item or custom line item that holds its lead time in days. The lead time depends on the
 * line's address and stock, so it belongs to the line, not to the product.
 */
const LEAD_TIME_DAYS_FIELD = 'leadTimeDays';

/**
 * The unit of measure of a line nothing else describes.
 */
const DEFAULT_UNIT_OF_MEASURE = 'EA';

/**
 * The classification domain of a line that has a classification but no domain.
 */
const DEFAULT_CLASSIFICATION_DOMAIN = 'UNSPSC';

/**
 * The language of a line whose name has no value in any locale, in a cart without a locale.
 */
const DEFAULT_LOCALE = 'en';

/**
 * Converts a commercetools cart into the cart the gateway receives. Every amount comes from the cart and the request
 * only overrides how lines, shipping and tax are described.
 *
 * Unit prices are net and after every discount: the cart's net total, less net shipping, is spread over the lines by
 * their totals. That holds whether the prices include tax and whether a discount on the whole cart sits in no line, so
 * the lines, shipping and tax add up to the cart's gross total, within the rounding of the unit prices.
 *
 * @param cart the cart, as commercetools returns it.
 * @param request what the merchant says about the cart, by line id.
 * @param options the product attributes to read.
 */
export const convertCartTransfer = (
  cart: Cart,
  request: CartTransferRequest,
  options: CartTransferOptions,
): CartTransfer => {
  const { currencyCode, fractionDigits } = cart.totalPrice;
  const toAmount = (cents: number) => convertCentsToAmount(cents, fractionDigits);

  const shippingInfos = readShippingInfos(cart);
  const shippingCents = shippingInfos.length > 0 ? sum(shippingInfos.map(readNetShippingCents)) : undefined;
  const cartNetCents = cart.taxedPrice?.totalNet.centAmount ?? cart.totalPrice.centAmount;
  const totalCents = cart.taxedPrice?.totalGross.centAmount ?? cart.totalPrice.centAmount;

  const sources = [
    ...cart.lineItems.map((lineItem) => convertLineItemSource(lineItem, request.lineItems)),
    ...cart.customLineItems.map((customLineItem) =>
      convertCustomLineItemSource(customLineItem, request.customLineItems),
    ),
  ];

  const lineNetCents = apportion(
    cartNetCents - (shippingCents ?? 0),
    sources.map((source) => source.totalCents),
  );

  const lines = sources.map((source, index) =>
    convertCartTransferLine(source, {
      externalLineId: `${cart.id.replaceAll('-', '')}-${index + 1}`,
      unitPrice: toAmount(Math.max(0, Math.round((lineNetCents[index] ?? 0) / source.quantity))),
      cartLocale: cart.locale,
      options,
    }),
  );

  const shippingDescription = request.shippingDescription ?? describeShipping(shippingInfos);
  const taxDescription = request.taxDescription ?? describeTax(cart.taxedPrice?.taxPortions ?? []);

  return withoutUndefined({
    cartId: cart.id,
    currency: currencyCode,
    total: toAmount(totalCents),
    shipping: shippingCents === undefined ? undefined : toAmount(shippingCents),
    shippingDescription: shippingCents === undefined ? undefined : shippingDescription,
    tax: cart.taxedPrice ? toAmount(readTaxCents(cart)) : undefined,
    taxDescription: cart.taxedPrice ? taxDescription : undefined,
    lines,
  });
};

/**
 * Splits a total in proportion to weights, in whole cents. Every share but the last is rounded, and the last takes the
 * remainder, so the shares always add up to the total. With no positive weight, the last share takes everything.
 *
 * @param total the amount to split, in cents.
 * @param weights one weight per share; negative weights count as zero.
 */
export const apportion = (total: number, weights: number[]): number[] => {
  if (weights.length === 0) {
    return [];
  }

  const weightSum = sum(weights.map((weight) => Math.max(0, weight)));

  const shares = weights.map((weight, index) => {
    if (index === weights.length - 1 || weightSum <= 0) {
      return 0;
    }

    return Math.round((total * Math.max(0, weight)) / weightSum);
  });

  shares[shares.length - 1] = total - sum(shares);

  return shares;
};

/**
 * The source of a transfer line from a line item, with the request's line of the same id.
 */
const convertLineItemSource = (lineItem: LineItem, requests: CartTransferLineRequest[] = []): SourceLine => ({
  sku: lineItem.variant.sku ?? lineItem.productKey ?? lineItem.productId,
  quantity: lineItem.quantity,
  totalCents: lineItem.totalPrice.centAmount,
  name: lineItem.name,
  attributes: lineItem.variant.attributes ?? [],
  customFields: lineItem.custom?.fields ?? {},
  imageUrl: lineItem.variant.images?.[0]?.url,
  request: requests.find((request) => request.id === lineItem.id),
});

/**
 * The source of a transfer line from a custom line item, which has no product: its slug is its sku.
 */
const convertCustomLineItemSource = (
  customLineItem: CustomLineItem,
  requests: CartTransferLineRequest[] = [],
): SourceLine => ({
  sku: customLineItem.slug,
  quantity: customLineItem.quantity,
  totalCents: customLineItem.totalPrice.centAmount,
  name: customLineItem.name,
  attributes: [],
  customFields: customLineItem.custom?.fields ?? {},
  request: requests.find((request) => request.id === customLineItem.id),
});

/**
 * One transfer line: the request's value for each descriptive field, else the product attribute (the line item's
 * custom field for the lead time), else the default.
 * The line is described in the locale its name resolves to, which is also its language.
 */
const convertCartTransferLine = (
  source: SourceLine,
  line: { externalLineId: string; unitPrice: number; cartLocale: string | undefined; options: CartTransferOptions },
): CartTransferLine => {
  const { productAttributes } = line.options;
  const request = source.request;
  const locale = resolveLineLocale(source.name, line.cartLocale);
  const readText = (attributeName: string) => readTextAttribute(source.attributes, attributeName, locale);

  const classification = request?.classification ?? readText(productAttributes.classification);
  const classificationDomain =
    request?.classificationDomain ??
    readText(productAttributes.classificationDomain) ??
    (classification === undefined ? undefined : DEFAULT_CLASSIFICATION_DOMAIN);

  return withoutUndefined({
    externalLineId: line.externalLineId,
    sku: source.sku,
    quantity: source.quantity,
    unitPrice: line.unitPrice,
    description: request?.description ?? readLocalized(source.name, locale) ?? source.sku,
    language: locale,
    unitOfMeasure: request?.unitOfMeasure ?? readText(productAttributes.unitOfMeasure) ?? DEFAULT_UNIT_OF_MEASURE,
    classification,
    classificationDomain,
    manufacturer: request?.manufacturer ?? readText(productAttributes.manufacturer),
    manufacturerPartNumber: request?.manufacturerPartNumber ?? readText(productAttributes.manufacturerPartNumber),
    leadTimeDays: request?.leadTimeDays ?? readNumber(source.customFields[LEAD_TIME_DAYS_FIELD]),
    imageUrl: source.imageUrl,
  });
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

/**
 * Whether a locale is English: `en` or any `en-*`.
 */
const isEnglishLocale = (locale: string): boolean => locale === 'en' || locale.startsWith('en-');

/**
 * The shipping of the cart: one per address of a cart shipped to several, else its single shipping, if any.
 */
const readShippingInfos = (cart: Cart): ShippingInfo[] => {
  if (cart.shipping.length > 0) {
    return cart.shipping.map((shipping) => shipping.shippingInfo);
  }

  return cart.shippingInfo ? [cart.shippingInfo] : [];
};

/**
 * The net shipping charged: the taxed net when tax is known, else the price after any shipping discount.
 */
const readNetShippingCents = (shippingInfo: ShippingInfo): number =>
  shippingInfo.taxedPrice?.totalNet.centAmount ??
  shippingInfo.discountedPrice?.value.centAmount ??
  shippingInfo.price.centAmount;

/**
 * The cart's tax, or its gross less its net when commercetools leaves the total tax out.
 */
const readTaxCents = (cart: Cart): number => {
  const taxedPrice = cart.taxedPrice;

  if (!taxedPrice) {
    return 0;
  }

  return taxedPrice.totalTax?.centAmount ?? taxedPrice.totalGross.centAmount - taxedPrice.totalNet.centAmount;
};

/**
 * The shipping methods' names, such as `Ground, Express`, or undefined when there are none.
 */
const describeShipping = (shippingInfos: ShippingInfo[]): string | undefined => {
  const names = [...new Set(shippingInfos.map((shippingInfo) => shippingInfo.shippingMethodName))];

  return names.length > 0 ? names.join(', ') : undefined;
};

/**
 * The tax portions' names and rates, such as `NY 8.875%`, or undefined when there are none.
 */
const describeTax = (taxPortions: TaxPortion[]): string | undefined => {
  const portions = taxPortions.map((portion) => {
    const rate = `${Number((portion.rate * 100).toFixed(6))}%`;

    return portion.name ? `${portion.name} ${rate}` : rate;
  });

  return portions.length > 0 ? portions.join(', ') : undefined;
};

/**
 * A product attribute as text: the key of an enum, the locale's value of a localized text, or the value itself.
 */
const readTextAttribute = (attributes: Attribute[], name: string, locale: string): string | undefined => {
  const value = attributes.find((attribute) => attribute.name === name)?.value;

  if (typeof value === 'string') {
    return value === '' ? undefined : value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  if ('key' in value && typeof value.key === 'string') {
    return value.key;
  }

  return readLocalized(value, locale);
};

/**
 * A custom field value as a number: a number, or text that is one.
 */
const readNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }

  return undefined;
};

/**
 * The value of a localized text in a locale, else its first value that is not empty.
 */
const readLocalized = (value: object, locale: string): string | undefined => {
  const texts = value as Record<string, unknown>;
  const inLocale = texts[locale];

  if (typeof inLocale === 'string' && inLocale !== '') {
    return inLocale;
  }

  return Object.values(texts).find((text): text is string => typeof text === 'string' && text !== '');
};

/**
 * An amount in cents as a decimal number in the currency's major unit, divided by the currency's own power of ten and
 * free of floating point noise.
 */
const convertCentsToAmount = (cents: number, fractionDigits: number): number =>
  Number((cents / 10 ** fractionDigits).toFixed(fractionDigits));

/**
 * The sum of some numbers.
 */
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * The object without its undefined fields, so they are left out rather than sent empty.
 */
const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
