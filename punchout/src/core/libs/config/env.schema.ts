import Type from 'typebox';

/**
 * `https://` with a host, or `http://` to localhost for local development, and no whitespace.
 */
const SECURE_URL = '^(https://[^\\s/?#]+|http://(localhost|127\\.0\\.0\\.1)(:\\d+)?)([/?#]\\S*)?$';

/**
 * At least 32 base64url characters, as `tools/generate-secrets.ts` writes them.
 */
const GENERATED_KEY = '^[A-Za-z0-9_-]{32,}$';

/**
 * A URL the connector calls. Anything other than HTTPS is refused, except localhost.
 */
export const SecureUrl = (options: { default?: string } = {}) => Type.String({ pattern: SECURE_URL, ...options });

/**
 * A key the connector generates for itself and shares with one system.
 */
export const GeneratedKey = () => Type.String({ pattern: GENERATED_KEY });

/**
 * A credential another system issued: any value without whitespace.
 */
export const IssuedSecret = () => Type.String({ pattern: '^\\S+$' });

/**
 * A list of values separated by commas, each one of the allowed values. Spaces around the commas are ignored.
 *
 * @param values the values the list can hold.
 * @param options the list that applies when the variable is not set.
 */
export const CommaList = (values: readonly string[], options: { default?: string } = {}) => {
  const value = `(${values.join('|')})`;

  return Type.String({ pattern: `^\\s*${value}(\\s*,\\s*${value})*\\s*$`, ...options });
};

/**
 * The values of a list `CommaList` accepted, in order.
 */
export const splitCommaList = <T extends string>(list: string | undefined): T[] =>
  list === undefined ? [] : (list.split(',').map((value) => value.trim()) as T[]);

/**
 * A whole number of milliseconds between 1 and 60 seconds.
 */
export const Milliseconds = (defaultValue: number) =>
  Type.Integer({ minimum: 1, maximum: 60_000, default: defaultValue });
