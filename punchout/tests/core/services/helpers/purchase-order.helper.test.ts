import {
  detectLineItemAdded,
  detectLineItemPriceMismatch,
  detectLineItemQuantityMismatch,
  detectLineItemRemoved,
  detectMissingShippingAddress,
  detectMissingShippingMethod,
  detectPurchaseOrderIssues,
  findOrderLine,
  findPurchaseOrderLinesOutsideCart,
  matchLineItemExpectedPrice,
} from '@core/services/helpers/purchase-order.helper.js';
import { PurchaseOrderIssueCode } from '@core/services/types/punchout.type.js';
import { aCart, aCustomLineItem, aLineItem, aShippingInfo, aTaxedPrice, usd } from '@tests/helpers/cart.fixtures.js';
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

describe('detectLineItemPriceMismatch', () => {
  const newCart = aCart({
    lineItems: [
      aLineItem({ id: 'new-li-1', key: 'li-1' }),
      aLineItem({ id: 'new-li-2', key: 'li-2', price: { id: 'price-2', value: usd(5000) }, totalPrice: usd(5000) }),
    ],
    customLineItems: [aCustomLineItem({ id: 'new-cli-1', key: 'cli-1' })],
  });

  test('it should name the original cart lines whose purchase order price is not the new cart price', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1', unitPrice: usd(9000) }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: 'li-2', unitPrice: usd(5000) }),
        aPurchaseOrderLine({ externalLineNumber: '3', lineItemId: 'cli-1', unitPrice: usd(1200) }),
      ],
    });

    // Act
    const issue = detectLineItemPriceMismatch(order, newCart);

    // Assert
    expect(issue).toEqual({ code: PurchaseOrderIssueCode.LineItemPriceMismatch, lineItemIds: ['li-1', 'cli-1'] });
  });

  test('it should find none when every price matches or the purchase order gives none', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1', unitPrice: usd(10000) }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: 'li-2', unitPrice: undefined }),
        aPurchaseOrderLine({ externalLineNumber: '3', lineItemId: 'cli-1', unitPrice: usd(1000) }),
      ],
    });

    // Act
    const issue = detectLineItemPriceMismatch(order, newCart);

    // Assert
    expect(issue).toBeUndefined();
  });
});

describe('detectLineItemQuantityMismatch', () => {
  test('it should name the original cart lines the purchase order keeps with another quantity', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1', quantity: 3 }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: 'li-2' }),
        aPurchaseOrderLine({ externalLineNumber: '3', lineItemId: 'cli-1', quantity: 0 }),
      ],
    });

    // Act
    const issue = detectLineItemQuantityMismatch(order, originalCart);

    // Assert
    expect(issue).toEqual({ code: PurchaseOrderIssueCode.LineItemQuantityMismatch, lineItemIds: ['li-1', 'cli-1'] });
  });

  test('it should add up the purchase order lines that come from the same cart line', () => {
    // Arrange
    const cart = aCart({ lineItems: [aLineItem({ id: 'li-1', quantity: 5 })] });
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1', quantity: 2 }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: 'li-1', quantity: 3 }),
      ],
    });

    // Act
    const issue = detectLineItemQuantityMismatch(order, cart);

    // Assert
    expect(issue).toBeUndefined();
  });

  test('it should not count a line the purchase order removed or added', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1' }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: undefined, quantity: 7 }),
      ],
    });

    // Act
    const issue = detectLineItemQuantityMismatch(order, originalCart);

    // Assert
    expect(issue).toBeUndefined();
  });
});

describe('detectLineItemRemoved', () => {
  test('it should name the original cart lines the purchase order does not have', () => {
    // Arrange
    const order = aCorePurchaseOrder({ lineItems: [aPurchaseOrderLine({ lineItemId: 'li-1' })] });

    // Act
    const issue = detectLineItemRemoved(order, originalCart);

    // Assert
    expect(issue).toEqual({ code: PurchaseOrderIssueCode.LineItemRemoved, lineItemIds: ['li-2', 'cli-1'] });
  });

  test('it should find none when every original cart line has a purchase order line', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1' }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: 'li-2' }),
        aPurchaseOrderLine({ externalLineNumber: '3', lineItemId: 'cli-1' }),
      ],
    });

    // Act
    const issue = detectLineItemRemoved(order, originalCart);

    // Assert
    expect(issue).toBeUndefined();
  });
});

