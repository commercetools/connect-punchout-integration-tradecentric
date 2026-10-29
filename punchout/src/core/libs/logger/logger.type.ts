/**
 * The logger every part of the service writes to. Same shape as the one in connect-payments-sdk.
 */
export interface Logger {
  debug(obj: object, message: string): void;
  info(obj: object, message: string): void;
  warn(obj: object, message: string): void;
  error(obj: object, message: string): void;
}
