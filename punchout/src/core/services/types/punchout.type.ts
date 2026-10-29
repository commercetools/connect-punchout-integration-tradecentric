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
 * A cart line as the merchant transfers it. `lineId` comes back on the purchase order line.
 */
export type CartLine = {
  lineId: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  description: string;
  unitOfMeasure?: string;
  classification?: string;
  imageUrl?: string;
};

export type CartTransfer = {
  currency: string;
  lines: CartLine[];
  shipping?: number;
  tax?: number;
};

export type PurchaseOrderLine = {
  lineNumber: string;
  quantity: number;
  sku?: string;
  /**
   * The `lineId` of the transferred cart line, when the e-procurement system kept it.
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

export type PurchaseOrderAckStatus = 'accepted' | 'rejected' | 'changed';

/**
 * The merchant's answer to a purchase order, line by line.
 */
export type PurchaseOrderAck = {
  externalId: string;
  poNumber: string;
  orderId: string;
  status: PurchaseOrderAckStatus;
  lines: Array<{
    lineNumber: string;
    status: PurchaseOrderAckStatus | 'backordered';
    quantity: number;
    sku?: string;
    unitPrice?: number;
    shipmentDate?: string;
    comment?: string;
  }>;
};
