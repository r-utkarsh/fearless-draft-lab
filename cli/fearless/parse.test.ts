import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareScenarios } from './analysis.ts';
import { checkPrerequisites, parseFeed, reconcileSeries } from './parse.ts';
import {
  appendGame,
  appendStartAndEnd,
  boundaryEvent,
  draftEvent,
  FOXES,
  gameSpec,
  metaFor,
  newFeed,
  OWLS,
  reversalOf,
} from './test-fixtures.ts';
import type { GameMeta } from './types.ts';

const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

function reconcile(events: ReturnType<typeof newFeed>['events'], meta: GameMeta[]) {
  return reconcileSeries(parseFeed(events), meta, { seriesId: 'S-1', session: 1 });
}

describe('parseFeed: draft arriving before the game start', () => {
  it('attaches the buffered draft to the game that starts next and keeps source order', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    const g2 = gameSpec(2);
    appendGame(b, g1);
    appendGame(b, g2);
    const parsed = parseFeed(b.events);

    assert.equal(parsed.games.length, 2);
    const [p1, p2] = parsed.games;
    assert.equal(p1.gameId, 'G-1');
    assert.equal(p1.draft.length, 20);
    assert.ok(p1.draft.every((a) => a.envelopeSequence < p1.startedSequence), 'draft precedes series-started-game');
    assert.deepEqual(p1.draft.map((a) => a.champion), g1.champions);
    assert.deepEqual(p2.draft.map((a) => a.champion), g2.champions);

    const series = reconcile(b.events, [metaFor(g1), metaFor(g2)]);
    assert.deepEqual(series.games.map((g) => g.status), ['ok', 'ok']);
    assert.deepEqual(series.games[0].actions.map((a) => a.slot), Array.from({ length: 20 }, (_, i) => i + 1));
    assert.equal(series.games[0].actions[16].teamId, FOXES.id);
    assert.equal(series.games[0].actions[16].metaSide, 'red');
  });

  it('flags a short draft instead of borrowing actions from the next game', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    const g2 = gameSpec(2);
    appendGame(b, g1, { skipSlots: [20] });
    appendGame(b, g2);
    const series = reconcile(b.events, [metaFor(g1), metaFor(g2)]);

    assert.equal(series.games[0].actions.length, 19);
    assert.equal(series.games[0].status, 'unresolved');
    assert.ok(codes(series.games[0].issues).includes('draft-length'));
    assert.equal(series.games[1].status, 'ok');
    assert.deepEqual(series.games[1].actions.map((a) => a.champion), g2.champions);
  });

  it('flags buffered actions whose game id differs from the game that starts', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    for (let s = 1; s <= 20; s++) b.events.push(draftEvent(b, g1, s, s === 4 ? { deltaGameId: 'G-OTHER' } : {}));
    appendStartAndEnd(b, g1);
    const series = reconcile(b.events, [metaFor(g1)]);
    assert.equal(series.games[0].status, 'unresolved');
    assert.ok(codes(series.games[0].issues).includes('draft-game-mismatch'));
  });

  it('flags a game whose feed id has no metadata match and a metadata game missing from the feed', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    appendGame(b, g1);
    const series = reconcile(b.events, [metaFor(g1, { gameId: 'G-META-ONLY' })]);
    assert.ok(codes(series.games[0].issues).includes('missing-feed-game'));
    assert.ok(codes(series.issues).includes('feed-game-not-in-metadata'));
  });

  it('drops a rolled-back game start', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    appendGame(b, g1);
    b.events.push(boundaryEvent(b, 'series-!started-game', g1));
    const parsed = parseFeed(b.events);
    assert.equal(parsed.games.length, 0);
    assert.deepEqual(parsed.rolledBackGameIds, ['G-1']);
  });
});

