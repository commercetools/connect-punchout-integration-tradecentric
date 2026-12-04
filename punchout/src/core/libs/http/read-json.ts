import { ErrorBadGateway } from '@core/libs/errors/app.error.js';

/**
 * Reads the JSON body of a successful response.
 *
 * @param response a response with a success status.
 * @param target the system that answered, such as `commercetools Session API`.
 * @throws ErrorBadGateway when the body is not JSON, with the parse error kept only as the logged cause, since its
 * message can quote the body.
 */
export const readJson = async <T>(response: Response, target: string): Promise<T> => {
  try {
    return (await response.json()) as T;
  } catch (error: unknown) {
    throw new ErrorBadGateway(`The ${target} answered a body that is not JSON`, { cause: error });
  }
};
