import type { PunchoutCart } from '@core/services/types/punchout.type.js';
import { convertReturnCart } from '@tradecentric/converters/return-cart.converter.js';

describe('convertReturnCart', () => {
  test('it should map the cart and every line, with the external line id as the auxiliary id', () => {
    // Arrange
    const transfer: PunchoutCart = {
      cartId: 'cart-12',
      currency: 'USD',
      total: 142.09,
      shipping: { price: 10 },
      tax: { price: 8.64 },
      lines: [
        {
          id: 'li-1',
          sku: '45L017',
          quantity: 3,
          unitPrice: 41.15,
          description: 'Low Arc Kitchen Faucet',
          language: 'en-US',
          unitOfMeasure: 'EA',
          classification: '56101720',
          classificationScheme: 'UNSPSC',
          manufacturerName: 'Kissler & Co. Inc.',
          manufacturerPartNumber: '77-1206',
          leadTimeDays: 3,
          imageUrl: 'https://shop.test/images/77-1206.jpg',
        },
      ],
    };

    // Act
    const returnCart = convertReturnCart(transfer);

    // Assert
    expect(returnCart).toEqual({
      body: {
        total: 142.09,
        currency: 'USD',
        data: {
          edit_mode: 0,
          shipping: 10,
          tax: 8.64,
        },
        items: [
          {
            quantity: 3,
            supplierid: '45L017',
            supplierauxid: 'cart-12.li-1',
            description: 'Low Arc Kitchen Faucet',
            unitprice: 41.15,
            currency: 'USD',
            uom: 'EA',
            classification: '56101720',
            classdomain: 'UNSPSC',
            language: 'en-US',
            data: {
              manufacturer: 'Kissler & Co. Inc.',
              manufacturer_id: '77-1206',
              lead_time: 3,
              image_url: 'https://shop.test/images/77-1206.jpg',
            },
          },
        ],
      },
    });
  });

  test('it should fit the 100 characters TradeCentric accepts in the auxiliary id, with the ids of commercetools', () => {
    // Arrange
    const transfer: PunchoutCart = {
      cartId: 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff',
      currency: 'USD',
      total: 10,
      lines: [
        {
          id: '6a1c5f0e-6a38-4b1b-9a39-2d4c5a0b9f11',
          sku: 'SKU-1',
          quantity: 1,
          unitPrice: 10,
          description: 'Washer',
          language: 'en-US',
          unitOfMeasure: 'EA',
          classification: '31161800',
        },
      ],
    };

    // Act
    const returnCart = convertReturnCart(transfer);

    // Assert
    expect(returnCart.body.items[0]?.supplierauxid).toBe(
      'a1b2c3d4-e5f6-4711-8899-aabbccddeeff.6a1c5f0e-6a38-4b1b-9a39-2d4c5a0b9f11',
    );
    expect(returnCart.body.items[0]?.supplierauxid.length).toBeLessThanOrEqual(100);
  });

  test('it should send the classification and its scheme as null when the cart has none', () => {
    // Arrange
    const transfer: PunchoutCart = {
      cartId: 'cart-12',
      currency: 'USD',
      total: 10,
      lines: [
        {
          id: 'li-1',
          sku: 'SKU-1',
          quantity: 1,
          unitPrice: 10,
          description: 'Washer',
          language: 'en-US',
          unitOfMeasure: 'EA',
        },
      ],
    };

    // Act
    const returnCart = convertReturnCart(transfer);

    // Assert
    expect(returnCart.body.items[0]).toMatchObject({ uom: 'EA', classification: null, classdomain: null });
  });

  test('it should leave out what the cart does not carry', () => {
    // Arrange
    const transfer: PunchoutCart = {
      cartId: 'cart-12',
      currency: 'EUR',
      total: 0.2,
      lines: [
        {
          id: 'li-1',
          sku: 'SKU-1',
          quantity: 2,
          unitPrice: 0.1,
          description: 'Washer',
          language: 'de-DE',
          unitOfMeasure: 'EA',
          classification: '31161800',
        },
      ],
    };

    // Act
    const returnCart = convertReturnCart(transfer);

    // Assert
    expect(returnCart).toEqual({
      body: {
        total: 0.2,
        currency: 'EUR',
        data: { edit_mode: 0 },
        items: [
          {
            quantity: 2,
            supplierid: 'SKU-1',
            supplierauxid: 'cart-12.li-1',
            description: 'Washer',
            unitprice: 0.1,
            currency: 'EUR',
            uom: 'EA',
            classification: '31161800',
            classdomain: null,
            language: 'de-DE',
          },
        ],
      },
    });
  });
});
