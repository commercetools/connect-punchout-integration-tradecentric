import {
  findOrderLine,
  findPurchaseOrderLinesOutsideCart,
  matchLineItemExpectedPrice,
} from '@core/services/helpers/purchase-order.helper.js';
import { aCart, aCustomLineItem, aLineItem, aTaxedPrice, usd } from '@tests/helpers/cart.fixtures.js';
import { aCorePurchaseOrder, aPurchaseOrderLine } from '@tests/helpers/purchase-order.fixtures.js';

const originalCart = aCart({
  lineItems: [aLineItem({ id: 'li-1' }), aLineItem({ id: 'li-2', variant: { id: 1, sku: 'SKU-2' } })],
  customLineItems: [aCustomLineItem({ id: 'cli-1' })],
});

describe('findPurchaseOrderLinesOutsideCart', () => {
  test('it should name the lines that are neither a line item nor a custom line item of the cart', () => {
    // Arrange
    const outsideLine = aPurchaseOrderLine({
      externalLineNumber: '3',
      lineItemId: 'li-404',
    });
    const withoutIdLine = aPurchaseOrderLine({
      externalLineNumber: '4',
      lineItemId: undefined,
    });
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ externalLineNumber: '1', lineItemId: 'li-1' }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: 'cli-1' }),
        outsideLine,
        withoutIdLine,
      ],
    });

    // Act
    const lines = findPurchaseOrderLinesOutsideCart(order, originalCart);

    // Assert
    expect(lines).toEqual([outsideLine, withoutIdLine]);
  });

  test('it should answer none when every line comes from the cart', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [aPurchaseOrderLine({ lineItemId: 'li-2' })],
    });

    // Act
    const lines = findPurchaseOrderLinesOutsideCart(order, originalCart);

    // Assert
    expect(lines).toEqual([]);
  });
});

describe('matchLineItemExpectedPrice', () => {
  test('it should match when the net price of one unit is the expected one', () => {
    // Arrange
    const lineItem = aLineItem({ quantity: 3, totalPrice: usd(30000) });

    // Act
    const matches = matchLineItemExpectedPrice(lineItem, usd(10000));

    // Assert
    expect(matches).toBe(true);
  });

  test('it should not match when the net price of one unit is another', () => {
    // Arrange
    const lineItem = aLineItem({ quantity: 2, totalPrice: usd(20000) });

    // Act
    const matches = matchLineItemExpectedPrice(lineItem, usd(9550));

    // Assert
    expect(matches).toBe(false);
  });

  test('it should compare the net price when the line item has a taxed price', () => {
    // Arrange
    const lineItem = aLineItem({
      totalPrice: usd(10800),
      taxedPrice: aTaxedPrice(10000, 10800),
    });

    // Act
    const matches = matchLineItemExpectedPrice(lineItem, usd(10000));

    // Assert
    expect(matches).toBe(true);
  });
});

describe('findOrderLine', () => {
  test('it should answer the purchase order line that came from the line item with the id', () => {
    // Arrange
    const line = aPurchaseOrderLine({ lineItemId: 'li-2' });
    const order = aCorePurchaseOrder({
      lineItems: [aPurchaseOrderLine({ lineItemId: 'li-1' }), line],
    });

    // Act
    const found = findOrderLine(order, 'li-2');

    // Assert
    expect(found).toBe(line);
  });

  test('it should answer none when no line came from it, or there is no id', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [aPurchaseOrderLine({ lineItemId: undefined })],
    });

    // Act
    const answers = [findOrderLine(order, 'li-404'), findOrderLine(order, undefined)];

    // Assert
    expect(answers).toEqual([undefined, undefined]);
  });
});
