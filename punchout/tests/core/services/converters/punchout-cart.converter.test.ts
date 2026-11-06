import type { Cart, CustomLineItem, LineItem, TypeReference } from '@commercetools/platform-sdk';
import { getLogger } from '@core/libs/logger/get-logger.js';
import { convertPunchoutCart } from '@core/services/converters/punchout-cart.converter.js';
import type { PunchoutCart, PunchoutCartDraft } from '@core/services/types/punchout.type.js';
import {
  aCart,
  aCustomLineItem,
  aLineItem,
  aShippingInfo,
  aTaxedPrice,
  money,
  usd,
} from '@tests/helpers/cart.fixtures.js';
import { fakeLogger } from '@tests/helpers/server.helper.js';

/**
 * A line item that holds the given values the way commercetools does: in the attributes of its variant, and its lead
 * time in a custom field.
 */
const aLineItemHolding = (values: Record<string, unknown>, overrides: Partial<LineItem> = {}): LineItem => {
  const { leadTimeDays, ...attributes } = values;

  return aLineItem({
    variant: {
      id: 1,
      sku: 'SKU-1',
      attributes: Object.entries(attributes).map(([name, value]) => ({
        name,
        value,
      })),
    },
    custom: leadTimeDays === undefined ? undefined : { type: aTypeReference(), fields: { leadTimeDays } },
    ...overrides,
  });
};

/**
 * A custom line item that holds the given values in custom fields named like them.
 */
const aCustomLineItemHolding = (values: Record<string, unknown>): CustomLineItem =>
  aCustomLineItem({ custom: { type: aTypeReference(), fields: values } });

const aTypeReference = (): TypeReference => ({ typeId: 'type', id: 'type-1' });

const classified = { product: { classification: '24101600' } };

/**
 * A request that classifies every line of the cart, which the converter requires, and says nothing else.
 */
const classifyAll = (cart: Cart): PunchoutCartDraft => ({
  id: cart.id,
  lineItems: [...cart.lineItems, ...cart.customLineItems].map((line) => ({
    id: line.id,
    ...classified,
  })),
});

/**
 * Converts a cart with every line classified by the request, so the money can be asserted on its own.
 */
const convertClassified = (cart: Cart): PunchoutCart => convertPunchoutCart(cart, classifyAll(cart));

/**
 * The price of a line as commercetools returns it once tax is calculated: net and gross.
 */
const taxed = (net: number, gross: number) => ({
  totalNet: usd(net),
  totalGross: usd(gross),
  taxPortions: [],
});

const transferCents = (transfer: PunchoutCart): number =>
  Math.round(
    100 *
      (transfer.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) +
        (transfer.shipping?.price ?? 0) +
        (transfer.tax?.price ?? 0)),
  );

