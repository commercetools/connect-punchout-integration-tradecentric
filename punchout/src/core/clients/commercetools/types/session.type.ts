/**
 * A reference to a cart, as the Session API writes it.
 */
export type SessionCartRef = { cartRef: { id: string } };

/**
 * A reference to a customer, as the Session API writes it.
 */
export type SessionCustomerRef = { customerRef: { id?: string; externalId?: string } };

/**
 * What a session is created from. The cart is optional: a PunchOut session starts before any cart exists.
 */
export type SessionDraft = {
  metadata: Record<string, unknown>;
  expiresInSeconds?: number;
  cart?: SessionCartRef;
  customer?: SessionCustomerRef;
};

/**
 * A session of the commercetools Session API. It lasts `expiresInSeconds` from its creation, expires on its own at
 * `expiryAt` and cannot be deleted.
 */
export type Session = {
  id: string;
  state: 'ACTIVE' | 'EXPIRED';
  createdAt: string;
  lastModifiedAt: string;
  expiryAt: string;
  metadata: Record<string, unknown>;
  activeCart?: SessionCartRef;
  customer?: SessionCustomerRef;
};

/**
 * A change to a session. `setMetadata` replaces the whole metadata, and `setCart` makes a cart the session's active
 * cart.
 */
export type SessionUpdateAction =
  | { action: 'setMetadata'; metadata: Record<string, unknown> }
  | { action: 'setCart'; cartRef: { id: string } };
