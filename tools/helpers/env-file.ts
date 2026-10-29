import { existsSync, readFileSync } from 'node:fs';

/**
 * One `NAME=value` line of a `.env` file.
 */
export type EnvAssignment = { name: string; value: string };

const ASSIGNMENT_PATTERN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;

/**
 * Reads the assignment on one line of a `.env` file. Values are taken as written, without handling quotes.
 *
 * @param line one line of the file.
 * @returns the assignment, or undefined for a comment, a blank line or anything else.
 */
export const parseEnvLine = (line: string): EnvAssignment | undefined => {
  const match = ASSIGNMENT_PATTERN.exec(line.trim());

  if (!match?.[1]) {
    return undefined;
  }

  return { name: match[1], value: match[2] ?? '' };
};

/**
 * Reads every assignment in the text of a `.env` file.
 *
 * @param content the file's text.
 * @returns the values by variable name.
 */
export const parseEnvFile = (content: string): Record<string, string> => {
  const values: Record<string, string> = {};

  for (const line of content.split('\n')) {
    const assignment = parseEnvLine(line);

    if (assignment) {
      values[assignment.name] = assignment.value;
    }
  }

  return values;
};

/**
 * Reads a `.env` file from disk.
 *
 * @param path the file's path.
 * @returns the values by variable name, or no values when the file does not exist.
 */
export const readEnvFile = (path: string): Record<string, string> => {
  if (!existsSync(path)) {
    return {};
  }

  return parseEnvFile(readFileSync(path, 'utf8'));
};