describe('convertPunchoutCart lines', () => {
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
            images: [
              {
                url: 'https://cdn.test/hook.jpg',
                dimensions: { w: 100, h: 100 },
              },
            ],
          },
        }),
      ],
    });

    // Act
    const transfer = convertPunchoutCart(cart, classifyAll(cart));

    // Assert
    expect(transfer).toEqual({
      cartId: cart.id,
      currency: 'USD',
      total: 50,
      lines: [
        {
          id: 'li-1',
          sku: 'HOOK-1',
          quantity: 2,
          unitPrice: 25,
          description: 'Crane hook',
          language: 'en-US',
          unitOfMeasure: 'EA',
          classification: '24101600',
          classificationScheme: 'UNSPSC',
          imageUrl: 'https://cdn.test/hook.jpg',
        },
      ],
    });
  });

  test('it should put the custom line items after the line items, with their slug as sku', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem()],
      customLineItems: [aCustomLineItem()],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines.map((line) => [line.id, line.sku, line.description])).toEqual([
      ['li-1', 'SKU-1', 'Crane hook'],
      ['cli-1', 'handling-fee', 'Handling fee'],
    ]);
  });

  test('it should describe a line with the values the cart holds, normalized', () => {
    // Arrange
    const values = {
      unitOfMeasure: { key: 'BX', label: 'Box' },
      classification: 24101600,
      classificationScheme: { key: 'ECLASS', label: { 'en-US': 'eCl@ss' } },
      manufacturerName: { 'de-DE': 'Kran GmbH', 'en-US': 'Crane Inc.' },
      manufacturerPartNumber: 'MPN-77',
      leadTimeDays: 4,
    };
    const cart = aCart({
      locale: 'en-US',
      lineItems: [aLineItemHolding(values)],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      unitOfMeasure: 'BX',
      classification: '24101600',
      classificationScheme: 'ECLASS',
      manufacturerName: 'Crane Inc.',
      manufacturerPartNumber: 'MPN-77',
      leadTimeDays: 4,
    });
  });

  test('it should get a localized value in the locale the line is described in', () => {
    // Arrange
    const cart = aCart({
      locale: 'de-DE',
      lineItems: [
        aLineItemHolding(
          { manufacturerName: { 'en-US': 'Crane Inc.', 'de-DE': 'Kran GmbH' } },
          { name: { 'en-US': 'Crane hook', 'de-DE': 'Kranhaken' } },
        ),
      ],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]?.manufacturerName).toBe('Kran GmbH');
  });

  test('it should turn a number into text for a text field', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItemHolding({ manufacturerPartNumber: 7712 })],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]).toMatchObject({ manufacturerPartNumber: '7712' });
  });

  test('it should fall back when a mapped value is empty', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItemHolding({
          unitOfMeasure: '',
          manufacturerName: {},
          classification: {},
        }),
      ],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]?.unitOfMeasure).toBe('EA');
    expect(transfer.lines[0]?.manufacturerName).toBeUndefined();
  });

  test.each([
    ['a negative number', -1],
    ['an infinite number', Number.POSITIVE_INFINITY],
    ['a boolean', true],
    ['text that is not a number', 'soon'],
    ['an object', { days: 3 }],
  ])('it should leave the lead time out when the mapping found %s', (_case, leadTimeDays) => {
    // Arrange
    const cart = aCart({ lineItems: [aLineItemHolding({ leadTimeDays })] });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]?.leadTimeDays).toBeUndefined();
  });

  test('it should not take the custom fields of a line item, apart from its lead time', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          custom: {
            type: aTypeReference(),
            fields: { unitOfMeasure: 'BX', leadTimeDays: 4 },
          },
        }),
      ],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      unitOfMeasure: 'EA',
      leadTimeDays: 4,
    });
  });

  test('it should describe a custom line item with its own mapped values', () => {
    // Arrange
    const cart = aCart({
      lineItems: [],
      customLineItems: [aCustomLineItemHolding({ classification: '80141600', leadTimeDays: 2 })],
    });

    // Act
    const transfer = convertPunchoutCart(cart, { id: cart.id });

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      classification: '80141600',
      classificationScheme: 'UNSPSC',
      leadTimeDays: 2,
    });
  });

  test('it should prefer what the request says over the cart', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItemHolding({
          classification: '24101600',
          unitOfMeasure: 'BX',
          leadTimeDays: 9,
        }),
      ],
      customLineItems: [aCustomLineItemHolding({ unitOfMeasure: 'BX' })],
    });

    // Act
    const transfer = convertPunchoutCart(cart, {
      id: cart.id,
      lineItems: [
        {
          id: 'li-1',
          leadTimeDays: 5,
          product: {
            description: 'Crane hook, 2 t',
            unitOfMeasure: 'EA',
            classification: '27-02',
            classificationScheme: 'ECLASS',
            manufacturerName: 'Crane Inc.',
            manufacturerPartNumber: 'MPN-1',
          },
        },
        {
          id: 'cli-1',
          product: { classification: '80141600', unitOfMeasure: 'LOT' },
        },
      ],
    });

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      description: 'Crane hook, 2 t',
      unitOfMeasure: 'EA',
      classification: '27-02',
      classificationScheme: 'ECLASS',
      manufacturerName: 'Crane Inc.',
      manufacturerPartNumber: 'MPN-1',
      leadTimeDays: 5,
    });
    expect(transfer.lines[1]).toMatchObject({
      unitOfMeasure: 'LOT',
      classification: '80141600',
      classificationScheme: 'UNSPSC',
    });
  });

  test('it should classify a line as unknown, without a scheme, when neither the draft nor the cart gives one', () => {
    // Arrange
    const cart = aCart({ customLineItems: [aCustomLineItem()] });

    // Act
    const transfer = convertPunchoutCart(cart, { id: cart.id });

    // Assert
    expect(transfer.lines).toHaveLength(2);
    for (const line of transfer.lines) {
      expect(line.classification).toBe('unknown');
      expect(line.classificationScheme).toBeUndefined();
    }
  });

  test('it should leave out what the draft says about a line the cart does not have', () => {
    // Arrange
    const cart = aCart();

    // Act
    const transfer = convertPunchoutCart(cart, {
      id: cart.id,
      lineItems: [
        { id: 'li-404', leadTimeDays: 1 },
        { id: 'li-1', ...classified },
      ],
    });

    // Assert
    expect(transfer.lines).toHaveLength(1);
    expect(transfer.lines[0]).toMatchObject({
      id: 'li-1',
      quantity: 1,
      unitPrice: 100,
    });
  });

  test("it should describe a line in the cart's locale when its name has a value in it", () => {
    // Arrange
    const cart = aCart({
      locale: 'de-DE',
      lineItems: [aLineItem({ name: { 'en-US': 'Crane hook', 'de-DE': 'Kranhaken' } })],
    });

    // Act
    const transfer = convertPunchoutCart(cart, classifyAll(cart));

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      description: 'Kranhaken',
      language: 'de-DE',
    });
  });

  test.each([
    ['a locale its name has no value in', 'fr-FR'],
    ['a locale its name has an empty value in', 'de-DE'],
    ['no locale', undefined],
  ])('it should describe a line in the first English locale of its name when the cart has %s', (_case, locale) => {
    // Arrange
    const cart = aCart({
      locale,
      lineItems: [
        aLineItem({
          name: {
            'de-DE': '',
            en: '',
            'en-GB': 'Crane hook',
            'en-US': 'Crane hook (US)',
          },
        }),
      ],
    });

    // Act
    const transfer = convertPunchoutCart(cart, classifyAll(cart));

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      description: 'Crane hook',
      language: 'en-GB',
    });
  });

  test('it should describe a line in the first locale of its name with a value when it has no English one', () => {
    // Arrange
    const cart = aCart({
      locale: 'en-US',
      lineItems: [
        aLineItem({
          name: {
            'de-DE': '',
            'fr-FR': 'Crochet de grue',
            'it-IT': 'Gancio per gru',
          },
        }),
      ],
    });

    // Act
    const transfer = convertPunchoutCart(cart, classifyAll(cart));

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      description: 'Crochet de grue',
      language: 'fr-FR',
    });
  });

  test("it should prefer the request's description, in the language of the line's name", () => {
    // Arrange
    const lineItem = aLineItem({ name: { 'de-DE': 'Kranhaken' } });
    const cart = aCart({ locale: 'en-US', lineItems: [lineItem] });

    // Act
    const transfer = convertPunchoutCart(cart, {
      id: cart.id,
      lineItems: [
        {
          id: lineItem.id,
          product: {
            description: 'Crane hook, 2 t',
            classification: '24101600',
          },
        },
      ],
    });

    // Assert
    expect(transfer.lines[0]).toMatchObject({
      description: 'Crane hook, 2 t',
      language: 'de-DE',
    });
  });
});

