import {
  convertCustomLineItemMoneyAction,
  convertExternalPriceAction,
  convertPurchaseOrderCartDraft,
  convertPurchaseOrderCustomFields,
} from '@core/services/converters/purchase-order.converter.js';
import { aCart, aCustomLineItem, aLineItem, aShippingInfo, money, usd } from '@tests/helpers/cart.fixtures.js';
import { aCorePurchaseOrder, aPurchaseOrderLine } from '@tests/helpers/purchase-order.fixtures.js';

const originalCart = aCart({
  lineItems: [aLineItem({ id: 'li-1' }), aLineItem({ id: 'li-2', variant: { id: 1, sku: 'SKU-2' } })],
  customLineItems: [aCustomLineItem({ id: 'cli-1' })],
  customerId: 'cus-1',
  businessUnit: { typeId: 'business-unit', key: 'buyer-corp' },
  store: { typeId: 'store', key: 'b2b-us' },
  country: 'US',
  locale: 'en-US',
  shippingAddress: {
    country: 'US',
    city: 'Charlottesville',
    streetName: '3445 Seminole Trail #218',
  },
  billingAddress: {
    country: 'US',
    city: 'Charlottesville',
    streetName: 'Billing street 1',
  },
  shippingInfo: aShippingInfo({
    shippingMethod: { typeId: 'shipping-method', id: 'sm-ground' },
  }),
});

describe('convertPurchaseOrderCartDraft', () => {
  test("it should take the purchase order's currency, number and lines, and the original cart's customer context", () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({
          lineItemId: 'li-1',
          quantity: 2,
          sku: 'SKU-1',
        }),
        aPurchaseOrderLine({
          lineItemId: 'li-2',
          quantity: 5,
          sku: 'SKU-2',
        }),
      ],
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, originalCart);

    // Assert
    expect(draft).toMatchObject({
      currency: 'USD',
      customerId: 'cus-1',
      businessUnit: { typeId: 'business-unit', key: 'buyer-corp' },
      store: { typeId: 'store', key: 'b2b-us' },
      country: 'US',
      locale: 'en-US',
      purchaseOrderNumber: 'PO-123',
      origin: 'Merchant',
      shippingMethod: { typeId: 'shipping-method', id: 'sm-ground' },
      lineItems: [
        { key: 'li-1', sku: 'SKU-1', quantity: 2 },
        { key: 'li-2', sku: 'SKU-2', quantity: 5 },
      ],
    });
  });

  test('it should give the cart the custom fields it is given', () => {
    // Arrange
    const custom = { type: { typeId: 'type' as const, key: 'order-type' }, fields: { reference: '1001' } };
    const order = aCorePurchaseOrder();

    // Act
    const draft = convertPurchaseOrderCartDraft(order, originalCart, custom);

    // Assert
    expect(draft.custom).toEqual(custom);
  });

  test("it should ship to and bill the purchase order's addresses", () => {
    // Arrange
    const order = aCorePurchaseOrder({
      billingAddress: {
        id: 'HQ',
        name: 'Buyer Corp. Accounts Payable',
        streets: '1 Main St',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
        country: 'United States',
        countryCode: 'US',
      },
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, originalCart);

    // Assert
    expect(draft.shippingAddress).toEqual({
      externalId: 'Main',
      company: 'Main Office',
      streetName: '8401 Mayland Dr #5889',
      city: 'Richmond',
      state: 'VA',
      postalCode: '23294',
      country: 'US',
    });
    expect(draft.billingAddress).toEqual({
      externalId: 'HQ',
      company: 'Buyer Corp. Accounts Payable',
      streetName: '1 Main St',
      city: 'Austin',
      state: 'TX',
      postalCode: '78701',
      country: 'US',
    });
  });

  test("it should keep the original cart's addresses when the purchase order has none", () => {
    // Arrange
    const order = aCorePurchaseOrder({
      shippingAddress: undefined,
      billingAddress: undefined,
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, originalCart);

    // Assert
    expect(draft.shippingAddress).toEqual(originalCart.shippingAddress);
    expect(draft.billingAddress).toEqual(originalCart.billingAddress);
  });

  test('it should leave out what the original cart does not have', () => {
    // Arrange
    const bareCart = aCart({ customerId: undefined, locale: undefined });

    // Act
    const draft = convertPurchaseOrderCartDraft(aCorePurchaseOrder(), bareCart);

    // Assert
    expect(draft.customerId).toBeUndefined();
    expect(draft.businessUnit).toBeUndefined();
    expect(draft.store).toBeUndefined();
    expect(draft.country).toBeUndefined();
    expect(draft.locale).toBeUndefined();
    expect(draft.shippingMethod).toBeUndefined();
  });

  test("it should give a line item the supply channel, distribution channel, inventory mode and custom fields of the original cart's", () => {
    // Arrange
    const original = aCart({
      lineItems: [
        aLineItem({
          id: 'li-1',
          supplyChannel: { typeId: 'channel', id: 'ch-supply' },
          distributionChannel: { typeId: 'channel', id: 'ch-dist' },
          inventoryMode: 'ReserveOnOrder',
          custom: {
            type: { typeId: 'type', id: 'line-item-type' },
            fields: { leadTimeDays: 4 },
          },
        }),
      ],
    });
    const order = aCorePurchaseOrder({
      lineItems: [aPurchaseOrderLine({ lineItemId: 'li-1' })],
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, original);

    // Assert
    expect(draft.lineItems).toEqual([
      expect.objectContaining({
        key: 'li-1',
        supplyChannel: { typeId: 'channel', id: 'ch-supply' },
        distributionChannel: { typeId: 'channel', id: 'ch-dist' },
        inventoryMode: 'ReserveOnOrder',
        custom: {
          type: { typeId: 'type', id: 'line-item-type' },
          fields: { leadTimeDays: 4 },
        },
      }),
    ]);
  });

  test('it should keep the external price of a line item the original cart gave one', () => {
    // Arrange
    const original = aCart({
      lineItems: [
        aLineItem({
          id: 'li-1',
          priceMode: 'ExternalPrice',
          price: { id: 'price-1', value: usd(7700) },
        }),
      ],
    });
    const order = aCorePurchaseOrder({
      lineItems: [aPurchaseOrderLine({ lineItemId: 'li-1' })],
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, original);

    // Assert
    expect(draft.lineItems).toEqual([expect.objectContaining({ externalPrice: usd(7700) })]);
  });

  test('it should leave the key and the original data off a line that is not a line item of the original cart', () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({
          lineItemId: undefined,
          sku: 'SKU-9',
        }),
        aPurchaseOrderLine({ lineItemId: 'li-404', sku: 'SKU-8' }),
      ],
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, originalCart);

    // Assert
    expect(draft.lineItems).toEqual([
      { sku: 'SKU-9', quantity: 1 },
      { sku: 'SKU-8', quantity: 1 },
    ]);
  });

  test('it should build a custom line item from the one of the original cart its line points to', () => {
    // Arrange
    const original = aCart({
      customLineItems: [
        aCustomLineItem({
          id: 'cli-1',
          taxCategory: { typeId: 'tax-category', id: 'tc-1' },
          custom: {
            type: { typeId: 'type', id: 'cli-type' },
            fields: { reason: 'rush' },
          },
        }),
      ],
    });
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({
          lineItemId: 'cli-1',
          quantity: 3,
          unitPrice: usd(1200),
          sku: 'handling-fee',
        }),
      ],
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, original);

    // Assert
    expect(draft.lineItems).toEqual([]);
    expect(draft.customLineItems).toEqual([
      {
        key: 'cli-1',
        name: { 'en-US': 'Handling fee' },
        slug: 'handling-fee',
        quantity: 3,
        money: usd(1200),
        taxCategory: { typeId: 'tax-category', id: 'tc-1' },
        custom: {
          type: { typeId: 'type', id: 'cli-type' },
          fields: { reason: 'rush' },
        },
      },
    ]);
  });

  test("it should price a custom line item at the original cart's price when the purchase order line has none", () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lineItems: [
        aPurchaseOrderLine({
          lineItemId: 'cli-1',
          unitPrice: undefined,
          sku: 'handling-fee',
        }),
      ],
    });

    // Act
    const draft = convertPurchaseOrderCartDraft(order, originalCart);

    // Assert
    expect(draft.customLineItems).toEqual([expect.objectContaining({ money: usd(1000) })]);
  });
});

