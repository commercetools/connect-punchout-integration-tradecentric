import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { upsertEnvValues } from '../../commands/generate-secrets.ts';

describe('upsertEnvValues', () => {
  test('it should fill empty variables and append missing ones, keeping everything else', () => {
    // Arrange
    const content = '# keys\nA=\nB=kept\n';

    // Act
    const upserted = upsertEnvValues(content, { A: 'new-a', C: 'new-c' }, { force: false });

    // Assert
    assert.equal(upserted.content, '# keys\nA=new-a\nB=kept\nC=new-c\n');
    assert.deepEqual(upserted.writtenNames, ['A', 'C']);
  });

  test('it should keep a variable that already has a value unless forced', () => {
    // Arrange
    const content = 'A=existing\n';

    // Act
    const kept = upsertEnvValues(content, { A: 'new' }, { force: false });
    const forced = upsertEnvValues(content, { A: 'new' }, { force: true });

    // Assert
    assert.equal(kept.content, 'A=existing\n');
    assert.deepEqual(kept.writtenNames, []);
    assert.equal(forced.content, 'A=new\n');
    assert.deepEqual(forced.writtenNames, ['A']);
  });

  test('it should write every value into an empty file', () => {
    // Act
    const upserted = upsertEnvValues('', { A: 'a' }, { force: false });

    // Assert
    assert.equal(upserted.content, 'A=a\n');
  });
});
