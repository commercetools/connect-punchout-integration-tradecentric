import type { Customer } from '@commercetools/platform-sdk';
import type { Session } from '@core/clients/commercetools/types/session.type.js';
import { HttpResponse, http } from 'msw';

export const AUTH_URL = 'https://auth.ct.test';
export const SESSION_URL = 'https://session.ct.test';
export const PROJECT_KEY = 'demo';
export const CLIENT_ID = 'client-id';
export const CLIENT_SECRET = 'client-secret';

/**
 * Answers the OAuth token endpoint with a new token on every call: `token-1`, `token-2`…
 */
export const tokenEndpoint = (expiresIn = 3600) => {
  let issued = 0;
  const requests: Request[] = [];
  const handler = http.post(`${AUTH_URL}/oauth/token`, async ({ request }) => {
    requests.push(request.clone());
    issued += 1;

    return HttpResponse.json({ access_token: `token-${issued}`, expires_in: expiresIn, token_type: 'Bearer' });
  });

  return { handler, requests };
};

/**
 * A customer as the Customer API returns it, with the email and the id the test gives it.
 */
export const aCustomer = (overrides: Partial<Customer> = {}): Customer => ({
  id: 'cus-1',
  version: 1,
  createdAt: '2026-10-28T10:00:00.000Z',
  lastModifiedAt: '2026-10-28T10:00:00.000Z',
  email: 'contact@buyer.com',
  isEmailVerified: false,
  addresses: [],
  shippingAddressIds: [],
  billingAddressIds: [],
  stores: [],
  customerGroupAssignments: [],
  authenticationMode: 'Password',
  ...overrides,
});

/**
 * A session as the Session API returns it.
 */
export const aSession = (overrides: Partial<Session> = {}): Session => ({
  id: 'ses-1',
  state: 'ACTIVE',
  createdAt: '2026-10-28T10:00:00.000Z',
  lastModifiedAt: '2026-10-28T10:00:00.000Z',
  expiryAt: '2026-10-28T11:00:00.000Z',
  metadata: {},
  ...overrides,
});

export const commercetoolsError = (status: number, code: string, message: string) =>
  HttpResponse.json({ statusCode: status, message, errors: [{ code, message }] }, { status });
