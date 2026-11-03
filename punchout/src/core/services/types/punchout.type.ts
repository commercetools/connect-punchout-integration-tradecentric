/**
 * The PunchOut vocabulary core speaks, independent of any PunchOut gateway. A gateway maps its own payloads to and
 * from these types. Amounts are decimal numbers in the currency's major unit, as the gateways send them.
 */

/**
 * Who is punching out, with only what the buyer's e-procurement system chose to send.
 */
export type Buyer = {
  email?: string;
  name?: string;
  /**
   * The buyer's id in the e-procurement system, stable across sessions.
   */
  uniqueId?: string;
  organization?: { id?: string; name: string };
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
  buyer: Buyer;
  shipTo?: Address;
  /**
   * Where the gateway expects the cart back.
   */
  returnUrl: string;
  /**
   * The gateway's own reference for the session, echoed in every later message.
   */
  externalSessionId: string;
  /**
   * Anything else the gateway sent, kept as it arrived.
   */
  extras: Record<string, unknown>;
};

/**
 * An open PunchOut session, as the merchant sees it.
 */
export type PunchoutSession = {
  id: string;
  operation: 'create' | 'edit' | 'inspect';
  /**
   * The commercetools customer the buyer is, found by the buyer's email when the session opened.
   */
  customerId: string;
  buyer: Buyer;
  shipTo?: Address;
  returnUrl: string;
  externalSessionId: string;
  expiresAt: string;
};

/**
 * What the merchant may say about one line of the cart it transfers. Every field it leaves out is read from the cart.
 */
export type CartTransferLineRequest = {
  /**
   * The id of the line item or custom line item in the cart.
   */
  id: string;
  description?: string;
  unitOfMeasure?: string;
  classification?: string;
  classificationScheme?: string;
  manufacturerName?: string;
  manufacturerPartNumber?: string;
  leadTimeDays?: number;
};

/**
 * The merchant's request to transfer a cart. The connector reads the cart, and the request only overrides how its
 * lines, shipping and tax are described. Amounts always come from the cart.
 */
export type CartTransferRequest = {
  cartId: string;
  shippingDescription?: string;
  taxDescription?: string;
  lineItems?: CartTransferLineRequest[];
  customLineItems?: CartTransferLineRequest[];
};

/**
 * One line of the cart the connector sends to the gateway. Amounts are net.
 */
export type CartTransferLine = {
  /**
   * The cart id without dashes and the line's number, unique within the transfer. It comes back on the purchase order
   * line.
   */
  externalLineId: string;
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
 * The cart the connector sends to the gateway, built from the commercetools cart. The lines, net shipping and tax add
 * up to `total`, the gross total of the cart, within the rounding of the unit prices.
 */
export type CartTransfer = {
  cartId: string;
  currency: string;
  total: number;
  shipping?: number;
  shippingDescription?: string;
  tax?: number;
  taxDescription?: string;
  lines: CartTransferLine[];
};

export type PurchaseOrderLine = {
  lineNumber: string;
  quantity: number;
  sku?: string;
  /**
   * The `externalLineId` of the transferred cart line, when the e-procurement system kept it.
   */
  lineId?: string;
  unitPrice?: number;
  description?: string;
  unitOfMeasure?: string;
  externalSessionId?: string;
  requestedDeliveryDate?: string;
  comments?: string;
};

/**
 * An approved purchase order, as the gateway delivered it.
 */
export type PurchaseOrder = {
  /**
   * The gateway's id of this delivery; the same on every retry.
   */
  externalId: string;
  /**
   * The buyer's purchase order number.
   */
  poNumber: string;
  orderDate: string;
  type: 'new' | 'update' | 'delete';
  currency: string;
  total: number;
  shipTo?: Address;
  billTo?: Address;
  contact?: { name?: string; email?: string; phone?: string };
  lines: PurchaseOrderLine[];
  extras: Record<string, unknown>;
};
