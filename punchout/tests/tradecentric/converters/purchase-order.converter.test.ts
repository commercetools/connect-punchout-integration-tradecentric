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
      orderDate: '2022-11-18',
      type: 'new',
      currency: 'USD',
      total: 142.09,
      shipTo: {
        id: 'TN.04',
        name: 'Test Corp. - Nashville Branch',
        streets: '123 Test St.; Suite A',
        city: 'Nashville',
        state: 'TN',
        postalCode: '37011',
        country: 'United States',
        countryCode: 'US',
      },
      billTo: {
        id: 'TN.04',
        name: 'Test Corp. - Nashville Branch',
        streets: '123 Test St.; Suite A',
        city: 'Nashville',
        state: 'TN',
        postalCode: '37011',
        country: 'United States',
        countryCode: 'US',
      },
      contact: { name: 'Contact Name', email: 'contact@buyer.com', phone: '888-555-1234' },
      lines: [
        {
          lineNumber: '101',
          quantity: 3,
          sku: '45L017',
          lineId: 'CART12-ITEM123',
          unitPrice: 41.15,
          description: 'Low Arc Kitchen Faucet',
          unitOfMeasure: 'EA',
          externalSessionId: 'abcde12345fghij',
          requestedDeliveryDate: '2022-12-25',
          comments: 'Please ship complete',
        },
      ],
      extras: {
        mode: 'production',
        payloadId: '93369535150910.10.57.136',
        from: { domain: 'NetworkID', identity: 'TEST_CORP' },
        to: { domain: 'NetworkID', identity: 'SUPPLIER_INC' },
        shipping: 10.09,
        tax: 8.64,
      },
    });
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
