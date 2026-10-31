import type { Cart } from '@commercetools/platform-sdk';
import { DEFAULT_PRODUCT_ATTRIBUTES } from '@core/config/config.js';
import { apportion, convertCartTransfer } from '@core/services/converters/cart-transfer.converter.js';
import type { CartTransfer } from '@core/services/types/punchout.type.js';
import {
  aCart,
  aCustomLineItem,
  aLineItem,
  aShippingInfo,
  aTaxedPrice,
  money,
  usd,
} from '@tests/helpers/cart.fixtures.js';

const options = { productAttributes: DEFAULT_PRODUCT_ATTRIBUTES };

const classified = { classification: '24101600' };

/**
 * Converts a cart with every line classified by the request, so the money can be asserted on its own.
 */
const convertClassified = (cart: Cart): CartTransfer =>
  convertCartTransfer(
    cart,
    {
      cartId: cart.id,
      lineItems: cart.lineItems.map((line) => ({ id: line.id, ...classified })),
      customLineItems: cart.customLineItems.map((line) => ({ id: line.id, ...classified })),
    },
    options,
  );

/**
 * The sum of the lines, shipping and tax of a transfer, in cents.
 */
const transferCents = (transfer: CartTransfer): number =>
  Math.round(
    100 *
      (transfer.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) +
        (transfer.shipping ?? 0) +
        (transfer.tax ?? 0)),
  );

describe('convertCartTransfer lines', () => {
  test('it should describe a line item from the cart', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          quantity: 2,
          totalPrice: usd(5000),
          variant: {
            id: 1,
            sku: 'HOOK-1',
            images: [{ url: 'https://cdn.test/hook.jpg', dimensions: { w: 100, h: 100 } }],
          },
        }),
      ],
    });

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer).toEqual({
      cartId: cart.id,
      currency: 'USD',
      total: 50,
      lines: [
        {
          externalLineId: 'a1b2c3d4e5f647118899aabbccddeeff-1',
          sku: 'HOOK-1',
          quantity: 2,
          unitPrice: 25,
          description: 'Crane hook',
          language: 'en-US',
          unitOfMeasure: 'EA',
          imageUrl: 'https://cdn.test/hook.jpg',
        },
      ],
    });
  });

  test('it should put the custom line items after the line items, with their slug as sku', () => {
    // Arrange
    const cart = aCart({ lineItems: [aLineItem()], customLineItems: [aCustomLineItem()] });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines.map((line) => [line.externalLineId, line.sku, line.description])).toEqual([
      ['a1b2c3d4e5f647118899aabbccddeeff-1', 'SKU-1', 'Crane hook'],
      ['a1b2c3d4e5f647118899aabbccddeeff-2', 'handling-fee', 'Handling fee'],
    ]);
  });

  test("it should read the descriptive fields from the product's attributes", () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          variant: {
            id: 1,
            sku: 'SKU-1',
            attributes: [
              { name: 'unit-of-measure', value: { key: 'BX', label: 'Box' } },
              { name: 'classification', value: '24101600' },
              { name: 'classification-domain', value: { key: 'ECLASS', label: { 'en-US': 'eCl@ss' } } },
              { name: 'manufacturer', value: { 'de-DE': 'Kran GmbH', 'en-US': 'Crane Inc.' } },
              { name: 'manufacturer-part-number', value: 'MPN-77' },
            ],
          },
        }),
      ],
    });

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      unitOfMeasure: 'BX',
      classification: '24101600',
      classificationDomain: 'ECLASS',
      manufacturer: 'Crane Inc.',
      manufacturerPartNumber: 'MPN-77',
    });
  });

  test("it should read the lead time from the line item's leadTimeDays custom field", () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          custom: { type: { typeId: 'type', id: 'line-item-type' }, fields: { leadTimeDays: 4 } },
        }),
      ],
    });

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer.lines[0]?.leadTimeDays).toBe(4);
  });

  test('it should not read the lead time from a product attribute', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ variant: { id: 1, sku: 'SKU-1', attributes: [{ name: 'lead-time-days', value: 3 }] } })],
    });

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer.lines[0]?.leadTimeDays).toBeUndefined();
  });

  test('it should read the attributes the configuration names', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          variant: {
            id: 1,
            sku: 'SKU-1',
            attributes: [
              { name: 'eclass', value: '27-02-01-01' },
              { name: 'sales-unit', value: 'PK' },
            ],
          },
        }),
      ],
    });
    const productAttributes = { ...DEFAULT_PRODUCT_ATTRIBUTES, classification: 'eclass', unitOfMeasure: 'sales-unit' };

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, { ...options, productAttributes });

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      unitOfMeasure: 'PK',
      classification: '27-02-01-01',
      classificationDomain: 'UNSPSC',
    });
  });

  test('it should prefer what the request says over the cart', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          variant: {
            id: 1,
            sku: 'SKU-1',
            attributes: [
              { name: 'classification', value: '24101600' },
              { name: 'unit-of-measure', value: 'BX' },
            ],
          },
        }),
      ],
      customLineItems: [aCustomLineItem()],
    });

    // Act
    const transfer = convertCartTransfer(
      cart,
      {
        cartId: cart.id,
        lineItems: [
          {
            id: 'li-1',
            description: 'Crane hook, 2 t',
            unitOfMeasure: 'EA',
            classification: '27-02',
            classificationDomain: 'ECLASS',
            manufacturer: 'Crane Inc.',
            manufacturerPartNumber: 'MPN-1',
            leadTimeDays: 5,
          },
        ],
        customLineItems: [{ id: 'cli-1', classification: '80141600', unitOfMeasure: 'LOT' }],
      },
      options,
    );

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      description: 'Crane hook, 2 t',
      unitOfMeasure: 'EA',
      classification: '27-02',
      classificationDomain: 'ECLASS',
      manufacturer: 'Crane Inc.',
      manufacturerPartNumber: 'MPN-1',
      leadTimeDays: 5,
    });
    expect(transfer.lines[1]).toMatchObject({
      unitOfMeasure: 'LOT',
      classification: '80141600',
      classificationDomain: 'UNSPSC',
    });
  });

  test('it should leave the classification domain out when the line has no classification', () => {
    // Arrange
    const cart = aCart();

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer.lines[0]?.classification).toBeUndefined();
    expect(transfer.lines[0]?.classificationDomain).toBeUndefined();
  });

  test("it should describe a line in the cart's locale when its name has a value in it", () => {
    // Arrange
    const cart = aCart({
      locale: 'de-DE',
      lineItems: [aLineItem({ name: { 'en-US': 'Crane hook', 'de-DE': 'Kranhaken' } })],
    });

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer.lines[0]).toMatchObject({ description: 'Kranhaken', language: 'de-DE' });
  });

  test.each([
    ['a locale its name has no value in', 'fr-FR'],
    ['a locale its name has an empty value in', 'de-DE'],
    ['no locale', undefined],
  ])('it should describe a line in the first English locale of its name when the cart has %s', (_case, locale) => {
    // Arrange
    const cart = aCart({
      locale,
      lineItems: [aLineItem({ name: { 'de-DE': '', en: '', 'en-GB': 'Crane hook', 'en-US': 'Crane hook (US)' } })],
    });

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer.lines[0]).toMatchObject({ description: 'Crane hook', language: 'en-GB' });
  });

  test('it should describe a line in the first locale of its name with a value when it has no English one', () => {
    // Arrange
    const cart = aCart({
      locale: 'en-US',
      lineItems: [aLineItem({ name: { 'de-DE': '', 'fr-FR': 'Crochet de grue', 'it-IT': 'Gancio per gru' } })],
    });

    // Act
    const transfer = convertCartTransfer(cart, { cartId: cart.id }, options);

    // Assert
    expect(transfer.lines[0]).toMatchObject({ description: 'Crochet de grue', language: 'fr-FR' });
  });

  test("it should prefer the request's description, in the language of the line's name", () => {
    // Arrange
    const lineItem = aLineItem({ name: { 'de-DE': 'Kranhaken' } });
    const cart = aCart({ locale: 'en-US', lineItems: [lineItem] });

    // Act
    const transfer = convertCartTransfer(
      cart,
      { cartId: cart.id, lineItems: [{ id: lineItem.id, description: 'Crane hook, 2 t' }] },
      options,
    );

    // Assert
    expect(transfer.lines[0]).toMatchObject({ description: 'Crane hook, 2 t', language: 'de-DE' });
  });
});

