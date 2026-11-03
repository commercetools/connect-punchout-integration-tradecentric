import type { ApiRequest } from '@commercetools/platform-sdk';
import type { ApiDependencies } from '@core/clients/commercetools/commercetools.client.js';
import {
  CommercetoolsApiError,
  isCommercetoolsHttpError,
} from '@core/clients/commercetools/errors/commercetools-api.error.js';
import { AppError, ErrorGeneral, ErrorNotFound } from '@core/libs/errors/app.error.js';

/**
 * The resource a single-resource read names, so a 404 becomes an ErrorNotFound for it.
 */
export type NotFoundResource = {
  /**
   * Human name of the resource, such as `cart`.
   */
  resource: string;
  id: string;
};

/**
 * The base of the resource APIs on the platform SDK: one place that runs a request and turns its failures into
 * application errors.
 */
export abstract class CommercetoolsBaseApi {
  protected readonly dependencies: ApiDependencies;

  /**
   * @param dependencies the platform SDK root, shared with the rest of the client.
   */
  constructor(dependencies: ApiDependencies) {
    this.dependencies = dependencies;
  }

  /**
   * Runs a request and answers its body.
   *
   * @param request the platform SDK request to run.
   * @param notFound the resource a single-resource read names, so a 404 becomes an ErrorNotFound.
   * @throws ErrorNotFound when `notFound` is given and commercetools answers 404.
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   * @throws ErrorGeneral when commercetools cannot be reached.
   */
  protected async executeRequest<T>(request: ApiRequest<T>, notFound?: NotFoundResource): Promise<T> {
    try {
      const response = await request.execute();

      return response.body;
    } catch (cause: unknown) {
      if (notFound && isCommercetoolsHttpError(cause) && cause.statusCode === 404) {
        throw new ErrorNotFound(notFound.resource, notFound.id, { cause });
      }

      if (isCommercetoolsHttpError(cause)) {
        throw new CommercetoolsApiError(cause, { cause });
      }

      if (cause instanceof AppError) {
        throw cause;
      }

      throw new ErrorGeneral('The commercetools API could not be reached', { cause });
    }
  }
}
