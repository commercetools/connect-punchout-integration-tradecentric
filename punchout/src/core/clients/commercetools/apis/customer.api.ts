import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';
import { quotePredicateText } from '@core/clients/commercetools/apis/query-predicate.js';

export type CustomerSummary = {
  id: string;
};

/**
 * The shape of a commercetools id.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The customers of the project, as the connector reads them.
 */
export interface CustomerApi {
  /**
   * The customer whose id or key is the given text, or undefined when there is none.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  findByIdOrKey(idOrKey: string): Promise<CustomerSummary | undefined>;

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
   * Looks the customer up by `key`, and by `id` too when the text is a UUID, which commercetools requires of an id
   * predicate.
   */
  async findByIdOrKey(idOrKey: string): Promise<CustomerSummary | undefined> {
    const quoted = quotePredicateText(idOrKey);
    const where = UUID.test(idOrKey) ? `id=${quoted} or key=${quoted}` : `key=${quoted}`;
    const page = await this.executeRequest(this.dependencies.root.customers().get({ queryArgs: { where, limit: 1 } }));

    const customer = page.results[0];

    return customer ? { id: customer.id } : undefined;
  }

  /**
   * Looks the customer up by `lowercaseEmail`.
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
