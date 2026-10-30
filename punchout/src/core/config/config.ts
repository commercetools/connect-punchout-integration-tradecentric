import { GeneratedKey, IssuedSecret, Milliseconds, SecureUrl } from '@core/libs/config/env.schema.js';
import { type Environment, loadConfig } from '@core/libs/config/load-config.js';
import { ErrorConfiguration } from '@core/libs/errors/app.error.js';
import Type, { type Static } from 'typebox';
import { Value } from 'typebox/value';

/**
 * The environment variables every connector built from the template reads. Connect provides the CTP_* variables except
 * CTP_SESSION_URL.
 */
const CoreEnvironmentSchema = Type.Object({
  PORT: Type.Integer({ minimum: 1, maximum: 65_535, default: 8080 }),
  LOG_LEVEL: Type.Union([Type.Literal('error'), Type.Literal('warn'), Type.Literal('info'), Type.Literal('debug')], {
    default: 'info',
  }),
  CTP_PROJECT_KEY: Type.String({ pattern: '^[a-z0-9_-]+$' }),
  CTP_CLIENT_ID: IssuedSecret(),
  CTP_CLIENT_SECRET: IssuedSecret(),
  CTP_SCOPE: Type.String({ pattern: '^[a-z0-9_:\\- ]*$', default: '' }),
  CTP_AUTH_URL: SecureUrl(),
  CTP_API_URL: SecureUrl(),
  CTP_SESSION_URL: SecureUrl({ default: 'https://session.europe-west1.gcp.commercetools.com' }),
  MERCHANT_INBOUND_API_KEY: GeneratedKey(),
  MERCHANT_OUTBOUND_HMAC_KEY: GeneratedKey(),
  MERCHANT_START_URL: SecureUrl(),
  MERCHANT_ERROR_URL: SecureUrl(),
  MERCHANT_BUYER_URL: Type.Optional(SecureUrl()),
  MERCHANT_ORDER_URL: Type.Optional(SecureUrl()),
  MERCHANT_TIMEOUT_MS: Milliseconds(30_000),
  PRODUCT_ATTRIBUTES: Type.Optional(Type.String()),
});

/**
 * The product attribute a cart line field is read from, when the cart transfer request does not give it.
 */
const AttributeName = () => Type.Optional(Type.String({ minLength: 1, maxLength: 256 }));

/**
 * What `PRODUCT_ATTRIBUTES` may hold: an attribute name for any of the cart line fields, and nothing else.
 */
const ProductAttributesSchema = Type.Object(
  {
    unitOfMeasure: AttributeName(),
    classification: AttributeName(),
    classificationDomain: AttributeName(),
    manufacturer: AttributeName(),
    manufacturerPartNumber: AttributeName(),
    leadTimeDays: AttributeName(),
  },
  { additionalProperties: false },
);

/**
 * The product attribute each descriptive cart line field is read from.
 */
export type ProductAttributeNames = Required<Static<typeof ProductAttributesSchema>>;

/**
 * The attribute names the cart transfer reads when `PRODUCT_ATTRIBUTES` does not name others.
 */
export const DEFAULT_PRODUCT_ATTRIBUTES: ProductAttributeNames = {
  unitOfMeasure: 'unit-of-measure',
  classification: 'classification',
  classificationDomain: 'classification-domain',
  manufacturer: 'manufacturer',
  manufacturerPartNumber: 'manufacturer-part-number',
  leadTimeDays: 'lead-time-days',
};

/**
 * The configuration every connector built from the template needs.
 */
export type CoreConfig = {
  port: number;
  logLevel: 'error' | 'warn' | 'info' | 'debug';

  projectKey: string;
  clientId: string;
  clientSecret: string;

  /**
   * Space-separated scopes, such as `manage_sessions:demo`.
   */
  scope: string;

  authUrl: string;
  apiUrl: string;
  sessionUrl: string;

  /**
   * The key the merchant system sends to call the connector.
   */
  merchantInboundApiKey: string;

  /**
   * The key the connector signs its calls to the merchant system with.
   */
  merchantOutboundHmacKey: string;

  /**
   * The merchant site page that signs the buyer in. The connector adds `?session=<id>`.
   */
  merchantStartUrl: string;

  /**
   * The merchant site page that explains why a punchout session could not open. The connector adds `?error=<type>`.
   */
  merchantErrorUrl: string;

  /**
   * The buyer hook: an optional merchant endpoint that picks the customer for a buyer, or refuses the buyer.
   */
  merchantBuyerUrl?: string;

  /**
   * The order hook: an optional merchant endpoint that checks the cart built from a purchase order, before the
   * connector creates the order.
   */
  merchantOrderUrl?: string;

  merchantTimeoutMs: number;

  /**
   * The product attributes the cart transfer reads a line's descriptive fields from.
   */
  productAttributes: ProductAttributeNames;
};

/**
 * Reads and checks the core configuration from the environment.
 *
 * @param env the environment to read, `process.env` by default.
 * @throws ErrorConfiguration naming every missing or invalid variable, never their values.
 */
export const loadCoreConfig = (env: Environment = process.env): CoreConfig => {
  const variables = loadConfig(CoreEnvironmentSchema, env);

  return {
    port: variables.PORT,
    logLevel: variables.LOG_LEVEL,
    projectKey: variables.CTP_PROJECT_KEY,
    clientId: variables.CTP_CLIENT_ID,
    clientSecret: variables.CTP_CLIENT_SECRET,
    scope: variables.CTP_SCOPE,
    authUrl: variables.CTP_AUTH_URL,
    apiUrl: variables.CTP_API_URL,
    sessionUrl: variables.CTP_SESSION_URL,
    merchantInboundApiKey: variables.MERCHANT_INBOUND_API_KEY,
    merchantOutboundHmacKey: variables.MERCHANT_OUTBOUND_HMAC_KEY,
    merchantStartUrl: variables.MERCHANT_START_URL,
    merchantErrorUrl: variables.MERCHANT_ERROR_URL,
    merchantBuyerUrl: variables.MERCHANT_BUYER_URL,
    merchantOrderUrl: variables.MERCHANT_ORDER_URL,
    merchantTimeoutMs: variables.MERCHANT_TIMEOUT_MS,
    productAttributes: parseProductAttributes(variables.PRODUCT_ATTRIBUTES),
  };
};

/**
 * The product attributes `PRODUCT_ATTRIBUTES` names, over the defaults.
 *
 * @param value the JSON object of the variable, if set.
 * @throws ErrorConfiguration naming `PRODUCT_ATTRIBUTES` when it is not JSON or names an unknown field.
 */
const parseProductAttributes = (value: string | undefined): ProductAttributeNames => {
  if (value === undefined) {
    return DEFAULT_PRODUCT_ATTRIBUTES;
  }

  const parsed = parseJson(value);

  if (!Value.Check(ProductAttributesSchema, parsed)) {
    throw new ErrorConfiguration(['PRODUCT_ATTRIBUTES']);
  }

  return { ...DEFAULT_PRODUCT_ATTRIBUTES, ...parsed };
};

/**
 * The value a JSON text holds, or undefined when it does not parse.
 */
const parseJson = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};
