import type {
  Cart,
  CentPrecisionMoney,
  CustomLineItem,
  LineItem,
  Order,
  ShippingInfo,
  TaxedPrice,
} from '@commercetools/platform-sdk';

/**
 * An amount in cents of a currency, as commercetools returns it.
 */
export const money = (centAmount: number, currencyCode = 'USD', fractionDigits = 2): CentPrecisionMoney => ({
  type: 'centPrecision',
  centAmount,
  currencyCode,
  fractionDigits,
});

/**
 * Dollars, in cents.
 */
export const usd = (centAmount: number): CentPrecisionMoney => money(centAmount);

/**
 * A line item of one unit at 100.00 USD, unless overridden.
 */
export const aLineItem = (overrides: Partial<LineItem> = {}): LineItem => ({
  id: 'li-1',
  productId: 'prod-1',
  name: { 'en-US': 'Crane hook' },
  productType: { typeId: 'product-type', id: 'pt-1' },
  variant: { id: 1, sku: 'SKU-1' },
  price: { id: 'price-1', value: usd(10000) },
  quantity: 1,
  totalPrice: usd(10000),
  discountedPricePerQuantity: [],
  taxedPricePortions: [],
  state: [],
  perMethodTaxRate: [],
  priceMode: 'Platform',
  lineItemMode: 'Standard',
  ...overrides,
});

/**
 * A custom line item of one unit at 10.00 USD, unless overridden.
 */
export const aCustomLineItem = (overrides: Partial<CustomLineItem> = {}): CustomLineItem => ({
  id: 'cli-1',
  name: { 'en-US': 'Handling fee' },
  money: usd(1000),
  totalPrice: usd(1000),
  slug: 'handling-fee',
  quantity: 1,
  state: [],
  taxedPricePortions: [],
  perMethodTaxRate: [],
  discountedPricePerQuantity: [],
  priceMode: 'Standard',
  ...overrides,
});

/**
 * The shipping of a cart at a price, before tax.
 */
export const aShippingInfo = (overrides: Partial<ShippingInfo> = {}): ShippingInfo => ({
  shippingMethodName: 'Ground',
  price: usd(500),
  shippingRate: { price: usd(500), tiers: [] },
  shippingMethodState: 'MatchesCart',
  ...overrides,
});

/**
 * A cart's taxed price from its net and gross, in cents.
 */
export const aTaxedPrice = (net: number, gross: number, overrides: Partial<TaxedPrice> = {}): TaxedPrice => ({
  totalNet: usd(net),
  totalGross: usd(gross),
  totalTax: usd(gross - net),
  taxPortions: [],
  ...overrides,
});

/**
 * An active cart of the customer `cus-1` with the given line items, whose total is the sum of their totals.
 */
export const aCart = (overrides: Partial<Cart> = {}): Cart => {
  const lineItems = overrides.lineItems ?? [aLineItem()];
  const customLineItems = overrides.customLineItems ?? [];
  const total = [...lineItems, ...customLineItems].reduce((sum, line) => sum + line.totalPrice.centAmount, 0);
  const currencyCode = lineItems[0]?.totalPrice.currencyCode ?? 'USD';
  const fractionDigits = lineItems[0]?.totalPrice.fractionDigits ?? 2;

  return {
    id: 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff',
    version: 1,
    customerId: 'cus-1',
    lineItems,
    customLineItems,
    totalPrice: money(total, currencyCode, fractionDigits),
    taxMode: 'Platform',
    priceRoundingMode: 'HalfEven',
    taxRoundingMode: 'HalfEven',
    taxCalculationMode: 'LineItemLevel',
    inventoryMode: 'None',
    cartState: 'Active',
    shippingMode: 'Single',
    shipping: [],
    itemShippingAddresses: [],
    discountCodes: [],
    directDiscounts: [],
    refusedGifts: [],
    origin: 'Customer',
    locale: 'en-US',
    createdAt: '2026-10-28T10:00:00.000Z',
    lastModifiedAt: '2026-10-28T10:00:00.000Z',
    ...overrides,
  };
};

/**
 * An open order with the given fields, created from a cart of one line item.
 */
export const anOrder = (overrides: Partial<Order> = {}): Order => ({
  id: 'order-1',
  version: 1,
  lineItems: [aLineItem()],
  customLineItems: [],
  totalPrice: usd(10000),
  shippingMode: 'Single',
  shipping: [],
  refusedGifts: [],
  origin: 'Merchant',
  orderState: 'Open',
  syncInfo: [],
  createdAt: '2026-10-30T10:00:00.000Z',
  lastModifiedAt: '2026-10-30T10:00:00.000Z',
  ...overrides,
});
