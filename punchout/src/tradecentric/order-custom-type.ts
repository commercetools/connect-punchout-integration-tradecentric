import type { ByProjectKeyRequestBuilder, CustomFieldsDraft, Type, TypeDraft } from '@commercetools/platform-sdk';
import { isCommercetoolsHttpError } from '@core/clients/commercetools/errors/commercetools-api.error.js';

/**
 * The key of the custom type the connector creates when the merchant does not name one.
 */
export const DEFAULT_ORDER_TYPE_KEY = 'tradecentric-order';

/**
 * The custom field that keeps TradeCentric's `order_request_id` of the purchase order on the cart and the order. The
 * invoices, advance shipment notices and acknowledgments of that purchase order must carry it.
 */
export const TRADECENTRIC_ORDER_ID_FIELD = 'tradecentricorderid';

/**
 * The custom type the connector creates: an order type, which commercetools uses for carts too, with the TradeCentric
 * order id.
 */
const orderTypeDraft = (key: string): TypeDraft => ({
  key,
  name: { en: 'TradeCentric order' },
  resourceTypeIds: ['order'],
  fieldDefinitions: [orderIdFieldDefinition()],
});

/**
 * The definition of the field that keeps the TradeCentric order id.
 */
const orderIdFieldDefinition = () => ({
  name: TRADECENTRIC_ORDER_ID_FIELD,
  label: { en: 'TradeCentric order id' },
  type: { name: 'String' as const },
  required: false,
});

/**
 * The custom fields a cart gets so its order keeps the TradeCentric order id.
 *
 * @param typeKey the key of the custom type that has the field.
 * @param orderId TradeCentric's `order_request_id` of the purchase order.
 */
export const convertOrderCustomFields = (typeKey: string, orderId: string): CustomFieldsDraft => ({
  type: { typeId: 'type', key: typeKey },
  fields: { [TRADECENTRIC_ORDER_ID_FIELD]: orderId },
});

/**
 * Makes sure the project has the custom type with the TradeCentric order id field. Without a key from the merchant, it
 * creates the type under the default key when the project has none. With the key of the merchant's type, it adds the
 * field to that type when the type lacks it.
 *
 * @param root the platform SDK root of the project.
 * @param typeKey the key the merchant named, or undefined to manage the default type.
 * @throws Error when the type the merchant named does not exist, is not for orders, or has the field with another type.
 */
export const ensureOrderCustomType = async (root: ByProjectKeyRequestBuilder, typeKey?: string): Promise<Type> => {
  const key = typeKey ?? DEFAULT_ORDER_TYPE_KEY;
  const existing = await findType(root, key);

  if (!existing) {
    if (typeKey) {
      throw new Error(`The custom type "${typeKey}" in TRADECENTRIC_ORDER_TYPE_KEY does not exist`);
    }

    return (
      await root
        .types()
        .post({ body: orderTypeDraft(key) })
        .execute()
    ).body;
  }

  if (!existing.resourceTypeIds.includes('order')) {
    throw new Error(`The custom type "${key}" is not for orders: its resource type ids lack "order"`);
  }

  const field = existing.fieldDefinitions.find(({ name }) => name === TRADECENTRIC_ORDER_ID_FIELD);

  if (field) {
    if (field.type.name !== 'String') {
      throw new Error(`The field "${TRADECENTRIC_ORDER_ID_FIELD}" of the custom type "${key}" is not a String`);
    }

    return existing;
  }

  return (
    await root
      .types()
      .withKey({ key })
      .post({
        body: {
          version: existing.version,
          actions: [{ action: 'addFieldDefinition', fieldDefinition: orderIdFieldDefinition() }],
        },
      })
      .execute()
  ).body;
};

/**
 * The custom type with a key, or undefined when the project has none.
 */
const findType = async (root: ByProjectKeyRequestBuilder, key: string): Promise<Type | undefined> => {
  try {
    return (await root.types().withKey({ key }).get().execute()).body;
  } catch (error: unknown) {
    if (isCommercetoolsHttpError(error) && error.statusCode === 404) {
      return undefined;
    }

    throw error;
  }
};
