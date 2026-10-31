import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';
import { quotePredicateText } from '@core/clients/commercetools/apis/query-predicate.js';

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
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  findByEmail(email: string): Promise<CustomerSummary | undefined>;
}

/**
 * The Customer API on the commercetools platform SDK.
 */
export class DefaultCustomerApi extends CommercetoolsBaseApi implements CustomerApi {
  /**
   * Looks the customer up by `lowercaseEmail`, with the email quoted so it cannot change the predicate.
   */
  async findByEmail(email: string): Promise<CustomerSummary | undefined> {
    const page = await this.executeRequest(
      this.dependencies.root
        .customers()
        .get({ queryArgs: { where: `lowercaseEmail=${quotePredicateText(email.toLowerCase())}`, limit: 1 } }),
    );

    const customer = page.results[0];

    return customer ? { id: customer.id } : undefined;
  }
}
