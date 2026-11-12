import type { CustomFieldsDraft } from '@commercetools/platform-sdk';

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
 * The custom fields a cart gets so its order keeps the TradeCentric order id.
 *
 * @param typeKey the key of the custom type that has the field.
 * @param orderId TradeCentric's `order_request_id` of the purchase order.
 */
export const convertOrderCustomFields = (typeKey: string, orderId: string): CustomFieldsDraft => ({
  type: { typeId: 'type', key: typeKey },
  fields: { [TRADECENTRIC_ORDER_ID_FIELD]: orderId },
});
