import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseEnvFile, parseEnvLine } from '../../helpers/env-file.ts';

describe('parseEnvFile', () => {
  test('it should read the assignments and skip comments and blank lines', () => {
    // Arrange
    const content = '# comment\nA=1\n\nB=two words\nC=\n';

    // Act
    const values = parseEnvFile(content);

    // Assert
    assert.deepEqual(values, { A: '1', B: 'two words', C: '' });
  });
});

describe('parseEnvLine', () => {
  test('it should read the name and the value of an assignment', () => {
    // Act
    const assignment = parseEnvLine('  KEY=a=b ');

    // Assert
    assert.deepEqual(assignment, { name: 'KEY', value: 'a=b' });
  });

  test('it should ignore a comment', () => {
    // Act
    const assignment = parseEnvLine('# KEY=value');

    // Assert
    assert.equal(assignment, undefined);
  });
});
