import type { Money } from '@commercetools/platform-sdk';

/**
 * The PunchOut vocabulary core speaks, independent of any PunchOut gateway. A gateway maps its own payloads to and
 * from these types. Amounts are decimal numbers in the currency's major unit, as the gateways send them.
 */

/**
 * The customer who is punching out, with only what the buyer's e-procurement system chose to send.
 */
export type PunchoutCustomerDraft = {
  /**
   * The customer's id in the e-procurement system, stable across sessions. The merchant maps it to the id or the key
   * of the commercetools customer.
   */
  externalId?: string;
  email?: string;
  name?: string;
  organization?: { id?: string; name: string };
};

/**
 * The commercetools customer of a PunchOut session, with what the buyer's e-procurement system sent about it.
 */
export type PunchoutCustomer = PunchoutCustomerDraft & {
  /**
   * The id of the commercetools customer.
   */
  id: string;
};

export type Address = {
  id?: string;
  name?: string;
  streets: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
  countryCode: string;
};

/**
 * The request to open a PunchOut session, as the gateway received it.
 */
export type PunchoutSessionDraft = {
  operation: 'create' | 'edit' | 'inspect';
  customer: PunchoutCustomerDraft;
  shippingAddress?: Address;
  /**
   * The gateway's own reference for the session, echoed in every later message.
   */
  externalSessionId: string;
  /**
   * Anything else the gateway sent, kept as it arrived.
   */
  additionalData: Record<string, unknown>;
};

/**
 * An open PunchOut session, as the merchant sees it.
 */
export type PunchoutSession = {
  id: string;
  operation: 'create' | 'edit' | 'inspect';
  /**
   * The commercetools customer, found by its external id or email when the session opened, or picked by the customer
   * hook.
   */
  customer: PunchoutCustomer;
  cartId?: string;
  shippingAddress?: Address;
  externalSessionId: string;
  expiresAt: string;
};

/**
 * What the merchant may say about the product of one line: how the e-procurement system sees it.
 */
export type PunchoutCartProductDraft = {
  description?: string;
  unitOfMeasure?: string;
  classification?: string;
  classificationScheme?: string;
  manufacturerName?: string;
  manufacturerPartNumber?: string;
};

/**
 * What the merchant may say about one line of the cart it transfers, a line item or a custom line item. Every field it
 * leaves out is read from the cart.
 */
export type PunchoutCartLineDraft = {
  /**
   * The id of the line item or custom line item in the cart.
   */
  id: string;
  leadTimeDays?: number;
  product?: PunchoutCartProductDraft;
};

/**
 * The merchant's request to transfer a cart. The connector reads the cart, and the request only overrides what the
 * cart holds for its lines.
 */
export type PunchoutCartDraft = {
  /**
   * The id of the cart.
   */
  id: string;
  lineItems?: PunchoutCartLineDraft[];
};

/**
 * Where the merchant site starts, with the id of the punchout session it signs the buyer in with.
 */
export type PunchoutSessionResult = {
  startUrl: string;
};

/**
 * What the connector sends to the order hook of the merchant: the carts by id, the issues it detected and the purchase
 * order.
 */
export type OrderHookRequest = {
  originalCartId: string;
  cartId: string;
  issues: PurchaseOrderIssue[];
  purchaseOrder: PurchaseOrder;
};

/**
 * The order a purchase order became: its order number, or its id when it has none.
 */
export type PurchaseOrderResult = {
  orderId: string;
};

/**
 * Where the gateway wants the browser sent after a cart transfer.
 */
export type PunchoutCartResult = {
  redirectUrl: string;
};

/**
 * One line of the cart the connector sends to the gateway. Amounts are net.
 */
export type PunchoutCartLine = {
  /**
   * The id of the cart line this line comes from, a line item or a custom line item. The gateway keeps it and sends
   * it back on the purchase order line.
   */
  id: string;
  sku: string;
  quantity: number;
  /**
   * The net price of one unit after every discount.
   */
  unitPrice: number;
  description: string;
  /**
   * The locale the description is in, such as `en-US`.
   */
  language: string;
  unitOfMeasure: string;
  classification?: string;
  classificationScheme?: string;
  manufacturerName?: string;
  manufacturerPartNumber?: string;
  leadTimeDays?: number;
  imageUrl?: string;
};

