import type { CartTransfer, PunchoutSession, PurchaseOrderAck } from '@core/services/types/punchout.type.js';

/**
 * What the connector asks of the PunchOut gateway, the platform between the buyers' e-procurement systems and the
 * merchant. Each gateway implements it in its own folder, converting these types to its own format before calling its
 * API.
 */
export interface PunchoutGatewayService {
  /**
   * Sends a transferred cart back to the gateway and answers where it wants the browser sent.
   *
   * @throws ErrorBadGateway when the gateway refuses or fails.
   */
  sendCartTransfer(session: PunchoutSession, cart: CartTransfer): Promise<{ redirectUrl: string }>;

  /**
   * Sends the merchant's acknowledgment of a purchase order.
   *
   * @throws ErrorBadGateway when the gateway refuses or fails.
   */
  sendPurchaseOrderAck(ack: PurchaseOrderAck): Promise<void>;
}
