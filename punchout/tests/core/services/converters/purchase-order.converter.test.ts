import {
  convertExternalPriceActions,
  convertPurchaseOrderCartDraft,
} from '@core/services/converters/purchase-order.converter.js';
import { aCart, aLineItem, aShippingInfo, money, usd } from '@tests/helpers/cart.fixtures.js';
import { aCorePurchaseOrder, aPurchaseOrderLine } from '@tests/helpers/purchase-order.fixtures.js';

const originalCart = aCart({
  customerId: 'cus-1',
  businessUnit: { typeId: 'business-unit', key: 'buyer-corp' },
  store: { typeId: 'store', key: 'b2b-us' },
  country: 'US',
  locale: 'en-US',
  shippingAddress: { country: 'US', city: 'Charlottesville', streetName: '3445 Seminole Trail #218' },
  billingAddress: { country: 'US', city: 'Charlottesville', streetName: 'Billing street 1' },
  shippingInfo: aShippingInfo({ shippingMethod: { typeId: 'shipping-method', id: 'sm-ground' } }),
});

describe('convertPurchaseOrderCartDraft', () => {
  test("it should take the purchase order's currency, number and lines, and the original cart's customer context", () => {
    // Arrange
    const order = aCorePurchaseOrder({
      lines: [aPurchaseOrderLine({ sku: 'SKU-1', quantity: 2 }), aPurchaseOrderLine({ sku: 'SKU-2', quantity: 5 })],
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
        { key: 'line-1', sku: 'SKU-1', quantity: 2 },
        { key: 'line-2', sku: 'SKU-2', quantity: 5 },
      ],
    });
  });

  test("it should ship to and bill the purchase order's addresses", () => {
    // Arrange
    const order = aCorePurchaseOrder({
      billTo: {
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
    const order = aCorePurchaseOrder({ shipTo: undefined, billTo: undefined });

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
});

describe('convertExternalPriceActions', () => {
  test('it should set the purchase order price on a line whose net unit price differs', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ id: 'li-1', key: 'line-1', quantity: 2, totalPrice: usd(20000) })],
    });
    const order = aCorePurchaseOrder({ lines: [aPurchaseOrderLine({ quantity: 2, unitPrice: 95.5 })] });

    // Act
    const actions = convertExternalPriceActions(cart, order);

    // Assert
    expect(actions).toEqual([{ action: 'setLineItemPrice', lineItemId: 'li-1', externalPrice: usd(9550) }]);
  });

  test('it should leave a line whose net unit price is the purchase order price', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ id: 'li-1', key: 'line-1', quantity: 3, totalPrice: usd(30000) })],
    });
    const order = aCorePurchaseOrder({ lines: [aPurchaseOrderLine({ quantity: 3, unitPrice: 100 })] });

    // Act
    const actions = convertExternalPriceActions(cart, order);

    // Assert
    expect(actions).toEqual([]);
  });

  test('it should compare the net price when the line has a taxed price', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          id: 'li-1',
          key: 'line-1',
          totalPrice: usd(10800),
          taxedPrice: { totalNet: usd(10000), totalGross: usd(10800), totalTax: usd(800), taxPortions: [] },
        }),
      ],
    });
    const order = aCorePurchaseOrder({ lines: [aPurchaseOrderLine({ unitPrice: 100 })] });

    // Act
    const actions = convertExternalPriceActions(cart, order);

    // Assert
    expect(actions).toEqual([]);
  });

  test("it should compare in the currency's own fraction digits", () => {
    // Arrange
    const jpy = (centAmount: number) => money(centAmount, 'JPY', 0);
    const cart = aCart({
      lineItems: [
        aLineItem({ id: 'li-1', key: 'line-1', price: { id: 'p-1', value: jpy(1500) }, totalPrice: jpy(1500) }),
      ],
    });
    const order = aCorePurchaseOrder({ currency: 'JPY', lines: [aPurchaseOrderLine({ unitPrice: 1400 })] });

    // Act
    const actions = convertExternalPriceActions(cart, order);

    // Assert
    expect(actions).toEqual([{ action: 'setLineItemPrice', lineItemId: 'li-1', externalPrice: jpy(1400) }]);
  });

  test('it should match each purchase order line to the line item with its key', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({ id: 'li-b', key: 'line-2', variant: { id: 1, sku: 'SKU-2' } }),
        aLineItem({ id: 'li-a', key: 'line-1' }),
      ],
    });
    const order = aCorePurchaseOrder({
      lines: [aPurchaseOrderLine({ unitPrice: 100 }), aPurchaseOrderLine({ sku: 'SKU-2', unitPrice: 80 })],
    });

    // Act
    const actions = convertExternalPriceActions(cart, order);

    // Assert
    expect(actions).toEqual([{ action: 'setLineItemPrice', lineItemId: 'li-b', externalPrice: usd(8000) }]);
  });

  test('it should leave a purchase order line without a unit price', () => {
    // Arrange
    const cart = aCart({ lineItems: [aLineItem({ id: 'li-1', key: 'line-1' })] });
    const order = aCorePurchaseOrder({ lines: [aPurchaseOrderLine({ unitPrice: undefined })] });

    // Act
    const actions = convertExternalPriceActions(cart, order);

    // Assert
    expect(actions).toEqual([]);
  });
});
