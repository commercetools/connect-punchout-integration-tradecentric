import {
  CommaList,
  GeneratedKey,
  IssuedSecret,
  Milliseconds,
  SecureUrl,
  splitCommaList,
} from '@core/libs/config/env.schema.js';
import { type Environment, loadConfig } from '@core/libs/config/load-config.js';
import {
  PURCHASE_ORDER_FIELD_SOURCES,
  type PurchaseOrderFieldMapping,
  type PurchaseOrderFieldSource,
  PurchaseOrderIssueCode,
} from '@core/services/types/punchout.type.js';
import Type from 'typebox';

/**
 * The purchase order issues the connector accepts without an order hook when the configuration does not list any: the
 * ones the purchase order wins over the cart in, which are a changed price, whose limit is the original cart's age, a
 * changed quantity and a removed line, and a missing shipping method, which does not stop the order. An added line and
 * a missing shipping address are refused.
 */
const DEFAULT_ACCEPTED_ISSUES = [
  PurchaseOrderIssueCode.LineItemPriceMismatch,
  PurchaseOrderIssueCode.LineItemQuantityMismatch,
  PurchaseOrderIssueCode.LineItemRemoved,
  PurchaseOrderIssueCode.MissingShippingMethod,
];

/**
 * The custom type that keeps the custom fields of a purchase order on its cart and order, when the configuration does
 * not name another.
 */
const DEFAULT_ORDER_CUSTOM_TYPE_KEY = 'punchout-tradecentric-order-details';

/**
 * The purchase order attributes copied to custom fields, and the fields, when the configuration does not list any: the
 * id of the purchase order and the id of the punchout session, in TradeCentric's words.
 */
const DEFAULT_ORDER_CUSTOM_FIELDS = 'externalId:tradeCentricOrderId,externalSessionId:tradeCentricSessionId';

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
  MERCHANT_CUSTOMER_HOOK_URL: Type.Optional(SecureUrl()),
  MERCHANT_ORDER_HOOK_URL: Type.Optional(SecureUrl()),
  MERCHANT_TIMEOUT_MS: Milliseconds(30_000),
  PURCHASE_ORDER_MAX_CART_AGE_DAYS: Type.Integer({ minimum: 1, default: 60 }),
  PURCHASE_ORDER_ACCEPTED_ISSUES: Type.Optional(CommaList(Object.values(PurchaseOrderIssueCode))),
  ORDER_CUSTOM_TYPE_KEY: Type.String({ pattern: '^[A-Za-z0-9_-]{2,256}$', default: DEFAULT_ORDER_CUSTOM_TYPE_KEY }),
  ORDER_CUSTOM_FIELDS: CommaList(
    PURCHASE_ORDER_FIELD_SOURCES.map((source) => `${source}:[A-Za-z0-9_-]{2,36}`),
    { default: DEFAULT_ORDER_CUSTOM_FIELDS },
  ),
});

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
   * The customer hook: an optional merchant endpoint that picks the commercetools customer when the connector finds
   * none, or refuses the customer.
   */
  merchantCustomerHookUrl?: string;

  /**
   * The order hook: an optional merchant endpoint that checks the cart built from a purchase order, before the
   * connector creates the order.
   */
  merchantOrderHookUrl?: string;

  merchantTimeoutMs: number;

  /**
   * How many days after its creation a transferred cart's purchase order is accepted without comparing prices, and
   * refused when a price has changed after that. The cart's custom field `purchaseOrderMaxAgeDays` replaces it.
   */
  purchaseOrderMaxCartAgeDays: number;

  /**
   * The issues the connector accepts on a purchase order when there is no order hook. Any other issue refuses it. A
   * changed price, a changed quantity, a removed line and a missing shipping method by default.
   */
  purchaseOrderAcceptedIssues: PurchaseOrderIssueCode[];

  /**
   * The key of the custom type for orders, which also types the cart a purchase order becomes, that has the fields
   * `orderCustomFields` names.
   */
  orderCustomTypeKey: string;

  /**
   * The custom field each purchase order attribute is copied to, such as `externalId` to `tradeCentricOrderId`, by
   * default. The fields are on the custom type `orderCustomTypeKey` names, of type String.
   */
  orderCustomFields: PurchaseOrderFieldMapping;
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
    merchantCustomerHookUrl: variables.MERCHANT_CUSTOMER_HOOK_URL,
    merchantOrderHookUrl: variables.MERCHANT_ORDER_HOOK_URL,
    merchantTimeoutMs: variables.MERCHANT_TIMEOUT_MS,
    purchaseOrderMaxCartAgeDays: variables.PURCHASE_ORDER_MAX_CART_AGE_DAYS,
    purchaseOrderAcceptedIssues: variables.PURCHASE_ORDER_ACCEPTED_ISSUES
      ? splitCommaList<PurchaseOrderIssueCode>(variables.PURCHASE_ORDER_ACCEPTED_ISSUES)
      : DEFAULT_ACCEPTED_ISSUES,
    orderCustomTypeKey: variables.ORDER_CUSTOM_TYPE_KEY,
    orderCustomFields: parseOrderCustomFields(variables.ORDER_CUSTOM_FIELDS),
  };
};

/**
 * The mapping a list of `attribute:field` pairs, which `CommaList` accepted, writes. A later pair replaces an earlier
 * one for the same attribute.
 */
const parseOrderCustomFields = (list: string): PurchaseOrderFieldMapping => {
  const mapping: PurchaseOrderFieldMapping = {};

  for (const pair of splitCommaList(list)) {
    const [source, field] = pair.split(':') as [PurchaseOrderFieldSource, string];
    mapping[source] = field;
  }

  return mapping;
};

let coreConfig: CoreConfig | undefined;

/**
 * The core configuration from `process.env`, read the first time it is asked for and kept after that.
 *
 * @throws ErrorConfiguration naming every missing or invalid variable, never their values.
 */
export const getConfig = (): CoreConfig => {
  coreConfig ??= loadCoreConfig();

  return coreConfig;
};
