import { CommercetoolsBaseApi } from '@core/clients/commercetools/apis/commercetools-base.api.js';

/**
 * The project settings the connector needs.
 */
export type ProjectSettings = {
  /**
   * The project's languages, in the order the project lists them.
   */
  languages: string[];
};

/**
 * The project's settings, as the connector reads them.
 */
export interface ProjectApi {
  /**
   * The project's settings.
   *
   * @throws CommercetoolsApiError with commercetools' code, message and status when commercetools answers an error.
   */
  getSettings(): Promise<ProjectSettings>;
}

/**
 * The Project API on the commercetools platform SDK. Project settings rarely change, so they are read once and kept.
 */
export class DefaultProjectApi extends CommercetoolsBaseApi implements ProjectApi {
  private settings: ProjectSettings | undefined;

  /**
   * Reads the project on the first call and answers the same settings afterwards.
   */
  async getSettings(): Promise<ProjectSettings> {
    if (this.settings) {
      return this.settings;
    }

    const project = await this.executeRequest(this.dependencies.root.get());

    this.settings = { languages: project.languages };

    return this.settings;
  }
}
