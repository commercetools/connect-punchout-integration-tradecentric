import type { ApiDependencies } from '@core/clients/commercetools/commercetools.client.js';
import { ErrorBadGateway } from '@core/libs/errors/app.error.js';

/**
 * The customer fields the connector needs.
 */
export type CustomerSummary = {
  id: string;
};

/**
 * The customers of the project, as the connector reads them.
 */
export interface CustomerApi {
  /**
   * The customer with an email, compared without case, or undefined when there is none.
   *
   * @throws ErrorBadGateway when commercetools fails.
   */
  findByEmail(email: string): Promise<CustomerSummary | undefined>;
}

/**
 * The Customer API on the commercetools platform SDK.
 */
export class DefaultCustomerApi implements CustomerApi {
  private readonly dependencies: ApiDependencies;

  /**
   * @param dependencies the platform SDK root, shared with the rest of the client.
   */
  constructor(dependencies: ApiDependencies) {
    this.dependencies = dependencies;
  }

  /**
   * Looks the customer up by `lowercaseEmail`. Quotes and backslashes in the email are escaped, so it cannot change
   * the predicate.
   */
  async findByEmail(email: string): Promise<CustomerSummary | undefined> {
    const escapedEmail = email.toLowerCase().replaceAll('\\', '\\\\').replaceAll('"', '\\"');

    const response = await this.dependencies.root
      .customers()
      .get({ queryArgs: { where: `lowercaseEmail="${escapedEmail}"`, limit: 1 } })
      .execute()
      .catch((cause: unknown) => {
        throw new ErrorBadGateway('The commercetools Customer API failed', { cause });
      });

    const customer = response.body.results[0];

    return customer ? { id: customer.id } : undefined;
  }
}