describe('convertPunchoutCart shipping and tax', () => {
  test('it should leave shipping and tax out of a cart that has neither', () => {
    // Arrange
    const cart = aCart();

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.shipping).toBeUndefined();
    expect(transfer.tax).toBeUndefined();
  });

  test('it should take shipping and tax from the cart', () => {
    // Arrange
    const cart = aCart({
      totalPrice: usd(10500),
      taxedPrice: aTaxedPrice(10500, 11432, {
        taxPortions: [
          { name: 'NY', rate: 0.08875, amount: usd(932) },
          { rate: 0.0, amount: usd(0) },
        ],
      }),
      shippingInfo: aShippingInfo({
        shippingMethodName: 'FedEx 2Day',
        price: usd(500),
      }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({
      total: 114.32,
      shipping: { price: 5 },
      tax: { price: 9.32 },
    });
    expect(transfer.lines[0]?.unitPrice).toBe(100);
  });

  test('it should take the shipping that is charged after its discount', () => {
    // Arrange
    const cart = aCart({
      shippingInfo: aShippingInfo({
        price: usd(500),
        discountedPrice: { value: usd(0), includedDiscounts: [] },
      }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.shipping?.price).toBe(0);
  });

  test('it should take the net shipping when shipping includes tax', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ totalPrice: usd(11900), taxedPrice: taxed(10000, 11900) })],
      totalPrice: usd(13090),
      taxedPrice: aTaxedPrice(11000, 13090),
      shippingInfo: aShippingInfo({
        price: usd(1190),
        taxedPrice: {
          totalNet: usd(1000),
          totalGross: usd(1190),
          taxPortions: [],
        },
      }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({
      shipping: { price: 10 },
      tax: { price: 20.9 },
      total: 130.9,
    });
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
          shippingInfo: aShippingInfo({
            shippingMethodName: 'Ground',
            price: usd(500),
          }),
        },
        {
          shippingKey: 'site',
          shippingAddress: address,
          shippingInfo: aShippingInfo({
            shippingMethodName: 'Express',
            price: usd(300),
          }),
        },
      ],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({ shipping: { price: 8 } });
    expect(transfer.lines[0]?.unitPrice).toBe(100);
  });
});