describe('convertExternalPriceAction', () => {
  test("it should set the unit price as an external price, in the line item's currency and fraction digits", () => {
    // Arrange
    const jpy = (centAmount: number) => money(centAmount, 'JPY', 0);
    const lineItem = aLineItem({
      id: 'li-1',
      price: { id: 'p-1', value: jpy(1500) },
      totalPrice: jpy(1500),
    });

    // Act
    const action = convertExternalPriceAction(lineItem, jpy(1400));

    // Assert
    expect(action).toEqual({
      action: 'setLineItemPrice',
      lineItemId: 'li-1',
      externalPrice: jpy(1400),
    });
  });
});

describe('convertCustomLineItemMoneyAction', () => {
  test('it should set the unit price on the custom line item, in its currency and fraction digits', () => {
    // Arrange
    const customLineItem = aCustomLineItem({
      id: 'cli-1',
      totalPrice: usd(1000),
    });

    // Act
    const action = convertCustomLineItemMoneyAction(customLineItem, usd(1200));

    // Assert
    expect(action).toEqual({
      action: 'changeCustomLineItemMoney',
      customLineItemId: 'cli-1',
      money: usd(1200),
    });
  });
});

describe('convertPurchaseOrderCustomFields', () => {
  test('it should copy each attribute the mapping names to its field of the type', () => {
    // Arrange
    const order = aCorePurchaseOrder({ externalId: '1001', externalSessionId: 'sess-9' });

    // Act
    const custom = convertPurchaseOrderCustomFields(order, 'order-type', {
      externalId: 'tradecentricorderid',
      externalSessionId: 'tradecentricsessionid',
    });

    // Assert
    expect(custom).toEqual({
      type: { typeId: 'type', key: 'order-type' },
      fields: { tradecentricorderid: '1001', tradecentricsessionid: 'sess-9' },
    });
  });

  test('it should leave out an attribute the purchase order lacks', () => {
    // Arrange
    const order = aCorePurchaseOrder({ externalSessionId: undefined });

    // Act
    const custom = convertPurchaseOrderCustomFields(order, 'order-type', {
      externalId: 'tradecentricorderid',
      externalSessionId: 'sessionref',
    });

    // Assert
    expect(custom?.fields).toEqual({ tradecentricorderid: '1001' });
  });

  test('it should give no custom fields when the mapping is empty', () => {
    // Act
    const custom = convertPurchaseOrderCustomFields(aCorePurchaseOrder(), 'order-type', {});

    // Assert
    expect(custom).toBeUndefined();
  });

  test('it should give no custom fields without a type key', () => {
    // Act
    const custom = convertPurchaseOrderCustomFields(aCorePurchaseOrder(), undefined, {
      externalId: 'tradecentricorderid',
    });

    // Assert
    expect(custom).toBeUndefined();
  });
});
