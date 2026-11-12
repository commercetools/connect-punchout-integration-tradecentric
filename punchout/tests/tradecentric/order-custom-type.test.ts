import { convertOrderCustomFields } from '@tradecentric/order-custom-type.js';

describe('convertOrderCustomFields', () => {
  test('it should set the TradeCentric order id on the type', () => {
    // Act
    const custom = convertOrderCustomFields('merchant-order', '1001');

    // Assert
    expect(custom).toEqual({
      type: { typeId: 'type', key: 'merchant-order' },
      fields: { tradecentricorderid: '1001' },
    });
  });
});