describe('parseFeed: reversals', () => {
  it('undoes a reversal only through the action it names', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    for (let s = 1; s <= 6; s++) b.events.push(draftEvent(b, g1, s));
    const wrong = b.events[5];
    b.events.push(reversalOf(b, wrong));
    b.events.push(draftEvent(b, { ...g1, champions: g1.champions.map((c, i) => (i === 5 ? 'Zinc' : c)) }, 6, { eventId: 'G-1-a6-redo' }));
    for (let s = 7; s <= 20; s++) b.events.push(draftEvent(b, g1, s));
    appendStartAndEnd(b, g1);

    const series = reconcile(b.events, [metaFor(g1)]);
    assert.equal(series.reversalsApplied, 1);
    assert.equal(series.games[0].status, 'ok');
    assert.equal(series.games[0].actions.length, 20);
    assert.equal(series.games[0].actions[5].champion, 'Zinc');
  });

  it('does not pop the latest action when the reversal does not name its target', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    for (let s = 1; s <= 20; s++) b.events.push(draftEvent(b, g1, s));
    b.events.push(reversalOf(b, b.events[2], { revertedEventId: undefined }));
    appendStartAndEnd(b, g1);

    const series = reconcile(b.events, [metaFor(g1)]);
    assert.equal(series.reversalsApplied, 0);
    assert.equal(series.games[0].actions.length, 20, 'no action was removed');
    assert.equal(series.games[0].actions[19].champion, g1.champions[19], 'last action kept');
    assert.equal(series.games[0].status, 'unresolved');
    assert.ok(codes(series.games[0].issues).includes('reversal-unlinked'));
  });

  it('reports reversals that point at an unknown event or at a different action', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    for (let s = 1; s <= 20; s++) b.events.push(draftEvent(b, g1, s));
    b.events.push(reversalOf(b, b.events[4], { revertedEventId: 'no-such-event', eventId: 'rev-unknown' }));
    b.events.push(reversalOf(b, b.events[3], { revertedEventId: b.events[4].eventId, eventId: 'rev-mismatch' }));
    appendStartAndEnd(b, g1);

    const series = reconcile(b.events, [metaFor(g1)]);
    const c = codes(series.games[0].issues);
    assert.ok(c.includes('reversal-target-unknown'));
    assert.ok(c.includes('reversal-mismatch'));
    assert.equal(series.games[0].actions.length, 20);
    assert.equal(series.games[0].status, 'unresolved');
  });
});

describe('reconcileSeries: team identity and sides', () => {
  it('keeps feed and metadata sides separate and flags a mismatch without flipping labels', () => {
    const b = newFeed();
    const g1 = gameSpec(1, { feedSides: { [OWLS.id]: 'red', [FOXES.id]: 'blue' } });
    appendGame(b, g1);
    const series = reconcile(b.events, [metaFor(g1)]);
    const game = series.games[0];

    assert.equal(game.status, 'flagged');
    assert.ok(codes(game.issues).includes('side-mismatch'));
    const first = game.actions[0];
    assert.equal(first.teamId, OWLS.id);
    assert.equal(first.feedSide, 'red');
    assert.equal(first.metaSide, 'blue');
  });

  it('marks a draft unresolved when an acting team is not in the metadata', () => {
    const b = newFeed();
    const g1 = gameSpec(1);
    for (let s = 1; s <= 20; s++) b.events.push(draftEvent(b, g1, s, s === 2 ? { actorId: 'T-GHOST' } : {}));
    appendStartAndEnd(b, g1);
    const series = reconcile(b.events, [metaFor(g1)]);
    assert.equal(series.games[0].status, 'unresolved');
    assert.ok(codes(series.games[0].issues).includes('unknown-team'));
  });
});

describe('prerequisites for a Game 3 pool', () => {
  const build = (g2Meta: Partial<GameMeta>, includeG2 = true) => {
    const b = newFeed();
    const specs = [gameSpec(1), gameSpec(2), gameSpec(3)];
    appendGame(b, specs[0]);
    if (includeG2) appendGame(b, specs[1]);
    appendGame(b, specs[2]);
    return reconcile(b.events, specs.map((s) => metaFor(s, s.gameNumber === 2 ? g2Meta : {})));
  };

  it('refuses a Game 3 evaluation when Game 2 is invalid', () => {
    const series = build({ sessionValid: false });
    assert.deepEqual(codes(checkPrerequisites(series, 3)), ['prerequisite-unresolved']);
    const result = compareScenarios({ series, planTeamId: OWLS.id, targetGame: 3, plans: [], history: () => undefined, opponentHistories: [], blind: false });
    assert.equal(result.historical, undefined, 'no Game 3 champion pool is produced');
  });

  it('refuses a Game 3 evaluation when Game 2 is missing from the feed', () => {
    const series = build({}, false);
    assert.ok(codes(checkPrerequisites(series, 3)).includes('prerequisite-unresolved'));
    assert.ok(codes(series.games[1].issues).includes('missing-feed-game'));
    assert.ok(codes(series.games[2].issues).includes('game-order-mismatch'));
  });

  it('accepts complete, valid Games 1-2', () => {
    assert.deepEqual(checkPrerequisites(build({}), 3), []);
  });
});
