import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit, championKey, diffLockouts, EditError, replayGame, replaySeries } from './rules.ts';
import { draft, FOXES, gameSpec, OWLS } from './test-fixtures.ts';

const g1 = gameSpec(1); // Owls blue, Foxes red
const g1Champs = g1.champions; // slot 1 ban Aster (Owls), slot 2 ban Brine (Foxes), slot 7 pick Gale (Owls)

function g2With(replacements: Record<number, string>) {
  const spec = gameSpec(2);
  return { ...spec, champions: spec.champions.map((c, i) => replacements[i + 1] ?? c) };
}

describe('hard Fearless replay', () => {
  it('carries completed-game picks forward for both teams while bans reset each game', () => {
    // G2 slot 1 bans Aster again (banned in G1) and slot 7 picks Brine (only banned in G1): both legal.
    const games = [draft(g1), draft(g2With({ 1: g1Champs[0], 7: g1Champs[1] }))];
    const replay = replaySeries(games);
    assert.equal(replay.legal, true);
    assert.ok(replay.lockouts.has(championKey(g1Champs[6])), 'G1 pick Gale is locked');
    assert.ok(replay.lockouts.has(championKey(g1Champs[1])), 'Brine is locked only because G2 picked it');
    assert.ok(!replay.lockouts.has(championKey(g1Champs[0])), 'a champion only ever banned stays available');
    assert.equal(replay.lockouts.size, 20);
  });

  it('rejects a pick of a champion the other team picked in an earlier game', () => {
    // G1 slot 7: Owls pick Gale. In G2 the Foxes are blue, so slot 7 is a Foxes pick.
    const replay = replaySeries([draft(g1), draft(g2With({ 7: g1Champs[6] }))]);
    assert.equal(replay.legal, false);
    assert.equal(replay.conflict?.reason, 'fearless-locked');
    assert.equal(replay.conflict?.gameNumber, 2);
    assert.equal(replay.conflict?.action.slot, 7);
    assert.equal(replay.conflict?.action.teamId, FOXES.id);
    assert.equal(replay.conflict?.lockedBy?.teamId, OWLS.id);
    assert.equal(replay.conflict?.lockedBy?.gameNumber, 1);
    assert.equal(replay.conflict?.lockedBy?.slot, 7);
  });

  it('rejects a champion used twice in one game', () => {
    const spec = { ...g1, champions: g1Champs.map((c, i) => (i === 9 ? g1Champs[3] : c)) };
    const replay = replayGame(draft(spec), new Map());
    assert.equal(replay.valid, false);
    assert.equal(replay.conflict?.reason, 'used-earlier-in-game');
    assert.equal(replay.conflict?.earlierAction?.slot, 4);
    assert.equal(replay.validActions.length, 9);
    assert.equal(replay.referenceActions.length, 11);
  });

  it('sets aside a recorded ban of an already-locked champion as a freed ban and keeps replaying', () => {
    // G2 slot 1 (Foxes ban) bans Gale, which the edited G1 locks; the rest of G2 stays evaluable.
    const g2 = draft(g2With({ 1: g1Champs[6] }));
    const lockouts = replaySeries([draft(g1)]).lockouts;
    const replay = replayGame(g2, lockouts);
    assert.equal(replay.valid, true);
    assert.equal(replay.conflict, undefined);
    assert.deepEqual(replay.freedBans.map((b) => [b.slot, b.champion, b.lockedBy.gameNumber, b.lockedBy.slot]), [[1, g1Champs[6], 1, 7]]);
    assert.equal(replay.validActions.length, 19);
    assert.ok(!replay.validActions.some((a) => a.slot === 1));
  });

  it('still stops at a pick of an already-locked champion', () => {
    const replay = replayGame(draft(g2With({ 1: g1Champs[6], 7: g1Champs[7] })), replaySeries([draft(g1)]).lockouts);
    assert.equal(replay.valid, false);
    assert.equal(replay.conflict?.action.slot, 7);
    assert.equal(replay.freedBans.length, 1);
    assert.equal(replay.validActions.length, 5);
  });
});

describe('single-pick edits', () => {
  const games = [draft(g1), draft(gameSpec(2))];

  it('reports the first later action the edit makes illegal and leaves the source untouched', () => {
    const g2Slot9 = games[1].actions[8]; // Owls (red in G2) pick
    const { games: edited, original } = applyEdit(games, { gameNumber: 1, slot: 7, champion: g2Slot9.champion });
    assert.equal(original.champion, g1Champs[6]);
    assert.equal(games[0].actions[6].champion, g1Champs[6], 'input games are not modified');
    assert.equal(games[0].actions[6].edited, undefined);

    const replay = replaySeries(edited);
    assert.equal(replay.legal, false);
    assert.equal(replay.conflict?.gameNumber, 2);
    assert.equal(replay.conflict?.action.slot, 9);
    assert.equal(replay.conflict?.lockedBy?.edited, true);
  });

  it('reports a conflict later in the same game', () => {
    const { games: edited } = applyEdit(games, { gameNumber: 1, slot: 7, champion: g1Champs[13] }); // slot 14 ban
    const replay = replaySeries(edited);
    assert.equal(replay.conflict?.gameNumber, 1);
    assert.equal(replay.conflict?.action.slot, 14);
    assert.equal(replay.conflict?.reason, 'used-earlier-in-game');
  });

  it('reports a replacement that was already banned earlier in the same game', () => {
    const { games: edited } = applyEdit(games, { gameNumber: 1, slot: 7, champion: g1Champs[0] });
    const replay = replaySeries(edited);
    assert.equal(replay.conflict?.action.slot, 7);
    assert.equal(replay.conflict?.earlierAction?.slot, 1);
  });

  it('accepts a legal edit and reports what it locks and frees', () => {
    const { games: edited } = applyEdit(games, { gameNumber: 1, slot: 7, champion: 'Zinc' });
    const before = replaySeries(games);
    const after = replaySeries(edited);
    assert.equal(after.legal, true);
    const diff = diffLockouts(before.lockouts, after.lockouts);
    assert.deepEqual(diff.locked.map((l) => l.champion), ['Zinc']);
    assert.deepEqual(diff.freed.map((l) => l.champion), [g1Champs[6]]);
  });

  it('only replaces existing picks', () => {
    assert.throws(() => applyEdit(games, { gameNumber: 1, slot: 1, champion: 'Zinc' }), EditError);
    assert.throws(() => applyEdit(games, { gameNumber: 1, slot: 21, champion: 'Zinc' }), EditError);
    assert.throws(() => applyEdit(games, { gameNumber: 3, slot: 7, champion: 'Zinc' }), EditError);
    assert.throws(() => applyEdit(games, { gameNumber: 1, slot: 7, champion: g1Champs[6].toUpperCase() }), EditError);
  });
});

describe('championKey', () => {
  it('ignores case and punctuation', () => {
    assert.equal(championKey("Kai'Sa"), championKey('kaisa'));
    assert.equal(championKey('Xin Zhao'), championKey('xinzhao'));
  });
});
