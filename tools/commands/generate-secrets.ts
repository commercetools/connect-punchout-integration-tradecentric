import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseEnvLine } from '../helpers/env-file.ts';

/**
 * Generates the keys the connector shares with the merchant and with TradeCentric, writes them into `punchout/.env`
 * and prints them once so they can be configured on the other side. Keys that already have a value are kept unless
 * `--force` is passed.
 *
 * Usage: npm run generate-secrets -- [--force]
 */

const SERVICE_ENV_PATH = join(import.meta.dirname, '..', '..', 'punchout', '.env');
const SERVICE_ENV_TEMPLATE_PATH = join(import.meta.dirname, '..', '..', 'punchout', '.env.template');

/**
 * Each generated key, with where it has to be configured besides the connector.
 */
const SECRET_DESTINATIONS = {
  MERCHANT_INBOUND_API_KEY: "the merchant's systems, which send it to call the connector",
  MERCHANT_OUTBOUND_HMAC_KEY: "the merchant's systems, which check the connector's signature with it",
  TRADECENTRIC_INBOUND_API_KEY: 'the TradeCentric connection, which sends it to call the connector',
};

type SecretName = keyof typeof SECRET_DESTINATIONS;

/**
 * Runs the command.
 */
const main = (): void => {
  const { force } = readArguments();
  const currentContent = readServiceEnv();
  const newSecrets = generateSecrets();

  const { content, writtenNames } = upsertEnvValues(currentContent, newSecrets, { force });
  writeFileSync(SERVICE_ENV_PATH, content);

  if (writtenNames.length === 0) {
    console.log('punchout/.env already has every key. Run with --force to replace them.');

    return;
  }

  console.log('Written to punchout/.env. Copy each one to the Connect deployment and to:\n');

  for (const name of writtenNames) {
    console.log(`${name}=${newSecrets[name]}\n  -> ${SECRET_DESTINATIONS[name]}\n`);
  }
};

/**
 * Reads the command-line arguments.
 *
 * @returns whether to replace keys that already have a value.
 */
const readArguments = (): { force: boolean } => {
  const { values } = parseArgs({ options: { force: { type: 'boolean', default: false } } });

  return { force: values.force };
};

/**
 * Reads `punchout/.env`, or its template when the file does not exist yet.
 *
 * @returns the file's text.
 */
const readServiceEnv = (): string => {
  const path = existsSync(SERVICE_ENV_PATH) ? SERVICE_ENV_PATH : SERVICE_ENV_TEMPLATE_PATH;

  return readFileSync(path, 'utf8');
};

/**
 * Generates a new random value, 32 bytes in base64url, for every secret.
 *
 * @returns the values by secret name.
 */
const generateSecrets = (): Record<SecretName, string> => {
  const names = Object.keys(SECRET_DESTINATIONS) as SecretName[];

  const secrets = names.map((name) => [name, randomBytes(32).toString('base64url')]);

  return Object.fromEntries(secrets) as Record<SecretName, string>;
};

/**
 * Writes values into the text of a `.env` file: an empty variable is filled, a missing one is appended, and one that
 * already has a value is kept unless `force` is set. Comments and the order of the file are kept.
 *
 * @param content the file's text.
 * @param newValues the variables to write.
 * @param options whether to replace variables that already have a value.
 * @returns the new text and the names of the variables written.
 */
export const upsertEnvValues = <TName extends string>(
  content: string,
  newValues: Record<TName, string>,
  options: { force: boolean },
): { content: string; writtenNames: TName[] } => {
  const isTarget = (name: string): name is TName => Object.hasOwn(newValues, name);
  const writtenNames: TName[] = [];
  const foundNames = new Set<string>();
  const existingLines = content === '' ? [] : content.replace(/\n$/, '').split('\n');

  const lines = existingLines.map((line) => {
    const assignment = parseEnvLine(line);

    if (!assignment || !isTarget(assignment.name)) {
      return line;
    }

    foundNames.add(assignment.name);

    if (assignment.value !== '' && !options.force) {
      return line;
    }

    writtenNames.push(assignment.name);

    return `${assignment.name}=${newValues[assignment.name]}`;
  });

  for (const name of Object.keys(newValues).filter(isTarget)) {
    if (!foundNames.has(name)) {
      writtenNames.push(name);
      lines.push(`${name}=${newValues[name]}`);
    }
  }

  return { content: `${lines.join('\n')}\n`, writtenNames };
};

if (import.meta.main) {
  main();
}
