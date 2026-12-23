import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { bestOfFromFormat, loadRosters, readFeedEvents } from './grid-source.ts';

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

test('the series format is read from the series state before any game is prepared', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fearless-format-test-'));
  try {
    const envelope = (sequenceNumber: number, event: object) => JSON.stringify({ occurredAt: '2026-01-01T00:00:00Z', sequenceNumber, events: [event] });
    const lines = [
      envelope(1, { id: 'e1', type: 'grid-started-feed' }),
      envelope(2, { id: 'e2', type: 'tournament-started-series', seriesState: { format: 'best-of-3' } }),
      envelope(3, { id: 'e3', type: 'series-started-game', target: { id: 'G1' }, seriesState: { format: 'best-of-3' } }),
      envelope(4, { id: 'e4', type: 'series-ended-game', target: { id: 'G1' } }),
    ];
    await writeFile(join(directory, 'feed.jsonl.zst'), zstdCompressSync(Buffer.from(lines.join('\n') + '\n')));
    const all = await readFeedEvents(directory, 'feed.jsonl.zst');
    assert.equal(all.bestOf, 3);
    assert.deepEqual(all.events.map(({ type }) => type), ['series-started-game', 'series-ended-game'], 'the format event itself is not a draft event');
    const blind = await readFeedEvents(directory, 'feed.jsonl.zst', { stopAfterGameEnd: { session: 1, gameId: 'G1' } });
    assert.equal(blind.bestOf, 3);

    await writeFile(join(directory, 'none.jsonl.zst'), zstdCompressSync(Buffer.from(lines.filter((_, i) => i !== 1).join('\n').replace(/,"seriesState":\{[^}]*\}/g, ''))));
    assert.equal((await readFeedEvents(directory, 'none.jsonl.zst')).bestOf, undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  assert.equal(bestOfFromFormat('best-of-5'), 5);
  assert.equal(bestOfFromFormat('best-of-1'), 1);
  for (const value of [undefined, '', 'bo5', 'best-of-', 'best-of-10', 5]) assert.equal(bestOfFromFormat(value), undefined);
});

test('roster rows for substitutes who did not play are dropped', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fearless-roster-test-'));
  try {
    await mkdir(join(directory, 'meta'));
    await writeFile(join(directory, 'meta', 'rosters.csv'), [
      'title,series_id,game_id,game_number,team_id,team_name,side,player_id,player_name,character_id,character_name,participation_status,session',
      'lol,S1,G1,1,T1,Owls,blue,P1,Wren,C1,Gale,active,1',
      'lol,S1,G1,1,T1,Owls,blue,P6,Bench,,,inactive,1',
      'lol,S1,G1,1,T1,Owls,blue,P2,Tor,,,active,1',
      'val,S9,G9,1,T9,Other,,P9,Agent,C9,Jett,active,1',
    ].join('\n') + '\n');
    assert.deepEqual(loadRosters(directory).map(({ playerName, champion }) => [playerName, champion]), [['Wren', 'Gale'], ['Tor', '']],
      'an active player without a recorded champion still played the game');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
