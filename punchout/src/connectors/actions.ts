import type { FieldDefinition, Type } from '@commercetools/platform-sdk';
import type { CustomTypeApi } from '@core/clients/commercetools/apis/custom-type.api.js';

/**
 * The definition of a field of the custom type: an optional String.
 */
const stringFieldDefinition = (name: string): FieldDefinition => ({
  name,
  label: { en: name },
  type: { name: 'String' },
  required: false,
});

/**
 * Makes sure the project has the custom type for orders, which commercetools uses for carts too, with a String field
 * for each name. It creates the type when the project has none, and adds the fields the type lacks when it exists.
 *
 * @param customTypeApi the Custom Type API of the project.
 * @param typeKey the key of the custom type.
 * @param fieldNames the names of the fields the type must have.
 * @throws Error when the type exists but is not for orders, or has one of the fields with another type.
 */
export const ensureOrderCustomType = async (
  customTypeApi: CustomTypeApi,
  typeKey: string,
  fieldNames: string[],
): Promise<Type> => {
  const existing = await customTypeApi.findByKey(typeKey);

  if (!existing) {
    return customTypeApi.create({
      key: typeKey,
      name: { en: typeKey },
      resourceTypeIds: ['order'],
      fieldDefinitions: fieldNames.map(stringFieldDefinition),
    });
  }

  if (!existing.resourceTypeIds.includes('order')) {
    throw new Error(`The custom type "${typeKey}" is not for orders: its resource type ids lack "order"`);
  }

  let type = existing;

  for (const name of fieldNames) {
    const field = type.fieldDefinitions.find((definition) => definition.name === name);

    if (!field) {
      type = await customTypeApi.addFieldDefinition(type, stringFieldDefinition(name));
    } else if (field.type.name !== 'String') {
      throw new Error(`The field "${name}" of the custom type "${typeKey}" is not a String`);
    }
  }

  return type;
};
