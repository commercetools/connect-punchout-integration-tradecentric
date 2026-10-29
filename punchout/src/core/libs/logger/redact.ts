export const REDACTED = '[REDACTED]';

/**
 * Keys that carry credentials in this service's traffic, compared without case, dashes or underscores.
 */
const SECRET_KEYS = [
  'authorization',
  'apikey',
  'xapikey',
  'sharedsecret',
  'clientsecret',
  'secret',
  'password',
  'token',
];

const normalise = (key: string): string => key.toLowerCase().replace(/[-_]/g, '');

/**
 * Copies a log entry with every credential replaced by `[REDACTED]`, at any depth and inside arrays.
 * The original entry is left untouched.
 *
 * @param entry the fields of a log line.
 * @param extraKeys keys to redact on top of the defaults, such as `email`.
 */
export const redactSecrets = <T>(entry: T, extraKeys: string[] = []): T => {
  const keys = new Set([...SECRET_KEYS, ...extraKeys.map(normalise)]);

  return redactValue(entry, keys) as T;
};

/**
 * Walks a value, replacing the value of every key in `keys`.
 */
const redactValue = (value: unknown, keys: Set<string>): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, keys));
  }

  if (!isPlainObject(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, keys.has(normalise(key)) ? REDACTED : redactValue(inner, keys)]),
  );
};

/**
 * True for object literals, false for errors, dates and other class instances, which are logged as they are.
 */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
