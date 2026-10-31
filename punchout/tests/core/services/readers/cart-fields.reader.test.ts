import { readCartFields } from '@core/services/readers/cart-fields.reader.js';
import { aCart, aCustomLineItem, aLineItem } from '@tests/helpers/cart.fixtures.js';

const customFields = (fields: Record<string, unknown>) => ({
  type: { typeId: 'type' as const, id: 'line-type' },
  fields,
});

describe('readCartFields', () => {
  test("it should read a line item's fields from its variant's attributes and its lead time custom field", () => {
    // Arrange
    const cart = aCart({
      lineItems: [
        aLineItem({
          variant: {
            id: 1,
            sku: 'SKU-1',
            attributes: [
              { name: 'unitOfMeasure', value: { key: 'BX', label: 'Box' } },
              { name: 'classification', value: '24101600' },
              { name: 'classificationScheme', value: 'ECLASS' },
              { name: 'manufacturerName', value: { 'en-US': 'Crane Inc.' } },
              { name: 'manufacturerPartNumber', value: 'MPN-77' },
              { name: 'leadTimeDays', value: 9 },
            ],
          },
          custom: customFields({ leadTimeDays: 4 }),
        }),
      ],
    });

    // Act
    const values = readCartFields(cart);

    // Assert
    expect(values).toEqual({
      lineItems: {
        'li-1': {
          unitOfMeasure: { key: 'BX', label: 'Box' },
          classification: '24101600',
          classificationScheme: 'ECLASS',
          manufacturerName: { 'en-US': 'Crane Inc.' },
          manufacturerPartNumber: 'MPN-77',
          leadTimeDays: 4,
        },
      },
      customLineItems: {},
    });
  });

  test("it should read a custom line item's fields from its custom fields", () => {
    // Arrange
    const cart = aCart({
      customLineItems: [
        aCustomLineItem({
          custom: customFields({
            unitOfMeasure: 'HUR',
            classification: '80141600',
            classificationScheme: 'UNSPSC',
            manufacturerName: 'Crane Inc.',
            manufacturerPartNumber: 'MPN-77',
            leadTimeDays: 2,
          }),
        }),
      ],
    });

    // Act
    const values = readCartFields(cart);

    // Assert
    expect(values.customLineItems).toEqual({
      'cli-1': {
        unitOfMeasure: 'HUR',
        classification: '80141600',
        classificationScheme: 'UNSPSC',
        manufacturerName: 'Crane Inc.',
        manufacturerPartNumber: 'MPN-77',
        leadTimeDays: 2,
      },
    });
  });

  test('it should not read the custom fields of a line item, apart from its lead time', () => {
    // Arrange
    const cart = aCart({
      lineItems: [aLineItem({ custom: customFields({ classification: '80141600', leadTimeDays: 3 }) })],
    });

    // Act
    const values = readCartFields(cart);

    // Assert
    expect(values.lineItems['li-1']).toEqual({ leadTimeDays: 3 });
  });

  test('it should not read the attributes of a custom line item, which has no variant', () => {
    // Arrange
    const cart = aCart({ customLineItems: [aCustomLineItem({ custom: customFields({ unitOfMeasure: 'HUR' }) })] });

    // Act
    const values = readCartFields(cart);

    // Assert
    expect(values.customLineItems['cli-1']).toEqual({ unitOfMeasure: 'HUR' });
  });

  test('it should leave out the fields a line does not have', () => {
    // Arrange
    const cart = aCart({ customLineItems: [aCustomLineItem()] });

    // Act
    const values = readCartFields(cart);

    // Assert
    expect(values.lineItems['li-1']).toEqual({});
    expect(values.customLineItems['cli-1']).toEqual({});
  });
});
