import { aPurchaseOrder } from '@tests/helpers/tradecentric.fixtures.js';
import { convertPurchaseOrder } from '@tradecentric/converters/purchase-order.converter.js';

describe('convertPurchaseOrder', () => {
  test('it should map the purchase order', () => {
    // Arrange
    const request = aPurchaseOrder();

    // Act
    const order = convertPurchaseOrder(request);

    // Assert
    expect(order).toEqual({
      externalId: '12345678',
      poNumber: 'PO-123',
      type: 'new',
      cartId: 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff',
      amount: { centAmount: 14209, currencyCode: 'USD' },
      shipping: { price: { centAmount: 1009, currencyCode: 'USD' } },
      tax: { price: { centAmount: 864, currencyCode: 'USD' } },
      shippingAddress: {
        id: 'TN.04',
        name: 'Test Corp. - Nashville Branch',
        streets: '123 Test St.; Suite A',
        city: 'Nashville',
        state: 'TN',
        postalCode: '37011',
        country: 'United States',
        countryCode: 'US',
      },
      billingAddress: {
        id: 'TN.04',
        name: 'Test Corp. - Nashville Branch',
        streets: '123 Test St.; Suite A',
        city: 'Nashville',
        state: 'TN',
        postalCode: '37011',
        country: 'United States',
        countryCode: 'US',
      },
      lineItems: [
        {
          externalLineNumber: '101',
          quantity: 3,
          lineItemId: 'li-1',
          unitPrice: { centAmount: 4115, currencyCode: 'USD' },
          externalSessionId: 'abcde12345fghij',
          requestedDeliveryDate: '2022-12-25',
          comments: 'Please ship complete',
          product: { sku: '45L017', description: 'Low Arc Kitchen Faucet', unitOfMeasure: 'EA' },
        },
      ],
    });
  });

  test('it should get the cart and the cart line of each line from its supplier auxiliary id', () => {
    // Arrange
    const request = aPurchaseOrder();
    const [item] = request.items;
    request.items = [
      { ...item, supplier_aux_id: 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff.li-2' },
      { ...item, line_number: '102', supplier_aux_id: 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff.li-1' },
      { ...item, line_number: '103', supplier_aux_id: 'a-line-the-buyer-added' },
      { ...item, line_number: '104', supplier_aux_id: undefined },
    ] as typeof request.items;

    // Act
    const order = convertPurchaseOrder(request);

    // Assert
    expect(order.cartId).toBe('a1b2c3d4-e5f6-4711-8899-aabbccddeeff');
    expect(order.lineItems.map((line) => line.lineItemId)).toEqual(['li-2', 'li-1', undefined, undefined]);
  });

  test.each([
    ['an empty text', ''],
    ['a cart id without its dashes', 'a1b2c3d4e5f647118899aabbccddeeff.li-1'],
    ['a cart id that is too short', 'a1b2c3d4-e5f6-4711-8899-aabbccddee.li-1'],
    ['a cart id that is not hexadecimal', 'z1b2c3d4-e5f6-4711-8899-aabbccddeeff.li-1'],
    ['a dash for a separator', 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff-li-1'],
    ['no cart line id', 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff'],
    ['an empty cart line id', 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff.'],
  ])('it should not get a cart from a supplier auxiliary id with %s', (_case, supplierAuxId) => {
    // Arrange
    const request = aPurchaseOrder();
    request.items = request.items.map((item) => ({ ...item, supplier_aux_id: supplierAuxId }));

    // Act
    const order = convertPurchaseOrder(request);

    // Assert
    expect(order.cartId).toBeUndefined();
    expect(order.lineItems[0]?.lineItemId).toBeUndefined();
  });

  test('it should leave the cart out when no line carries a supplier auxiliary id of one', () => {
    // Arrange
    const request = aPurchaseOrder();
    request.items = request.items.map((item) => ({ ...item, supplier_aux_id: 'merchant-line-7' }));

    // Act
    const order = convertPurchaseOrder(request);

    // Assert
    expect(order.cartId).toBeUndefined();
    expect(order.lineItems[0]?.lineItemId).toBeUndefined();
  });

  test("it should convert amounts to cents in the currency's own fraction digits", () => {
    // Arrange
    const request = aPurchaseOrder();
    request.details.currency = 'JPY';
    request.details.total = 1400;
    request.details.shipping = 300;
    request.details.tax = undefined;
    request.items = request.items.map((item) => ({ ...item, currency: 'JPY', unitprice: 466 }));

    // Act
    const order = convertPurchaseOrder(request);

    // Assert
    expect(order.amount).toEqual({ centAmount: 1400, currencyCode: 'JPY' });
    expect(order.shipping?.price).toEqual({ centAmount: 300, currencyCode: 'JPY' });
    expect(order.lineItems[0]?.unitPrice).toEqual({ centAmount: 466, currencyCode: 'JPY' });
  });

  test('it should leave shipping and tax out when TradeCentric sends none', () => {
    // Arrange
    const request = aPurchaseOrder();
    request.details.shipping = undefined;
    request.details.tax = undefined;

    // Act
    const order = convertPurchaseOrder(request);

    // Assert
    expect(order.shipping).toBeUndefined();
    expect(order.tax).toBeUndefined();
  });

  test('it should never carry the shared secrets', () => {
    // Arrange
    const request = aPurchaseOrder();

    // Act
    const order = convertPurchaseOrder(request);

    // Assert
    expect(JSON.stringify(order)).not.toContain('abracadabra');
    expect(JSON.stringify(order)).not.toContain('password');
  });
});