/**
 * The shipping or the tax of the cart the connector sends to the gateway. Amounts are net.
 */
export type PunchoutCartCharge = {
  price: number;
};

/**
 * The cart the connector sends to the gateway, built from the commercetools cart. `total` is what the lines, the net
 * shipping and the tax add up to.
 */
export type PunchoutCart = {
  cartId: string;
  currency: string;
  total: number;
  shipping?: PunchoutCartCharge;
  tax?: PunchoutCartCharge;
  lines: PunchoutCartLine[];
};

export type PurchaseOrderLine = {
  externalLineNumber: string;
  sku: string;
  quantity: number;
  /**
   * The id of the transferred cart line this line comes from, when the e-procurement system kept it. A line the
   * buyer's company added has none.
   */
  lineItemId?: string;
  /**
   * The net price of one unit.
   */
  unitPrice?: Money;
  requestedDeliveryDate?: string;
  comments?: string;
  /**
   * Anything else the gateway sent for this line, kept as it arrived. Undefined when it sent nothing else.
   */
  additionalData?: Record<string, unknown>;
};

/**
 * What the connector can find wrong with a purchase order, or with the cart it builds from it.
 */
export enum PurchaseOrderIssueCode {
  /**
   * The purchase order gives a unit price that is not the one commercetools gives the line.
   */
  LineItemPriceMismatch = 'lineItemPriceMismatch',
  /**
   * The purchase order keeps a line of the original cart with another quantity.
   */
  LineItemQuantityMismatch = 'lineItemQuantityMismatch',
  /**
   * The purchase order has no line for a line of the original cart.
   */
  LineItemRemoved = 'lineItemRemoved',
  /**
   * The purchase order has a line that is no line of the original cart, because it carries no cart line id or one the
   * cart does not have.
   */
  LineItemAdded = 'lineItemAdded',
  /**
   * Neither the purchase order nor the original cart has a shipping address, so commercetools cannot tax the cart.
   */
  MissingShippingAddress = 'missingShippingAddress',
  /**
   * The original cart has no shipping method. The order can still be created.
   */
  MissingShippingMethod = 'missingShippingMethod',
}

/**
 * One issue the connector found with a purchase order.
 */
export type PurchaseOrderIssue = {
  code: PurchaseOrderIssueCode;
  /**
   * The ids of the lines of the original cart the issue is about, for a price mismatch, a quantity mismatch and a
   * removed line.
   */
  lineItemIds?: string[];
  /**
   * The line numbers of the purchase order lines the issue is about, for an added line, which has no line of the
   * original cart.
   */
  externalLineNumbers?: string[];
};

/**
 * The text attributes of a purchase order that the configuration can copy to a custom field of the cart and the order.
 */
export const PURCHASE_ORDER_FIELD_SOURCES = ['externalId', 'poNumber', 'externalSessionId', 'cartId'] as const;

export type PurchaseOrderFieldSource = (typeof PURCHASE_ORDER_FIELD_SOURCES)[number];

/**
 * The custom field each purchase order attribute is copied to, by the name of the field.
 */
export type PurchaseOrderFieldMapping = Partial<Record<PurchaseOrderFieldSource, string>>;

/**
 * An approved purchase order, as the gateway delivered it.
 */
export type PurchaseOrder = {
  /**
   * The gateway's id of this delivery; the same on every retry.
   */
  externalId: string;
  cartId?: string;
  /**
   * The gateway's own reference for the punchout session the purchase order comes from, the `externalSessionId` of
   * that session. Undefined when no line carries it.
   */
  externalSessionId?: string;
  type: 'new' | 'update' | 'delete';
  poNumber: string;
  amount: Money;
  shipping?: Money;
  tax?: Money;
  shippingAddress?: Address;
  billingAddress?: Address;
  lineItems: PurchaseOrderLine[];
};