describe('detectLineItemAdded', () => {
  test('it should name the purchase order lines that are no line of the original cart', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1' }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: undefined }),
        aPurchaseOrderLine({ externalLineNumber: '3', lineItemId: 'li-404' }),
      ],
    });

    // Act
    const issue = detectLineItemAdded(order, originalCart);

    // Assert
    expect(issue).toEqual({ code: PurchaseOrderIssueCode.LineItemAdded, externalLineNumbers: ['2', '3'] });
  });

  test('it should find none when every purchase order line comes from the original cart', () => {
    // Arrange
    const order = aCorePurchaseOrder({ lineItems: [aPurchaseOrderLine({ lineItemId: 'li-2' })] });

    // Act
    const issue = detectLineItemAdded(order, originalCart);

    // Assert
    expect(issue).toBeUndefined();
  });
});

describe('detectMissingShippingAddress', () => {
  test('it should find the new cart has no shipping address', () => {
    // Act
    const issue = detectMissingShippingAddress(aCart());

    // Assert
    expect(issue).toEqual({ code: PurchaseOrderIssueCode.MissingShippingAddress });
  });

  test('it should find none when the new cart has a shipping address', () => {
    // Act
    const issue = detectMissingShippingAddress(aCart({ shippingAddress: { country: 'US' } }));

    // Assert
    expect(issue).toBeUndefined();
  });
});

describe('detectMissingShippingMethod', () => {
  test('it should find the new cart has no shipping method', () => {
    // Act
    const issue = detectMissingShippingMethod(aCart());

    // Assert
    expect(issue).toEqual({ code: PurchaseOrderIssueCode.MissingShippingMethod });
  });

  test('it should find none when the new cart has a shipping method', () => {
    // Arrange
    const cart = aCart({
      shippingInfo: aShippingInfo({ shippingMethod: { typeId: 'shipping-method', id: 'ground' } }),
    });

    // Act
    const issue = detectMissingShippingMethod(cart);

    // Assert
    expect(issue).toBeUndefined();
  });
});

describe('detectPurchaseOrderIssues', () => {
  test('it should collect every issue it detects, in a fixed order', () => {
    // Arrange
    const cart = aCart({ lineItems: [aLineItem({ id: 'new-li-1', key: 'li-1' })] });
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({ lineItemId: 'li-1', quantity: 2, unitPrice: usd(9000) }),
        aPurchaseOrderLine({ externalLineNumber: '2', lineItemId: undefined }),
      ],
    });

    // Act
    const issues = detectPurchaseOrderIssues(order, originalCart, cart);

    // Assert
    expect(issues).toEqual([
      { code: PurchaseOrderIssueCode.LineItemPriceMismatch, lineItemIds: ['li-1'] },
      { code: PurchaseOrderIssueCode.LineItemQuantityMismatch, lineItemIds: ['li-1'] },
      { code: PurchaseOrderIssueCode.LineItemRemoved, lineItemIds: ['li-2', 'cli-1'] },
      { code: PurchaseOrderIssueCode.LineItemAdded, externalLineNumbers: ['2'] },
      { code: PurchaseOrderIssueCode.MissingShippingAddress },
      { code: PurchaseOrderIssueCode.MissingShippingMethod },
    ]);
  });

  test('it should find none in a purchase order that matches a complete cart', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ id: 'new-li-1', key: 'li-1' })],
      shippingAddress: { country: 'US' },
      shippingInfo: aShippingInfo({ shippingMethod: { typeId: 'shipping-method', id: 'ground' } }),
    });
    const order = aCorePurchaseOrder({ lineItems: [aPurchaseOrderLine({ lineItemId: 'li-1' })] });

    // Act
    const issues = detectPurchaseOrderIssues(order, aCart(), cart);

    // Assert
    expect(issues).toEqual([]);
  });
});
