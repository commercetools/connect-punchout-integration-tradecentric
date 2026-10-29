import { GeneratedKey, IssuedSecret, Milliseconds, SecureUrl } from '@core/libs/config/env.schema.js';
import { type Environment, loadConfig } from '@core/libs/config/load-config.js';
import Type from 'typebox';

/**
 * The environment variables of the TradeCentric gateway.
 */
const TradeCentricEnvironmentSchema = Type.Object({
  TRADECENTRIC_API_URL: SecureUrl({ default: 'https://connect.tradecentric.com' }),
  TRADECENTRIC_INBOUND_API_KEY: GeneratedKey(),
  TRADECENTRIC_OUTBOUND_API_KEY: IssuedSecret(),
  TRADECENTRIC_TIMEOUT_MS: Milliseconds(30_000),
});

/**
 * The configuration of the TradeCentric gateway.
 */
export type TradeCentricConfig = {
  /**
   * TradeCentric's API. Every call goes here, the return cart included: the connector takes only the path of a
   * session's `return_url`, so it never calls a host the request names.
   */
  apiUrl: string;

  /**
   * The key TradeCentric sends to call the connector.
   */
  inboundApiKey: string;

  /**
   * The `apikey` TradeCentric issued for the supplier account, sent in the body of every call that needs it, such as
   * confirmations.
   */
  outboundApiKey: string;

  timeoutMs: number;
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
    outboundApiKey: variables.TRADECENTRIC_OUTBOUND_API_KEY,
    timeoutMs: variables.TRADECENTRIC_TIMEOUT_MS,
  };
};
