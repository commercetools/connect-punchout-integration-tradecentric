import { convertOrderHookRequest } from '@core/services/converters/order-hook.converter.js';
import { PurchaseOrderIssueCode } from '@core/services/types/punchout.type.js';
import { aCart } from '@tests/helpers/cart.fixtures.js';
import { aCorePurchaseOrder } from '@tests/helpers/purchase-order.fixtures.js';

describe('convertOrderHookRequest', () => {
  test('it should send the ids of the original cart and the new cart, the issues and the purchase order', () => {
    // Arrange
    const originalCart = aCart({ id: 'original-cart-1' });
    const cart = aCart({ id: 'new-cart-1' });
    const order = aCorePurchaseOrder();
    const issues = [{ code: PurchaseOrderIssueCode.LineItemPriceMismatch, lineItemIds: ['li-1'] }];

    // Act
    const request = convertOrderHookRequest(originalCart, cart, issues, order);

    // Assert
    expect(request).toEqual({
      originalCartId: 'original-cart-1',
      cartId: 'new-cart-1',
      issues,
      purchaseOrder: order,
    });
  });

  test('it should leave the custom fields out of the purchase order, because the new cart has them', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      custom: { type: { typeId: 'type', key: 'order-type' }, fields: { reference: '1001' } },
    });

    // Act
    const request = convertOrderHookRequest(aCart(), aCart({ id: 'new-cart-1' }), [], order);

    // Assert
    expect(request.purchaseOrder).not.toHaveProperty('custom');
  });

  test('it should send an empty list of issues when the connector detected none', () => {
    // Act
    const request = convertOrderHookRequest(aCart(), aCart({ id: 'new-cart-1' }), [], aCorePurchaseOrder());

    // Assert
    expect(request.issues).toEqual([]);
  });

  test('it should not send the carts themselves', () => {
    // Act
    const request = convertOrderHookRequest(aCart(), aCart({ id: 'new-cart-1' }), [], aCorePurchaseOrder());

    // Assert
    expect(Object.keys(request).sort()).toEqual(['cartId', 'issues', 'originalCartId', 'purchaseOrder']);
  });
});