describe('convertCartTransfer shipping and tax', () => {
  test('it should leave shipping and tax out of a cart that has neither', () => {
    // Arrange
    const cart = aCart();

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).not.toHaveProperty('shipping');
    expect(transfer).not.toHaveProperty('tax');
  });

  test('it should take shipping and tax with their descriptions from the cart', () => {
    // Arrange
    const cart = aCart({
      totalPrice: usd(10500),
      taxedPrice: aTaxedPrice(10500, 11432, {
        taxPortions: [
          { name: 'NY', rate: 0.08875, amount: usd(932) },
          { rate: 0.0, amount: usd(0) },
        ],
      }),
      shippingInfo: aShippingInfo({ shippingMethodName: 'FedEx 2Day', price: usd(500) }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({
      total: 114.32,
      shipping: 5,
      shippingDescription: 'FedEx 2Day',
      tax: 9.32,
      taxDescription: 'NY 8.875%, 0%',
    });
    expect(transfer.lines[0]?.unitPrice).toBe(100);
  });

  test('it should prefer the descriptions the request gives', () => {
    // Arrange
    const cart = aCart({
      totalPrice: usd(10500),
      taxedPrice: aTaxedPrice(10500, 11432, { taxPortions: [{ name: 'NY', rate: 0.08875, amount: usd(932) }] }),
      shippingInfo: aShippingInfo(),
    });

    // Act
    const transfer = convertCartTransfer(
      cart,
      {
        cartId: cart.id,
        shippingDescription: 'Shipping estimate',
        taxDescription: 'Sales tax estimate',
      },
      options,
    );

    // Assert
    expect(transfer).toMatchObject({
      shippingDescription: 'Shipping estimate',
      taxDescription: 'Sales tax estimate',
    });
  });

  test('it should take the shipping that is charged after its discount', () => {
    // Arrange
    const cart = aCart({
      shippingInfo: aShippingInfo({ price: usd(500), discountedPrice: { value: usd(0), includedDiscounts: [] } }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.shipping).toBe(0);
  });

  test('it should take the net shipping when shipping includes tax', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ totalPrice: usd(11900) })],
      totalPrice: usd(13090),
      taxedPrice: aTaxedPrice(11000, 13090),
      shippingInfo: aShippingInfo({
        price: usd(1190),
        taxedPrice: { totalNet: usd(1000), totalGross: usd(1190), taxPortions: [] },
      }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({ shipping: 10, tax: 20.9, total: 130.9 });
    expect(transfer.lines[0]?.unitPrice).toBe(100);
  });

  test('it should add up the shipping of a cart shipped to several addresses', () => {
    // Arrange
    const address = { country: 'US' };
    const cart = aCart({
      shippingMode: 'Multiple',
      totalPrice: usd(10800),
      shipping: [
        {
          shippingKey: 'office',
          shippingAddress: address,
          shippingInfo: aShippingInfo({ shippingMethodName: 'Ground', price: usd(500) }),
        },
        {
          shippingKey: 'site',
          shippingAddress: address,
          shippingInfo: aShippingInfo({ shippingMethodName: 'Express', price: usd(300) }),
        },
      ],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({ shipping: 8, shippingDescription: 'Ground, Express' });
    expect(transfer.lines[0]?.unitPrice).toBe(100);
  });
});

describe('convertCartTransfer unit prices', () => {
  test('it should send a line at its price after its own discounts', () => {
    // Arrange
    const cart = aCart({ lineItems: [aLineItem({ quantity: 3, totalPrice: usd(24000) })] });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]?.unitPrice).toBe(80);
  });

  test('it should use the decimals of a zero-decimal currency', () => {
    // Arrange
    const yen = (amount: number) => money(amount, 'JPY', 0);
    const cart = aCart({
      lineItems: [aLineItem({ quantity: 2, price: { id: 'p', value: yen(1500) }, totalPrice: yen(3000) })],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({ currency: 'JPY', total: 3000 });
    expect(transfer.lines[0]?.unitPrice).toBe(1500);
  });

  test('it should spread a discount on the whole cart over the lines by value', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({ id: 'li-1', totalPrice: usd(3000) }),
        aLineItem({ id: 'li-2', quantity: 2, totalPrice: usd(2000) }),
      ],
      totalPrice: usd(4500),
      discountOnTotalPrice: { discountedAmount: usd(500), includedDiscounts: [] },
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines.map((line) => line.unitPrice)).toEqual([27, 9]);
    expect(transfer.total).toBe(45);
  });

  test('it should send prices that include tax as net prices', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ totalPrice: usd(11900) })],
      taxedPrice: aTaxedPrice(10000, 11900),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({ tax: 19, total: 119 });
    expect(transfer.lines[0]?.unitPrice).toBe(100);
  });

  test('it should carry the cart net under a gross rate with a discount on the whole cart', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ totalPrice: usd(11900) })],
      totalPrice: usd(10710),
      taxedPrice: aTaxedPrice(9000, 10710),
      discountOnTotalPrice: { discountedAmount: usd(1190), includedDiscounts: [] },
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]?.unitPrice).toBe(90);
    expect(transfer.tax).toBe(17.1);
  });

  test('it should add up to the gross total of a cart with tax included in its prices', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({ id: 'li-1', totalPrice: usd(11900) }),
        aLineItem({ id: 'li-2', quantity: 2, totalPrice: usd(11900) }),
      ],
      customLineItems: [aCustomLineItem({ totalPrice: usd(1190) })],
      totalPrice: usd(26180),
      taxedPrice: aTaxedPrice(22000, 26180),
      shippingInfo: aShippingInfo({
        price: usd(1190),
        taxedPrice: { totalNet: usd(1000), totalGross: usd(1190), taxPortions: [] },
      }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(Math.abs(transferCents(transfer) - 26180)).toBeLessThanOrEqual(1);
    expect(transfer.total).toBe(261.8);
  });

  test('it should add up to the total of a cart without a taxed price', () => {
    // Arrange
    const cart = aCart({ totalPrice: usd(10500), shippingInfo: aShippingInfo({ price: usd(500) }) });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).not.toHaveProperty('tax');
    expect(transferCents(transfer)).toBe(10500);
    expect(transfer.total).toBe(105);
  });
});

describe('apportion', () => {
  test('it should split by weight and add up, the last share taking the remainder', () => {
    // Act
    const shares = [apportion(1000, [3000, 2000]), apportion(100, [1, 1, 1]), apportion(0, [5, 5])];

    // Assert
    expect(shares).toEqual([
      [600, 400],
      [33, 33, 34],
      [0, 0],
    ]);
  });

  test('it should give everything to the last share when no weight is positive', () => {
    // Act
    const shares = [apportion(500, [0, 0]), apportion(500, [])];

    // Assert
    expect(shares).toEqual([[0, 500], []]);
  });
});
