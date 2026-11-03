import type { CartTransfer } from '@core/services/types/punchout.type.js';
import { convertReturnCart } from '@tradecentric/converters/return-cart.converter.js';

describe('convertReturnCart', () => {
  test('it should map the cart and every line, with the external line id as the auxiliary id', () => {
    // Arrange
    const transfer: CartTransfer = {
      cartId: 'cart-12',
      currency: 'USD',
      total: 142.09,
      shipping: 10,
      shippingDescription: 'FedEx 2Day',
      tax: 8.64,
      taxDescription: 'TN 7%',
      lines: [
        {
          externalLineId: 'cart12-1',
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
    expect(returnCart).toStrictEqual({
      body: {
        total: 142.09,
        currency: 'USD',
        data: {
          edit_mode: 0,
          shipping: 10,
          shipping_description: 'FedEx 2Day',
          tax: 8.64,
          tax_description: 'TN 7%',
        },
        items: [
          {
            quantity: 3,
            supplierid: '45L017',
            supplierauxid: 'cart12-1',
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

  test('it should leave out what the cart does not carry', () => {
    // Arrange
    const transfer: CartTransfer = {
      cartId: 'cart-12',
      currency: 'EUR',
      total: 0.2,
      lines: [
        {
          externalLineId: 'cart12-1',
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
    expect(returnCart).toStrictEqual({
      body: {
        total: 0.2,
        currency: 'EUR',
        data: { edit_mode: 0 },
        items: [
          {
            quantity: 2,
            supplierid: 'SKU-1',
            supplierauxid: 'cart12-1',
            description: 'Washer',
            unitprice: 0.1,
            currency: 'EUR',
            uom: 'EA',
            classification: '31161800',
            language: 'de-DE',
          },
        ],
      },
    });
  });
});
