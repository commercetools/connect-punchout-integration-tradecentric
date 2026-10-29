import { ErrorConfiguration } from '@core/libs/errors/app.error.js';
import type { Static, TObject } from 'typebox';
import { Value } from 'typebox/value';

export type Environment = Record<string, string | undefined>;

/**
 * Reads the variables a schema declares from an environment, converts them to their types and applies the defaults.
 * Variables the schema does not declare are ignored.
 *
 * @param schema TypeBox object whose keys are variable names.
 * @param env the environment to read, usually `process.env`.
 * @throws ErrorConfiguration naming every missing or invalid variable, never their values.
 */
export const loadConfig = <TSchema extends TObject>(schema: TSchema, env: Environment): Static<TSchema> => {
  const variables = readDeclaredVariables(schema, env);
  const config = Value.Default(schema, Value.Convert(schema, variables));

  const invalid = Object.keys(schema.properties).filter((name) => !isValid(schema, name, config));

  if (invalid.length > 0) {
    throw new ErrorConfiguration(invalid.sort());
  }

  return config as Static<TSchema>;
};

/**
 * The variables of the schema that are set and not empty. The rest are left out, so their defaults apply.
 */
const readDeclaredVariables = (schema: TObject, env: Environment): Record<string, string> => {
  const variables: Record<string, string> = {};

  for (const name of Object.keys(schema.properties)) {
    const value = env[name];

    if (value !== undefined && value !== '') {
      variables[name] = value;
    }
  }

  return variables;
};

/**
 * Whether a variable is valid: it matches its schema, or it is missing and optional.
 */
const isValid = (schema: TObject, name: string, config: unknown): boolean => {
  const property = schema.properties[name];
  const value = (config as Record<string, unknown>)[name];

  if (value === undefined) {
    return !schema.required?.includes(name);
  }

  return property !== undefined && Value.Check(property, value);
};
