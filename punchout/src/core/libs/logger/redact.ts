import { describeError } from '@core/libs/errors/describe-error.js';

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
 * An email address inside a text, such as the one a merchant's refusal or an error message quotes.
 */
const EMAIL_ADDRESS = /[^\s@'"<>,;()]+@[^\s@'"<>,;()]+\.[^\s@'"<>,;()]+/g;

/**
 * An email address cut to its first three characters, or to half of it when it is shorter than six, followed by `***`.
 * A log line can tell whose address it is without spelling it, and what is left has no domain, so the redaction of
 * email addresses leaves it as it is.
 */
export const maskEmail = (email: string): string => `${email.slice(0, Math.min(3, Math.floor(email.length / 2)))}***`;

/**
 * Copies a log entry with every credential replaced by `[REDACTED]`, at any depth and inside arrays, every email
 * address inside a text masked the same way, and every error replaced by its description. The original entry is left
 * untouched.
 *
 * @param entry the fields of a log line.
 * @param extraKeys keys to redact on top of the defaults, such as `email`.
 */
export const redactSecrets = <T>(entry: T, extraKeys: string[] = []): T => {
  const keys = new Set([...SECRET_KEYS, ...extraKeys.map(normalise)]);

  return redactValue(entry, keys) as T;
};

/**
 * Walks a value, replacing the value of every key in `keys` and the email addresses inside its texts.
 */
const redactValue = (value: unknown, keys: Set<string>): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, keys));
  }

  if (typeof value === 'string') {
    return value.replace(EMAIL_ADDRESS, REDACTED);
  }

  if (value instanceof Error) {
    return redactValue(describeError(value), keys);
  }

  if (!isPlainObject(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, keys.has(normalise(key)) ? REDACTED : redactValue(inner, keys)]),
  );
};

/**
 * True for object literals, false for errors, dates and other class instances. Errors are logged by their description,
 * which leaves out the request and the response of an HTTP error; any other class instance is logged as it is.
 */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
