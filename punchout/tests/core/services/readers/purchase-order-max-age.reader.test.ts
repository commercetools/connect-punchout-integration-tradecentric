import { readPurchaseOrderMaxAgeDays } from '@core/services/readers/purchase-order-max-age.reader.js';
import { aCart } from '@tests/helpers/cart.fixtures.js';

const withCustomFields = (fields: Record<string, unknown>) =>
  aCart({ custom: { type: { typeId: 'type', id: 'cart-type' }, fields } });

describe('readPurchaseOrderMaxAgeDays', () => {
  test('it should read the days from the cart custom field purchaseOrderMaxAgeDays', () => {
    // Act
    const days = readPurchaseOrderMaxAgeDays(withCustomFields({ purchaseOrderMaxAgeDays: 14 }));

    // Assert
    expect(days).toBe(14);
  });

  test.each([
    ['a cart without custom fields', aCart()],
    ['a cart without the field', withCustomFields({ other: 1 })],
    ['zero', withCustomFields({ purchaseOrderMaxAgeDays: 0 })],
    ['a negative number', withCustomFields({ purchaseOrderMaxAgeDays: -3 })],
    ['a fraction', withCustomFields({ purchaseOrderMaxAgeDays: 1.5 })],
    ['a text', withCustomFields({ purchaseOrderMaxAgeDays: '14' })],
    ['an object', withCustomFields({ purchaseOrderMaxAgeDays: { days: 14 } })],
  ])('it should leave the days out for %s, so the default applies', (_case, cart) => {
    // Act
    const days = readPurchaseOrderMaxAgeDays(cart);

    // Assert
    expect(days).toBeUndefined();
  });
});
