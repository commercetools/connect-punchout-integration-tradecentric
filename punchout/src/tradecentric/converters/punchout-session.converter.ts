import type { Address, PunchoutCustomerDraft, PunchoutSessionDraft } from '@core/services/types/punchout.type.js';
import type { TradeCentricPunchoutSessionDraft } from '@tradecentric/dtos/setup-request.dto.js';

/**
 * Converts TradeCentric's session request into the punchout session draft core understands. TradeCentric sends `null`
 * for the fields it leaves empty; they become `undefined`, so they are left out once serialized. A session request without
 * an operation is a `create`.
 *
 * @param request a validated session request.
 */
export const convertPunchoutSessionDraft = (request: TradeCentricPunchoutSessionDraft): PunchoutSessionDraft => ({
  operation: request.params.body.operation ?? 'create',
  customer: convertCustomer(request),
  shippingAddress: convertShippingAddress(request),
  externalSessionId: getExternalSessionId(request),
  additionalData: {
    redirectUrl: request.redirect_url ?? undefined,
    mode: request.params.mode ?? undefined,
    buyerCookie: request.params.body.buyercookie ?? undefined,
    items: request.params.body.items ?? undefined,
  },
});

/**
 * Converts the contact and the custom organisation fields of a session request into the customer.
 */
const convertCustomer = (request: TradeCentricPunchoutSessionDraft): PunchoutCustomerDraft => {
  const contact = request.params.body.contact;
  const custom = Array.isArray(request.params.custom) ? undefined : request.params.custom;

  return {
    externalId: contact?.unique ?? undefined,
    email: contact?.email ?? undefined,
    name: contact?.name ?? undefined,
    organization: custom?.organisation_name
      ? { id: custom.organisation_id ?? undefined, name: custom.organisation_name }
      : undefined,
  };
};

/**
 * Converts the shipping data of a session request into the buyer's ship-to, when it has every required part.
 */
const convertShippingAddress = (request: TradeCentricPunchoutSessionDraft): Address | undefined => {
  const shipping = request.params.body.shipping?.data;

  if (!shipping?.shipping_street || !shipping.shipping_city || !shipping.shipping_zip || !shipping.country_id) {
    return undefined;
  }

  return {
    id: shipping.shipping_id ?? undefined,
    name: shipping.address_name ?? undefined,
    streets: shipping.shipping_street,
    city: shipping.shipping_city,
    state: shipping.shipping_state ?? undefined,
    postalCode: shipping.shipping_zip,
    country: shipping.shipping_country ?? shipping.country_id,
    countryCode: shipping.country_id,
  };
};

/**
 * TradeCentric's external session id: `pos` when it sends one, otherwise the last segment of the return URL, such as
 * `fV6ae1e2e82fa51` in `…/gateway/link/api/id/fV6ae1e2e82fa51`.
 */
const getExternalSessionId = (request: TradeCentricPunchoutSessionDraft): string => {
  if (request.pos) {
    return request.pos;
  }

  const segments = new URL(request.return_url).pathname.split('/').filter((segment) => segment !== '');

  return segments.at(-1) ?? '';
};
