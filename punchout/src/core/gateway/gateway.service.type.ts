import type { PunchoutCart, PunchoutCartResult, PunchoutSession } from '@core/services/types/punchout.type.js';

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
  sendCart(session: PunchoutSession, cart: PunchoutCart): Promise<PunchoutCartResult>;
}
