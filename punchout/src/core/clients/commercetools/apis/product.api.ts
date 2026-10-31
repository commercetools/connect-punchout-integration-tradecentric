import type { ProductProjection } from '@commercetools/platform-sdk';
import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';
import { quotePredicateText } from '@core/clients/commercetools/apis/query-predicate.js';

/**
 * How many SKUs one query asks for, so the predicate stays short and the products fit in one page.
 */
const SKUS_PER_QUERY = 100;

/**
 * The products of the project, as the connector reads them.
 */
export interface ProductApi {
  /**
   * The SKUs, of those given, that a variant of a published product has.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  findPublishedSkus(skus: string[]): Promise<string[]>;
}

/**
 * The Product Projections API on the commercetools platform SDK.
 */
export class DefaultProductApi extends CommercetoolsBaseApi implements ProductApi {
  /**
   * Queries the current product projections by SKU, 100 SKUs at a time.
   */
  async findPublishedSkus(skus: string[]): Promise<string[]> {
    const found = new Set<string>();

    for (let start = 0; start < skus.length; start += SKUS_PER_QUERY) {
      const batch = skus.slice(start, start + SKUS_PER_QUERY);
      const products = await this.queryBySkus(batch);

      for (const product of products) {
        for (const variant of [product.masterVariant, ...product.variants]) {
          if (variant.sku && batch.includes(variant.sku)) {
            found.add(variant.sku);
          }
        }
      }
    }

    return skus.filter((sku) => found.has(sku));
  }

  /**
   * The published products with a variant that has any of the SKUs.
   */
  private async queryBySkus(skus: string[]): Promise<ProductProjection[]> {
    const skuList = skus.map(quotePredicateText).join(', ');

    const page = await this.executeRequest(
      this.dependencies.root.productProjections().get({
        queryArgs: {
          where: `masterVariant(sku in (${skuList})) or variants(sku in (${skuList}))`,
          staged: false,
          limit: 500,
        },
      }),
    );

    return page.results;
  }
}
