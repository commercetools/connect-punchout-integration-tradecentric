export type ErrorFields = Record<string, unknown>;

export type AppErrorOptions = {
  /**
   * Added to the error entry of the response. Must never carry credentials or internal identifiers.
   */
  fields?: ErrorFields;
  /**
   * Logged, never answered.
   */
  privateFields?: ErrorFields;
  cause?: unknown;
};

/**
 * An error the service expects and knows how to answer. It is rendered in the commercetools error format:
 * `code` becomes the error entry's code and `httpStatus` the response status.
 */
export class AppError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly fields: ErrorFields;
  readonly privateFields: ErrorFields;

  /**
   * @param code commercetools error code, such as `InvalidInput`.
   * @param httpStatus status the response carries.
   * @param message text safe to show to the caller.
   */
  constructor(code: string, httpStatus: number, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = new.target.name;
    this.code = code;
    this.httpStatus = httpStatus;
    this.fields = options.fields ?? {};
    this.privateFields = options.privateFields ?? {};
  }
}

/**
 * The request is not valid: a missing field, a wrong type or a value the flow cannot use.
 */
export class ErrorInvalidInput extends AppError {
  /**
   * @param message what is wrong, in terms the caller can fix.
   */
  constructor(message: string, options: AppErrorOptions = {}) {
    super('InvalidInput', 400, message, options);
  }
}

/**
 * The request is valid, but the resource it acts on is not in a state that allows it, such as a cart that is no longer
 * active.
 */
export class ErrorInvalidOperation extends AppError {
  /**
   * @param message what prevents the operation, in terms the caller can fix.
   */
  constructor(message: string, options: AppErrorOptions = {}) {
    super('InvalidOperation', 400, message, options);
  }
}

/**
 * The session the request names cannot be used as a punchout session, because it is not active, is not a punchout
 * session or has no customer.
 */
export class ErrorInvalidPunchoutSession extends AppError {
  /**
   * @param message what is invalid about the session, in terms the caller can fix.
   */
  constructor(message: string, options: AppErrorOptions = {}) {
    super('InvalidPunchoutSession', 400, message, options);
  }
}

/**
 * The caller did not prove who it is, or proved it with a credential that is not valid.
 */
export class ErrorUnauthorized extends AppError {
  /**
   * @param message why the request is refused, without naming the expected credential.
   */
  constructor(message = 'Unauthorized', options: AppErrorOptions = {}) {
    super('Unauthorized', 401, message, options);
  }
}

/**
 * A resource the request names does not exist, or is not visible to the caller.
 */
export class ErrorNotFound extends AppError {
  /**
   * @param resource human name of the resource, such as `punchout session`.
   * @param id the identifier the request used.
   */
  constructor(resource: string, id: string, options: AppErrorOptions = {}) {
    super('ResourceNotFound', 404, `The ${resource} with id '${id}' was not found`, options);
  }
}

/**
 * The request conflicts with the current state of a resource, such as a cart that was already transferred.
 */
export class ErrorConflict extends AppError {
  /**
   * @param message what the conflict is.
   */
  constructor(message: string, options: AppErrorOptions = {}) {
    super('ConcurrentModification', 409, message, options);
  }
}

/**
 * A system the service depends on did not answer, or answered in a way the service cannot use.
 */
export class ErrorBadGateway extends AppError {
  /**
   * @param message which dependency failed, without its response body.
   */
  constructor(message: string, options: AppErrorOptions = {}) {
    super('BadGateway', 502, message, options);
  }
}

/**
 * A system the service depends on did not answer in time.
 */
export class ErrorGatewayTimeout extends AppError {
  /**
   * @param message which dependency timed out.
   */
  constructor(message: string, options: AppErrorOptions = {}) {
    super('GatewayTimeout', 504, message, options);
  }
}

/**
 * A step of the flow that exists in the API but is not built yet.
 */
export class ErrorNotImplemented extends AppError {
  /**
   * @param feature what is missing, such as `cart transfer`.
   */
  constructor(feature: string, options: AppErrorOptions = {}) {
    super('NotImplemented', 501, `The ${feature} is not implemented yet`, options);
  }
}

/**
 * Anything unexpected. Its message is answered to the merchant's systems, which own the commercetools project it may
 * come from, but never to a third party such as a punchout gateway: the routes they call answer `getPublicMessage`.
 */
export class ErrorGeneral extends AppError {
  /**
   * @param message internal description, logged only.
   */
  constructor(message = 'Internal server error', options: AppErrorOptions = {}) {
    super('General', 500, message, options);
  }
}

/**
 * The service cannot start because its configuration is missing or not valid.
 */
export class ErrorConfiguration extends Error {
  readonly variables: string[];

  /**
   * @param variables names of the variables at fault. Their values are never included.
   */
  constructor(variables: string[]) {
    super(`Invalid configuration: ${variables.join(', ')}`);
    this.name = 'ErrorConfiguration';
    this.variables = variables;
  }
}
