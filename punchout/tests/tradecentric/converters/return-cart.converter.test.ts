import { convertReturnCart } from '@tradecentric/converters/return-cart.converter.js';

describe('convertReturnCart', () => {
  test('it should map every line, keeping the merchant line id as the auxiliary id', () => {
    // Arrange
    const cart = {
      currency: 'USD',
      shipping: 10,
      tax: 8.64,
      lines: [
        {
          lineId: 'CART12-ITEM123',
          sku: '45L017',
          quantity: 3,
          unitPrice: 41.15,
          description: 'Low Arc Kitchen Faucet',
          unitOfMeasure: 'EA',
          classification: '56101720',
          imageUrl: 'https://shop.test/images/77-1206.jpg',
        },
      ],
    };

    // Act
    const returnCart = convertReturnCart(cart);

    // Assert
    expect(returnCart).toEqual({
      body: {
        total: 142.09,
        currency: 'USD',
        data: { shipping: 10, tax: 8.64 },
        items: [
          {
            quantity: 3,
            supplierid: '45L017',
            supplierauxid: 'CART12-ITEM123',
            description: 'Low Arc Kitchen Faucet',
            unitprice: 41.15,
            currency: 'USD',
            uom: 'EA',
            classification: '56101720',
            data: { image_url: 'https://shop.test/images/77-1206.jpg' },
          },
        ],
      },
    });
  });

  test('it should leave out what the cart does not carry', () => {
    // Arrange
    const cart = {
      currency: 'EUR',
      lines: [{ lineId: 'li-1', sku: 'SKU-1', quantity: 2, unitPrice: 0.1, description: 'Washer' }],
    };

    // Act
    const returnCart = convertReturnCart(cart);

    // Assert
    expect(returnCart).toEqual({
      body: {
        total: 0.2,
        currency: 'EUR',
        items: [
          {
            quantity: 2,
            supplierid: 'SKU-1',
            supplierauxid: 'li-1',
            description: 'Washer',
            unitprice: 0.1,
            currency: 'EUR',
          },
        ],
      },
    });
  });

  test.each([
    ['USD', 0.1, 3, 0.3],
    ['JPY', 100.4, 3, 301],
    ['KWD', 0.1235, 2, 0.247],
  ])('it should round the %s total to the decimals of the currency', (currency, unitPrice, quantity, total) => {
    // Arrange
    const cart = {
      currency,
      lines: [{ lineId: 'li-1', sku: 'SKU-1', quantity, unitPrice, description: 'Washer' }],
    };

    // Act
    const returnCart = convertReturnCart(cart);

    // Assert
    expect(returnCart.body.total).toBe(total);
  });
});
