/**
 * The custom field that keeps TradeCentric's `order_request_id` of the purchase order on the cart and the order. The
 * invoices, advance shipment notices and acknowledgments of that purchase order must carry it.
 */
export const TRADECENTRIC_ORDER_ID_FIELD = 'tradeCentricOrderId';

/**
 * The custom field that keeps TradeCentric's id of the punchout session the purchase order comes from.
 */
export const TRADECENTRIC_SESSION_ID_FIELD = 'tradeCentricSessionId';

/**
 * The custom fields the TradeCentric gateway keeps on carts and orders, all of type String. The post-deploy script
 * creates them in the custom type.
 */
export const TRADECENTRIC_ORDER_FIELDS = [TRADECENTRIC_ORDER_ID_FIELD, TRADECENTRIC_SESSION_ID_FIELD];

/**
 * The custom fields of a purchase order: its order id, and its session id when it has one.
 *
 * @param orderId TradeCentric's `order_request_id` of the purchase order.
 * @param sessionId TradeCentric's id of the punchout session, when a line carries it.
 */
export const convertOrderCustomFields = (orderId: string, sessionId?: string): Record<string, string> => ({
  [TRADECENTRIC_ORDER_ID_FIELD]: orderId,
  ...(sessionId === undefined ? {} : { [TRADECENTRIC_SESSION_ID_FIELD]: sessionId }),
});
