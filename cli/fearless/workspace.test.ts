import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { UsageError } from './args.ts';
import { writeDataset } from './sample-dataset.ts';
import { OWLS } from './test-fixtures.ts';
import { loadWorkspace } from './workspace.ts';

test('an unresolved earlier draft blocks later preparation with a readable reason', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fearless-workspace-test-'));
  try {
    writeDataset(directory, { leakProbe: true });
    const ready = await loadWorkspace({ seriesId: 'S-1', session: 1, teamId: OWLS.id, targetGame: 3 }, true, directory);
    assert.deepEqual(ready.series.games.map(({ gameNumber }) => gameNumber), [1, 2]);
    assert.equal(ready.ledgerOptions?.bestOf, undefined, 'a feed without a series format leaves the length unknown');
    await assert.rejects(loadWorkspace({ seriesId: 'S-1', session: 1, teamId: OWLS.id, targetGame: 4 }, true, directory), (error: Error) => {
      assert.ok(error instanceof UsageError);
      assert.match(error.message, /^Game 3 could not be reconstructed \(.+\)\. Game 4 preparation needs every earlier draft/);
      assert.ok(!/prerequisite|unresolved:/.test(error.message), 'no internal issue codes');
      return true;
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
