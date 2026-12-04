import type { FieldDefinition, Type, TypeDraft } from '@commercetools/platform-sdk';
import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';

/**
 * A custom type at a version, as every change to it names it.
 */
export type VersionedType = {
  id: string;
  version: number;
};

/**
 * The custom types of the project, as the connector reads and writes them.
 */
export interface CustomTypeApi {
  /**
   * The custom type with a key, or undefined when there is none.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  findByKey(key: string): Promise<Type | undefined>;

  /**
   * Creates a custom type.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  create(draft: TypeDraft): Promise<Type>;

  /**
   * Adds a field definition to a custom type at its version.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  addFieldDefinition(type: VersionedType, fieldDefinition: FieldDefinition): Promise<Type>;
}

/**
 * The Custom Type API on the commercetools platform SDK.
 */
export class DefaultCustomTypeApi extends CommercetoolsBaseApi implements CustomTypeApi {
  /**
   * Queries the types by `key`.
   */
  async findByKey(key: string): Promise<Type | undefined> {
    const page = await this.executeRequest(
      this.root
        .types()
        .get({ queryArgs: { where: `key=${this.quotePredicateText(key)}`, limit: 1, withTotal: false } }),
    );

    return page.results[0];
  }

  /**
   * Posts the draft to the types endpoint.
   */
  async create(draft: TypeDraft): Promise<Type> {
    return this.executeRequest(this.root.types().post({ body: draft }));
  }

  /**
   * Posts an `addFieldDefinition` action to the type.
   */
  async addFieldDefinition(type: VersionedType, fieldDefinition: FieldDefinition): Promise<Type> {
    return this.executeRequest(
      this.root
        .types()
        .withId({ ID: type.id })
        .post({ body: { version: type.version, actions: [{ action: 'addFieldDefinition', fieldDefinition }] } }),
    );
  }
}
