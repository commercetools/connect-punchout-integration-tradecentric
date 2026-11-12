import { GeneratedKey, Milliseconds, SecureUrl } from '@core/libs/config/env.schema.js';
import { type Environment, loadConfig } from '@core/libs/config/load-config.js';
import Type from 'typebox';

/**
 * The environment variables of the TradeCentric gateway.
 */
const TradeCentricEnvironmentSchema = Type.Object({
  TRADECENTRIC_API_URL: SecureUrl({ default: 'https://connect.tradecentric.com' }),
  TRADECENTRIC_INBOUND_API_KEY: GeneratedKey(),
  TRADECENTRIC_TIMEOUT_MS: Milliseconds(30_000),
  TRADECENTRIC_ORDER_TYPE_KEY: Type.Optional(Type.String({ pattern: '^[A-Za-z0-9_-]{2,256}$' })),
});

export type TradeCentricConfig = {
  /**
   * TradeCentric's API. Every call goes here, the return cart included: the connector builds the return path itself
   * from the session's external id, so it never calls a host the request names.
   */
  apiUrl: string;

  /**
   * The key TradeCentric sends to call the connector.
   */
  inboundApiKey: string;

  timeoutMs: number;

  /**
   * The key of the existing custom type that carries the TradeCentric id on carts and orders. Undefined when the
   * connector manages its own type, under the default key.
   */
  orderTypeKey?: string;
};

/**
 * Reads and checks the TradeCentric configuration from the environment.
 *
 * @param env the environment to read, `process.env` by default.
 * @throws ErrorConfiguration naming every missing or invalid variable, never their values.
 */
export const loadTradeCentricConfig = (env: Environment = process.env): TradeCentricConfig => {
  const variables = loadConfig(TradeCentricEnvironmentSchema, env);

  return {
    apiUrl: variables.TRADECENTRIC_API_URL,
    inboundApiKey: variables.TRADECENTRIC_INBOUND_API_KEY,
    timeoutMs: variables.TRADECENTRIC_TIMEOUT_MS,
    orderTypeKey: variables.TRADECENTRIC_ORDER_TYPE_KEY,
  };
};

let tradeCentricConfig: TradeCentricConfig | undefined;

/**
 * The TradeCentric configuration from `process.env`, read the first time it is asked for and kept after that.
 *
 * @throws ErrorConfiguration naming every missing or invalid variable, never their values.
 */
export const getTradeCentricConfig = (): TradeCentricConfig => {
  tradeCentricConfig ??= loadTradeCentricConfig();

  return tradeCentricConfig;
};
