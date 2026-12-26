import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareScenarios } from './analysis.ts';
import { SLOT_FIELDS } from './leaguepedia.ts';
import { reconcileSeries } from './parse.ts';
import { evaluateAgainstResponse } from './plans.ts';
import { compareWithReference, type ReferenceAction } from './reference.ts';
import { championKey, replaySeries } from './rules.ts';
import type { FeedGame, FeedDraftAction, GameMeta, ParsedFeed, RosterRow } from './types.ts';

const meta: GameMeta = {
  seriesId: 'S-1', session: 1, gameId: 'G-1', gameNumber: 1, patch: '25.1', startedAt: '2025-01-01T00:00:00Z',
  finished: true, sessionValid: true, winnerTeamId: 'T-1',
  teams: [{ id: 'T-1', name: 'Lanterns', side: 'red' }, { id: 'T-2', name: 'Pebbles', side: 'blue' }],
};

const complete: FeedDraftAction[] = SLOT_FIELDS.map(([, order, kind], i) => {
  const team = meta.teams[order === 'blue' ? 0 : 1];
  return {
    eventId: `event-${i + 1}`, envelopeSequence: i + 1, draftSequence: i + 1, occurredAt: meta.startedAt,
    kind, teamId: team.id, teamName: team.name, feedSide: team.side, championId: `C-${i + 1}`, champion: `Example ${i + 1}`,
  };
});
const rosters: RosterRow[] = complete.filter(({ kind }) => kind === 'pick').map(({ champion, teamId, teamName }, i) => ({
  seriesId: meta.seriesId, session: meta.session, gameId: meta.gameId, gameNumber: meta.gameNumber, champion, teamId, teamName,
  playerId: `P-${i + 1}`, playerName: `Player ${i + 1}`,
}));
const reference: ReferenceAction[] = complete.map((a, i) => ({
  gameNumber: 1, slot: i + 1, side: a.feedSide === 'red' ? 'red' : 'blue', kind: a.kind, team: a.teamName, champion: a.champion,
}));

function parsed(draft: FeedDraftAction[], snapshot: FeedDraftAction[]): ParsedFeed {
  const game: FeedGame = {
    gameId: meta.gameId, session: 1, startOrder: 1, startedSequence: 21,
    draft, startedDraft: snapshot.map((action) => ({ ...action, source: 'grid-start-snapshot' })), ended: true, issues: [],
  };
  return { games: [game], rolledBackGameIds: [], reversalsApplied: 0, issues: [] };
}

const shorter = complete.filter((_, i) => i !== 14).map((action, i) => ({ ...action, draftSequence: i + 1 }));
const source = (feed: ParsedFeed, independent?: ReferenceAction[], roster = rosters) =>
  reconcileSeries(feed, [meta], {
    seriesId: meta.seriesId, session: meta.session, rosters: roster,
    reference: independent && { actions: independent, champions: new Map(complete.map(({ champion }) => [championKey(champion), champion])) },
  });

test('recovers a missing opening ban from the matching game-start snapshot and preserves event provenance', () => {
  const { games: [game] } = source(parsed(complete.slice(1), complete));
  assert.equal(game.status, 'flagged');
  assert.equal(game.actions.length, 20);
  assert.equal(game.actions[0].source, 'grid-start-snapshot');
  assert.equal(game.actions[1].source, undefined);
  assert.equal(game.actions.find(({ kind }) => kind === 'pick')?.metaSide, 'red');
  assert.equal(replaySeries([game]).lockouts.size, 10);
});

test('leaves a canonical ban gap and only recovers or confirms it when the full independent record agrees', () => {
  const feed = parsed(shorter, shorter);
  const { games: [partial] } = source(feed);
  assert.equal(partial.status, 'flagged');
  assert.deepEqual(partial.missingBans, [{ slot: 15, teamId: 'T-2', confirmedEmpty: false }]);
  assert.equal(partial.actions[14].slot, 16);
  const repaired = source(feed, reference);
  assert.equal(repaired.games[0].actions[14].source, 'independent-reference');
  const overlap = compareWithReference(repaired, reference, [1]);
  assert.equal(overlap.matched, 19);
  assert.equal(overlap.compared, 19, 'the reference cannot check its own recovered action');

  const absent = reference.map((row) => row.slot === 15 ? { ...row, champion: 'None' } : row);
  const { games: [empty] } = source(feed, absent);
  assert.equal(empty.missingBans?.[0].confirmedEmpty, true);
  const different = absent.map((row) => row.slot === 14 ? { ...row, champion: 'Unexpected' } : row);
  const { games: [differs] } = source(feed, different);
  assert.equal(differs.missingBans?.[0].confirmedEmpty, false);
  const unknownChampion = absent.map((row) => row.slot === 15 ? { ...row, champion: 'Unexpected' } : row);
  assert.equal(source(feed, unknownChampion).games[0].missingBans?.[0].confirmedEmpty, false);

  const wrongPhase = absent.map((row) => {
    if (row.slot === 15) return { ...row, champion: reference[5].champion };
    return row.slot === 6 ? { ...row, champion: 'None' } : row;
  });
  const { games: [disputed] } = source(feed, wrongPhase);
  assert.equal(disputed.banOrderDisputed, true);
  assert.equal(disputed.missingBans?.[0].confirmedEmpty, false);
});

test('keeps missing picks, conflicting snapshots and incomplete roster evidence unresolved', () => {
  const missingPick = complete.filter(({ draftSequence }) => draftSequence !== 7);
  const wrongSnapshot = complete.map((action, i) => i === 1 ? { ...action, champion: 'Unexpected' } : action);
  for (const series of [source(parsed(missingPick, complete)), source(parsed(complete.slice(1), wrongSnapshot)), source(parsed(shorter, shorter), undefined, rosters.slice(1))]) {
    assert.equal(series.games[0].status, 'unresolved');
  }
});

test('keeps confirmed lockouts while withholding unverified edits and recorded outcomes', () => {
  const series = source(parsed(shorter, shorter));
  const plan = { id: 'A', label: 'Unseen', slots: [{ player: 'Player 1', champion: 'Unseen', role: 'Top' }] };
  const inputs = { series, planTeamId: 'T-1', targetGame: 2, plans: [plan], history: () => undefined, opponentHistories: [], blind: true };
  const result = compareScenarios(inputs);
  assert.equal(result.historical?.replay.lockouts.size, 10);
  assert.equal(result.historical?.before[0].available, true);
  const edited = compareScenarios({ ...inputs, edit: { gameNumber: 1, slot: 7, champion: 'Unseen' } });
  assert.match(edited.editError ?? '', /legality cannot be verified/);
  const response = evaluateAgainstResponse(plan, 'T-1', new Map(), series.games[0]);
  assert.equal(response.verdict, 'undetermined');
  assert.equal(response.findings[0].unrecordedBan, true);
});
