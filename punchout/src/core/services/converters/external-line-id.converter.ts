/**
 * A cart id without dashes, a dash and a line number from 1, such as `a1b2c3d4e5f647118899aabbccddeeff-3`.
 */
const EXTERNAL_LINE_ID = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})-([1-9]\d*)$/;

/**
 * The cart and the line an external line id points to.
 */
export type CartLine = {
  cartId: string;
  lineNumber: number;
};

/**
 * The external line id of a transferred cart line: the cart id without dashes and the line's number. The gateway
 * sends it back on the purchase order line, so the purchase order can be traced back to the cart.
 *
 * @param cartId the commercetools cart id.
 * @param lineNumber the line's number in the transfer, from 1.
 */
export const convertToExternalLineId = (cartId: string, lineNumber: number): string =>
  `${cartId.replaceAll('-', '')}-${lineNumber}`;

/**
 * The cart id, with its dashes back, and the line number an external line id carries.
 *
 * @param externalLineId the id as the purchase order line carries it.
 * @returns undefined when the id is not one `convertToExternalLineId` builds.
 */
export const convertExternalLineIdToCartLine = (externalLineId: string): CartLine | undefined => {
  const match = EXTERNAL_LINE_ID.exec(externalLineId);

  if (!match) {
    return undefined;
  }

  const [, first, second, third, fourth, fifth, lineNumber] = match;

  return { cartId: [first, second, third, fourth, fifth].join('-'), lineNumber: Number(lineNumber) };
};
