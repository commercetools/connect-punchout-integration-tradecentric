import type { FieldDefinition, Type } from '@commercetools/platform-sdk';
import type { CustomTypeApi } from '@core/clients/commercetools/apis/custom-type.api.js';
import { DEFAULT_ORDER_TYPE_KEY } from '@tradecentric/order-custom-type.js';
import { ensureOrderCustomType } from '@/connectors/actions.js';

const aType = (overrides: Partial<Type> = {}): Type => ({
  id: 'type-1',
  version: 3,
  key: 'merchant-order',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastModifiedAt: '2026-01-01T00:00:00.000Z',
  name: { en: 'Merchant order' },
  resourceTypeIds: ['order'],
  fieldDefinitions: [],
  ...overrides,
});

const idField = (typeName: 'String' | 'Number' = 'String'): FieldDefinition => ({
  name: 'tradecentricorderid',
  label: { en: 'TradeCentric order id' },
  type: { name: typeName },
  required: false,
  inputHint: 'SingleLine',
});

const customTypeApi = (existing?: Type) => {
  const api = {
    findByKey: vi.fn<CustomTypeApi['findByKey']>().mockResolvedValue(existing),
    create: vi.fn<CustomTypeApi['create']>().mockResolvedValue(aType({ key: DEFAULT_ORDER_TYPE_KEY })),
    addFieldDefinition: vi.fn<CustomTypeApi['addFieldDefinition']>().mockResolvedValue(aType({ version: 4 })),
  };

  return api;
};

describe('ensureOrderCustomType', () => {
  test('it should create the default type for orders when the project has none', async () => {
    // Arrange
    const api = customTypeApi();

    // Act
    const type = await ensureOrderCustomType(api);

    // Assert
    expect(type.key).toBe(DEFAULT_ORDER_TYPE_KEY);
    expect(api.findByKey).toHaveBeenCalledWith(DEFAULT_ORDER_TYPE_KEY);
    expect(api.create).toHaveBeenCalledWith({
      key: DEFAULT_ORDER_TYPE_KEY,
      name: { en: 'TradeCentric order' },
      resourceTypeIds: ['order'],
      fieldDefinitions: [
        {
          name: 'tradecentricorderid',
          label: { en: 'TradeCentric order id' },
          type: { name: 'String' },
          required: false,
        },
      ],
    });
  });

  test('it should leave the default type as it is when it has the field', async () => {
    // Arrange
    const api = customTypeApi(aType({ key: DEFAULT_ORDER_TYPE_KEY, fieldDefinitions: [idField()] }));

    // Act
    const type = await ensureOrderCustomType(api);

    // Assert
    expect(type.key).toBe(DEFAULT_ORDER_TYPE_KEY);
    expect(api.create).not.toHaveBeenCalled();
    expect(api.addFieldDefinition).not.toHaveBeenCalled();
  });

  test("it should add the field to the merchant's type when it lacks it", async () => {
    // Arrange
    const api = customTypeApi(aType());

    // Act
    await ensureOrderCustomType(api, 'merchant-order');

    // Assert
    expect(api.findByKey).toHaveBeenCalledWith('merchant-order');
    expect(api.addFieldDefinition).toHaveBeenCalledWith(expect.objectContaining({ id: 'type-1', version: 3 }), {
      name: 'tradecentricorderid',
      label: { en: 'TradeCentric order id' },
      type: { name: 'String' },
      required: false,
    });
    expect(api.create).not.toHaveBeenCalled();
  });

  test("it should leave the merchant's type as it is when it has the field", async () => {
    // Arrange
    const api = customTypeApi(aType({ fieldDefinitions: [idField()] }));

    // Act
    await ensureOrderCustomType(api, 'merchant-order');

    // Assert
    expect(api.addFieldDefinition).not.toHaveBeenCalled();
  });

  test("it should refuse a merchant's type that does not exist", async () => {
    // Arrange
    const api = customTypeApi();

    // Act
    const act = ensureOrderCustomType(api, 'missing');

    // Assert
    await expect(act).rejects.toThrow(/"missing" in TRADECENTRIC_ORDER_TYPE_KEY does not exist/);
    expect(api.create).not.toHaveBeenCalled();
  });

  test("it should refuse a merchant's type that is not for orders", async () => {
    // Arrange
    const api = customTypeApi(aType({ resourceTypeIds: ['customer'] }));

    // Act
    const act = ensureOrderCustomType(api, 'merchant-order');

    // Assert
    await expect(act).rejects.toThrow(/not for orders/);
  });

  test('it should refuse a type whose field is not a String', async () => {
    // Arrange
    const api = customTypeApi(aType({ fieldDefinitions: [idField('Number')] }));

    // Act
    const act = ensureOrderCustomType(api, 'merchant-order');

    // Assert
    await expect(act).rejects.toThrow(/is not a String/);
  });
});
