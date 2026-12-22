import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readFeedEvents } from './grid-source.ts';

test('missing and damaged feed files reject without an unhandled stream error', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fearless-feed-test-'));
  try {
    await assert.rejects(readFeedEvents(directory, 'missing.jsonl.zst'), { code: 'ENOENT' });
    await writeFile(join(directory, 'damaged.jsonl.zst'), 'invalid compressed data');
    await assert.rejects(readFeedEvents(directory, 'damaged.jsonl.zst'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
