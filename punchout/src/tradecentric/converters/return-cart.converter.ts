import type { CartLine, CartTransfer } from '@core/services/types/punchout.type.js';
import type { ReturnCartItem, ReturnCartRequest } from '@tradecentric/clients/types/return-cart.type.js';

/**
 * Converts the cart the merchant transferred into TradeCentric's return cart. The total adds shipping and tax to the
 * lines.
 *
 * @param cart the cart, in the connector's types.
 */
export const convertReturnCart = (cart: CartTransfer): ReturnCartRequest => {
  const linesTotal = cart.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const total = roundToCurrency(linesTotal + (cart.shipping ?? 0) + (cart.tax ?? 0), cart.currency);
  const hasShippingOrTax = cart.shipping !== undefined || cart.tax !== undefined;

  return {
    body: {
      total,
      currency: cart.currency,
      data: hasShippingOrTax ? { shipping: cart.shipping, tax: cart.tax } : undefined,
      items: cart.lines.map((line) => convertReturnCartItem(line, cart.currency)),
    },
  };
};

/**
 * Converts one cart line into a return cart item. The merchant's line id travels as the auxiliary id, so it comes
 * back on the purchase order line.
 */
const convertReturnCartItem = (line: CartLine, currency: string): ReturnCartItem => ({
  quantity: line.quantity,
  supplierid: line.sku,
  supplierauxid: line.lineId,
  description: line.description,
  unitprice: line.unitPrice,
  currency,
  uom: line.unitOfMeasure,
  classification: line.classification,
  data: line.imageUrl ? { image_url: line.imageUrl } : undefined,
});

/**
 * Rounds an amount to the decimals of its currency (two for USD, none for JPY, three for KWD), so sums of decimal
 * prices do not carry floating point noise.
 */
const roundToCurrency = (amount: number, currency: string): number => {
  const decimals = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  const factor = 10 ** (decimals ?? 2);

  return Math.round(amount * factor) / factor;
};
