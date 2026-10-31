import { compileCartFieldMapping } from '@core/config/cart-field-mapping.js';
import { readCartFields } from '@core/services/readers/cart-fields.reader.js';
import { aCart, aCustomLineItem, aLineItem } from '@tests/helpers/cart.fixtures.js';
import { fakeLogger } from '@tests/helpers/server.helper.js';

const defaultMapping = compileCartFieldMapping(undefined);

const leadTimeOf = (days: number) => ({
  type: { typeId: 'type' as const, id: 'line-item-type' },
  fields: { leadTimeDays: days },
});

describe('readCartFields', () => {
  test("it should read a line item's fields from its variant's attributes and its lead time custom field", async () => {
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
              { name: 'classification-scheme', value: 'ECLASS' },
              { name: 'manufacturer', value: { 'en-US': 'Crane Inc.' } },
              { name: 'manufacturer-part-number', value: 'MPN-77' },
              { name: 'lead-time-days', value: 9 },
            ],
          },
          custom: leadTimeOf(4),
        }),
      ],
    });

    // Act
    const values = await readCartFields(cart, defaultMapping, fakeLogger());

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

  test('it should read only the lead time of a custom line item, which has no variant', async () => {
    // Arrange
    const cart = aCart({ customLineItems: [aCustomLineItem({ custom: leadTimeOf(2) })] });

    // Act
    const values = await readCartFields(cart, defaultMapping, fakeLogger());

    // Assert
    expect(values.customLineItems).toEqual({ 'cli-1': { leadTimeDays: 2 } });
  });

  test('it should bind the cart as $cart', async () => {
    // Arrange
    const cart = aCart({
      custom: { type: { typeId: 'type', id: 'cart-type' }, fields: { defaultClassification: '80141600' } },
      customLineItems: [aCustomLineItem()],
    });
    const mapping = compileCartFieldMapping('{"classification":"$cart.custom.fields.defaultClassification"}');

    // Act
    const values = await readCartFields(cart, mapping, fakeLogger());

    // Assert
    expect(values.lineItems['li-1']?.classification).toBe('80141600');
    expect(values.customLineItems['cli-1']?.classification).toBe('80141600');
  });

  test('it should leave out a field whose path fails, and warn without the error message', async () => {
    // Arrange
    const cart = aCart();
    const logger = fakeLogger();
    const mapping = compileCartFieldMapping(`{"manufacturerName":"$error('secret detail')"}`);

    // Act
    const values = await readCartFields(cart, mapping, logger);

    // Assert
    expect(values.lineItems['li-1']).not.toHaveProperty('manufacturerName');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ field: 'manufacturerName', lineId: 'li-1' }),
      expect.any(String),
    );
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('secret detail');
  });

  test('it should stop a path that never ends', async () => {
    // Arrange
    const cart = aCart();
    const logger = fakeLogger();
    const mapping = compileCartFieldMapping(
      '{"classification":"($loop := function($n) { $loop($n + 1) + 1 }; $loop(0))"}',
    );

    // Act
    const values = await readCartFields(cart, mapping, logger);

    // Assert
    expect(values.lineItems['li-1']).not.toHaveProperty('classification');
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ field: 'classification' }), expect.any(String));
  });
});
