import type { ApiRequest, ByProjectKeyRequestBuilder } from '@commercetools/platform-sdk';
import {
  CommercetoolsApiError,
  isCommercetoolsHttpError,
} from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { convertTransportError } from '@core/clients/commercetools/errors/transport-error.js';
import { AppError, ErrorNotFound } from '@core/libs/errors/app.error.js';

/**
 * The resource a single-resource lookup names, so a 404 becomes an ErrorNotFound for it.
 */
export type NotFoundResource = {
  /**
   * Human name of the resource, such as `cart`.
   */
  resource: string;
  id: string;
};

/**
 * What the resource APIs are built from: the platform SDK root, shared with the rest of the client.
 */
export type CommercetoolsBaseApiOpts = {
  root: ByProjectKeyRequestBuilder;
};

/**
 * The base of the resource APIs on the platform SDK: one place that runs a request and turns its failures into
 * application errors.
 */
export abstract class CommercetoolsBaseApi {
  protected readonly root: ByProjectKeyRequestBuilder;

  /**
   * @param opts the platform SDK root the requests run on.
   */
  constructor(opts: CommercetoolsBaseApiOpts) {
    this.root = opts.root;
  }

  /**
   * Runs a request and answers its body.
   *
   * @param request the platform SDK request to run.
   * @param notFound the resource a single-resource lookup names, so a 404 becomes an ErrorNotFound.
   * @throws ErrorNotFound when `notFound` is given and commercetools answers 404.
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   * @throws ErrorGatewayTimeout when the call times out.
   * @throws ErrorBadGateway when the connection fails.
   * @throws ErrorGeneral when the call fails for any other reason.
   */
  protected async executeRequest<T>(request: ApiRequest<T>, notFound?: NotFoundResource): Promise<T> {
    try {
      const response = await request.execute();

      return response.body;
    } catch (error: unknown) {
      if (notFound && isCommercetoolsHttpError(error) && error.statusCode === 404) {
        throw new ErrorNotFound(notFound.resource, notFound.id, { cause: error });
      }

      if (isCommercetoolsHttpError(error)) {
        throw new CommercetoolsApiError(error, { cause: error });
      }

      if (error instanceof AppError) {
        throw error;
      }

      throw convertTransportError(error, 'commercetools API');
    }
  }

  /**
   * A text as a quoted literal of a commercetools query predicate. Quotes and backslashes are escaped, so the text
   * cannot change the predicate.
   *
   * @param text any text, such as an email or a SKU.
   */
  protected quotePredicateText(text: string): string {
    return `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
  }
}
