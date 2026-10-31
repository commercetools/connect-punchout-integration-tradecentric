import type { ApiDependencies } from '@core/clients/commercetools/commercetools.client.js';
import { ErrorBadGateway } from '@core/libs/errors/app.error.js';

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
   * @throws ErrorBadGateway when commercetools fails.
   */
  getSettings(): Promise<ProjectSettings>;
}

/**
 * The Project API on the commercetools platform SDK. Project settings rarely change, so they are read once and kept.
 */
export class DefaultProjectApi implements ProjectApi {
  private settings: ProjectSettings | undefined;
  private readonly dependencies: ApiDependencies;

  /**
   * @param dependencies the platform SDK root, shared with the rest of the client.
   */
  constructor(dependencies: ApiDependencies) {
    this.dependencies = dependencies;
  }

  /**
   * Reads the project on the first call and answers the same settings afterwards.
   */
  async getSettings(): Promise<ProjectSettings> {
    if (this.settings) {
      return this.settings;
    }

    const response = await this.dependencies.root
      .get()
      .execute()
      .catch((cause: unknown) => {
        throw new ErrorBadGateway('The commercetools Project API failed', { cause });
      });

    this.settings = { languages: response.body.languages };

    return this.settings;
  }
}
