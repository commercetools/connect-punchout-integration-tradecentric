import type { ConnectApi } from '../../helpers/connect-api.ts';

/**
 * One request the code under test sent to the fake Connect API.
 */
export type SentRequest = { method: 'GET' | 'POST' | 'DELETE'; path: string; body?: unknown };

/**
 * Creates a fake Connect API that records every request and answers with whatever `respond` returns for it. A GET
 * answered with undefined stands for a 404.
 *
 * @param respond builds the answer to each request.
 * @returns the fake API and the requests it has received, in order.
 */
export const createFakeConnectApi = (
  respond: (request: SentRequest) => unknown,
): { api: ConnectApi; sentRequests: SentRequest[] } => {
  const sentRequests: SentRequest[] = [];

  const api: ConnectApi = {
    async get<TResponse>(path: string) {
      const request: SentRequest = { method: 'GET', path };
      sentRequests.push(request);

      return respond(request) as TResponse | undefined;
    },
    async post<TResponse>(path: string, body: unknown) {
      const request: SentRequest = { method: 'POST', path, body };
      sentRequests.push(request);

      return respond(request) as TResponse;
    },
    async delete<TResponse>(path: string) {
      const request: SentRequest = { method: 'DELETE', path };
      sentRequests.push(request);

      return respond(request) as TResponse;
    },
  };

  return { api, sentRequests };
};
