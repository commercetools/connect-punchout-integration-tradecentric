import type { FieldDefinition, Type } from '@commercetools/platform-sdk';
import type { CustomTypeApi } from '@core/clients/commercetools/apis/custom-type.api.js';
import { ensureOrderCustomType } from '@/connectors/actions.js';

const aType = (overrides: Partial<Type> = {}): Type => ({
  id: 'type-1',
  version: 3,
  key: 'order-type',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastModifiedAt: '2026-01-01T00:00:00.000Z',
  name: { en: 'Order type' },
  resourceTypeIds: ['order'],
  fieldDefinitions: [],
  ...overrides,
});

const aField = (name: string, typeName: 'String' | 'Number' = 'String'): FieldDefinition => ({
  name,
  label: { en: name },
  type: { name: typeName },
  required: false,
  inputHint: 'SingleLine',
});

const customTypeApi = (existing?: Type) => ({
  findByKey: vi.fn<CustomTypeApi['findByKey']>().mockResolvedValue(existing),
  create: vi.fn<CustomTypeApi['create']>().mockResolvedValue(aType()),
  addFieldDefinition: vi
    .fn<CustomTypeApi['addFieldDefinition']>()
    .mockImplementation(async (type, fieldDefinition) =>
      aType({ version: type.version + 1, fieldDefinitions: [fieldDefinition] }),
    ),
});

describe('ensureOrderCustomType', () => {
  test('it should create the type for orders with a String field per name when the project has none', async () => {
    // Arrange
    const api = customTypeApi();

    // Act
    await ensureOrderCustomType(api, 'order-type', ['tradecentricorderid', 'buyerpo']);

    // Assert
    expect(api.findByKey).toHaveBeenCalledWith('order-type');
    expect(api.create).toHaveBeenCalledWith({
      key: 'order-type',
      name: { en: 'order-type' },
      resourceTypeIds: ['order'],
      fieldDefinitions: [
        {
          name: 'tradecentricorderid',
          label: { en: 'tradecentricorderid' },
          type: { name: 'String' },
          required: false,
        },
        { name: 'buyerpo', label: { en: 'buyerpo' }, type: { name: 'String' }, required: false },
      ],
    });
  });

  test('it should leave the type as it is when it has every field', async () => {
    // Arrange
    const api = customTypeApi(aType({ fieldDefinitions: [aField('tradecentricorderid')] }));

    // Act
    await ensureOrderCustomType(api, 'order-type', ['tradecentricorderid']);

    // Assert
    expect(api.create).not.toHaveBeenCalled();
    expect(api.addFieldDefinition).not.toHaveBeenCalled();
  });

  test('it should add only the fields the existing type lacks', async () => {
    // Arrange
    const api = customTypeApi(aType({ fieldDefinitions: [aField('tradecentricorderid')] }));

    // Act
    await ensureOrderCustomType(api, 'order-type', ['tradecentricorderid', 'buyerpo']);

    // Assert
    expect(api.addFieldDefinition).toHaveBeenCalledTimes(1);
    expect(api.addFieldDefinition).toHaveBeenCalledWith(expect.objectContaining({ id: 'type-1', version: 3 }), {
      name: 'buyerpo',
      label: { en: 'buyerpo' },
      type: { name: 'String' },
      required: false,
    });
  });

  test('it should add each missing field at the version the last one left', async () => {
    // Arrange
    const api = customTypeApi(aType());

    // Act
    await ensureOrderCustomType(api, 'order-type', ['first', 'second']);

    // Assert
    expect(api.addFieldDefinition.mock.calls.map(([type]) => type.version)).toEqual([3, 4]);
  });

  test('it should refuse a type that is not for orders', async () => {
    // Arrange
    const api = customTypeApi(aType({ resourceTypeIds: ['customer'] }));

    // Act
    const act = ensureOrderCustomType(api, 'order-type', ['tradecentricorderid']);

    // Assert
    await expect(act).rejects.toThrow(/not for orders/);
  });

  test('it should refuse a type whose field is not a String', async () => {
    // Arrange
    const api = customTypeApi(aType({ fieldDefinitions: [aField('tradecentricorderid', 'Number')] }));

    // Act
    const act = ensureOrderCustomType(api, 'order-type', ['tradecentricorderid']);

    // Assert
    await expect(act).rejects.toThrow(/is not a String/);
  });
});