describe('convertPunchoutCart unit prices', () => {
  test('it should send a line at its price after its own discounts', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ quantity: 3, totalPrice: usd(24000) })],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]?.unitPrice).toBe(80);
  });

  test('it should use the decimals of a zero-decimal currency', () => {
    // Arrange
    const yen = (amount: number) => money(amount, 'JPY', 0);
    const cart = aCart({
      lineItems: [
        aLineItem({
          quantity: 2,
          price: { id: 'p', value: yen(1500) },
          totalPrice: yen(3000),
        }),
      ],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({ currency: 'JPY', total: 3000 });
    expect(transfer.lines[0]?.unitPrice).toBe(1500);
  });

  test('it should send prices that include tax as net prices', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ totalPrice: usd(11900), taxedPrice: taxed(10000, 11900) })],
      taxedPrice: aTaxedPrice(10000, 11900),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer).toMatchObject({ tax: { price: 19 }, total: 119 });
    expect(transfer.lines[0]?.unitPrice).toBe(100);
  });

  test('it should not spread a discount on the whole cart over the lines, and log it', () => {
    // Arrange
    const logger = fakeLogger();
    vi.mocked(getLogger).mockReturnValue(logger);
    const cart = aCart({
      lineItems: [
        aLineItem({ id: 'li-1', totalPrice: usd(3000) }),
        aLineItem({ id: 'li-2', quantity: 2, totalPrice: usd(2000) }),
      ],
      totalPrice: usd(4500),
      discountOnTotalPrice: {
        discountedAmount: usd(500),
        includedDiscounts: [],
      },
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines.map((line) => line.unitPrice)).toEqual([30, 10]);
    expect(logger.warn).toHaveBeenCalledWith({ cartId: cart.id }, expect.any(String));
  });

  test('it should not log a discount on the whole cart that the cart does not have', () => {
    // Arrange
    const logger = fakeLogger();
    vi.mocked(getLogger).mockReturnValue(logger);

    // Act
    convertClassified(aCart());

    // Assert
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe('convertPunchoutCart total', () => {
  test('it should be what the lines, the shipping and the tax add up to', () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          id: 'li-1',
          totalPrice: usd(11900),
          taxedPrice: taxed(10000, 11900),
        }),
        aLineItem({
          id: 'li-2',
          quantity: 2,
          totalPrice: usd(11900),
          taxedPrice: taxed(10000, 11900),
        }),
      ],
      customLineItems: [
        aCustomLineItem({
          totalPrice: usd(1190),
          taxedPrice: taxed(1000, 1190),
        }),
      ],
      totalPrice: usd(26180),
      taxedPrice: aTaxedPrice(22000, 26180),
      shippingInfo: aShippingInfo({
        price: usd(1190),
        taxedPrice: {
          totalNet: usd(1000),
          totalGross: usd(1190),
          taxPortions: [],
        },
      }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.total).toBe(261.8);
    expect(transferCents(transfer)).toBe(26180);
  });

  test('it should be what the lines add up to when a unit price cannot be exact', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ quantity: 3, totalPrice: usd(1000) })],
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.lines[0]?.unitPrice).toBe(3.33);
    expect(transfer.total).toBe(9.99);
    expect(transferCents(transfer)).toBe(Math.round(transfer.total * 100));
  });

  test('it should add up for a cart without a taxed price', () => {
    // Arrange
    const cart = aCart({
      totalPrice: usd(10500),
      shippingInfo: aShippingInfo({ price: usd(500) }),
    });

    // Act
    const transfer = convertClassified(cart);

    // Assert
    expect(transfer.tax).toBeUndefined();
    expect(transferCents(transfer)).toBe(10500);
    expect(transfer.total).toBe(105);
  });
});
