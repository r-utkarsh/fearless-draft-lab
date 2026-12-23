import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPlayerHistories } from './history.ts';
import { buildLedger, HIGH_SHARE, pickKind } from './ledger.ts';
import { draft, FOXES, gameSpec, history, OWLS } from './test-fixtures.ts';
import type { GameMeta, RosterRow } from './types.ts';

// Invented two-game series before Game 3. Owls are blue in G1, red in G2.
// G1 picks: Owls Gale (7, Wren), Juniper, Kestrel, Rune, Sable; Foxes Hollow, Iris, Lumen, Quill, Thistle.
// G2 picks: Foxes Bramble, Elm, Flint, Moss (18, Kade), Nimbus; Owls Cobalt, Drift, Garnet, Larch, Opal.
// Owls ban Aster in phase 1 of both games (G1 slot 1, G2 slot 2).
const g2 = gameSpec(2);
const games = [
  draft(gameSpec(1), { Gale: 'Wren' }),
  draft({ ...g2, champions: g2.champions.map((c, i) => (i === 1 ? 'Aster' : c)) }, { Moss: 'Kade' }),
];
const owls = [
  history('Wren', OWLS.id, 30, { Vale: 9, Gale: 6, Hazel: 3, Moss: 2, Ruby: 1 }),
  history('Tor', OWLS.id, 20, { Zinc: 5, Quartz: 4 }),
];
const foxes = [
  history('Kade', FOXES.id, 25, { Hazel: 5, Brine: 4, Gale: 3, Vale: 2, Aster: 2 }),
  history('Lux', FOXES.id, 8, { Quartz: 2 }),
];
const input = { games, targetGame: 3, planTeam: OWLS, opponent: FOXES, planHistories: owls, opponentHistories: foxes, patch: '99.1' };

describe('series ledger', () => {
  const ledger = buildLedger(input);

  it('shows every earlier game on the board with ban phases and pick owners', () => {
    assert.deepEqual(ledger.board.map((g) => g.gameNumber), [1, 2]);
    const g1Owls = ledger.board[0].teams.find((t) => t.teamId === OWLS.id)!;
    assert.equal(g1Owls.side, 'blue');
    assert.deepEqual(g1Owls.bans.map((b) => b.phase), [1, 1, 1, 2, 2]);
    assert.deepEqual(g1Owls.picks[0], { slot: 7, champion: 'Gale', player: 'Wren', role: undefined });
    assert.equal(ledger.locked.length, 20);
    assert.equal(ledger.gamesAfterTarget, 2);
  });

  it('strikes locked comfort picks and counts what is left per player', () => {
    const wren = ledger.pools[0].players.find((p) => p.player === 'Wren')!;
    assert.deepEqual(wren.comfort.map((c) => c.champion), ['Vale', 'Gale', 'Hazel', 'Moss'], 'one-game champions are not comfort picks');
    assert.equal(wren.comfort[1].lockedBy?.gameNumber, 1);
    assert.equal(wren.comfort[3].lockedBy?.teamId, FOXES.id, 'a pick by either team locks it');
    assert.equal(wren.remaining, 2);
    assert.ok(Math.abs(wren.remainingShare - 12 / 30) < 1e-9);
    assert.ok(Math.abs(wren.lockedShare - 8 / 30) < 1e-9);
    assert.deepEqual(wren.seriesPicks, [{ gameNumber: 1, champion: 'Gale' }]);
    const lux = ledger.pools[1].players.find((p) => p.player === 'Lux')!;
    assert.equal(lux.thin, true);
    assert.equal(ledger.pools[0].remaining, 4);
  });

  it('flags repeated first-phase bans and the most familiar opponent player', () => {
    const aster = ledger.banPressure[0];
    assert.equal(aster.champion, 'Aster');
    assert.equal(aster.teamId, OWLS.id);
    assert.deepEqual(aster.games, [1, 2]);
    assert.deepEqual(aster.firstPhaseGames, [1, 2]);
    assert.equal(aster.repeated, true);
    assert.deepEqual(aster.target, { player: 'Kade', count: 2, games: 25 });
    assert.ok(ledger.banPressure.slice(1).every((b) => !b.repeated));
  });

  it('uses original slots to classify bans in a partial draft', () => {
    const secondPhaseBan = games[0].actions.find((action) => action.kind === 'ban' && action.slot === 13)!;
    const partial = buildLedger({ ...input, games: [{ ...games[0], actions: [secondPhaseBan] }] });
    assert.deepEqual(partial.banPressure.map((ban) => ban.firstPhaseGames), [[]]);
    assert.deepEqual(partial.board[0].teams.flatMap(({ bans }) => bans).map(({ slot, phase }) => [slot, phase]), [[13, 2]]);
  });

  it('uses patch-specific pre-series history while keeping the same lockouts', () => {
    const player = { playerId: 'wren', player: 'Wren', teamId: OWLS.id };
    const metadata: GameMeta[] = ['99.1', '99.1', '99.2', '99.2', '99.1', '99.2'].map((patch, index) => ({
      gameId: String(index), gameNumber: 1, seriesId: String(index), session: 1, patch,
      startedAt: `2026-01-0${index + 1}T00:00:00Z`, finished: true, sessionValid: index !== 4, winnerTeamId: OWLS.id, teams: [OWLS, FOXES],
    }));
    const rows: RosterRow[] = metadata.map(({ gameId, seriesId, gameNumber, session }, index) => ({
      gameId, seriesId, gameNumber, session, teamId: OWLS.id, teamName: OWLS.name,
      playerId: player.playerId, playerName: player.player, champion: index < 2 ? 'Gale' : 'Vale',
    }));
    const histories = buildPlayerHistories([...rows, rows[0]], metadata, { before: '2026-01-06T00:00:00Z', players: [player] });
    const candidate = { ...input, planHistories: [...histories.values()] };
    const all = buildLedger(candidate);
    const scoped = buildLedger(candidate, { historyPatch: '99.1' });
    const pool = scoped.pools[0].players[0];
    assert.equal(all.pools[0].players[0].games, 4);
    assert.equal(pool.games, 2);
    assert.deepEqual(pool.comfort.map(({ champion, count, lastPlayedAt, lockedBy }) => [champion, count, lastPlayedAt, lockedBy?.slot]), [
      ['Gale', 2, '2026-01-02T00:00:00Z', 7],
    ]);
    assert.deepEqual(scoped.locked, all.locked);
    assert.equal(scoped.pools[1].players[0].games, 0);
  });

  it('ranks bans by the share of the opponent\'s remaining comfort they remove', () => {
    assert.deepEqual(ledger.banTargets.slice(0, 3).map((b) => b.champion), ['Quartz', 'Hazel', 'Brine']);
    const hazel = ledger.banTargets[1];
    assert.deepEqual(hazel.affected, [{ player: 'Kade', role: undefined, count: 5, games: 25, remainingBefore: 4 }]);
    assert.ok(Math.abs(hazel.ownShare - 3 / 30) < 1e-9);
    assert.ok(!ledger.banTargets.some((b) => b.champion === 'Gale'), 'locked champions need no ban');
    const aster = ledger.banTargets.find((b) => b.champion === 'Aster')!;
    assert.deepEqual(aster.bannedEarlier, [{ gameNumber: 1, teamName: OWLS.name }, { gameNumber: 2, teamName: OWLS.name }]);
    assert.deepEqual(ledger.exposure.slice(0, 3).map((b) => b.champion), ['Vale', 'Zinc', 'Quartz']);
  });

  it('ties equal combined shares exactly and applies the stated tie-breaks', () => {
    // 4/85 + 7/85 equals 11/85, but the floating-point sum is 3e-17 smaller.
    const wren = [history('Wren', OWLS.id, 30, {})];
    const rivals = [
      history('Solo', FOXES.id, 85, { Xaxis: 11 }),
      history('Pair', FOXES.id, 85, { Yarrow: 4 }),
      history('Duo', FOXES.id, 85, { Yarrow: 7 }),
    ];
    const tied = buildLedger({ games: [], targetGame: 1, planTeam: OWLS, opponent: FOXES, planHistories: wren, opponentHistories: rivals });
    assert.deepEqual(tied.banTargets.map((b) => b.champion), ['Yarrow', 'Xaxis'], 'equal impact: more affected players first');
    assert.equal(tied.banTargets[0].impact, tied.banTargets[1].impact, 'equal fractions report the same number');
    const mirrored = buildLedger({ games: [], targetGame: 1, planTeam: FOXES, opponent: OWLS, planHistories: rivals, opponentHistories: wren });
    assert.deepEqual(mirrored.exposure.map((b) => b.champion), ['Yarrow', 'Xaxis'], 'exposure uses the same rule');

    const names = buildLedger({ games: [], targetGame: 1, planTeam: OWLS, opponent: FOXES, planHistories: wren, opponentHistories: [
      history('A', FOXES.id, 85, { Bravo: 11 }), history('B', FOXES.id, 85, { Alpha: 4 }),
      history('C', FOXES.id, 85, { Alpha: 7 }), history('D', FOXES.id, 85, { Charlie: 11 }),
    ] });
    assert.deepEqual(names.banTargets.map((b) => b.champion), ['Alpha', 'Bravo', 'Charlie'], 'more affected players, then name');
    assert.deepEqual(names.pickValues.map((p) => p.champion), ['Alpha', 'Bravo', 'Charlie'], 'equal pick values fall back to name order');
    assert.equal(new Set(names.pickValues.map((p) => p.denial)).size, 1);
  });

  it('labels an exact 15% combined share as high use', () => {
    const wren = [history('Wren', OWLS.id, 30, {})];
    const edge = buildLedger({ games: [], targetGame: 1, planTeam: OWLS, opponent: FOXES, planHistories: wren, opponentHistories: [
      history('One', FOXES.id, 40, { Edge: 3 }), history('Two', FOXES.id, 40, { Edge: 3 }),
      history('Three', FOXES.id, 20, { Under: 2, Below: 2 }), history('Four', FOXES.id, 40, { Under: 2, Below: 1 }),
    ] });
    const kind = Object.fromEntries(edge.pickValues.map((p) => [p.champion, p.kind]));
    assert.equal(kind.Edge, 'deny', '3/40 + 3/40');
    assert.equal(kind.Under, 'deny', '2/20 + 2/40');
    assert.equal(kind.Below, 'neutral', '2/20 + 1/40 = 12.5%');
    assert.equal(pickKind({ num: 3n, den: 20n }, { num: 0n, den: 1n }), 'save', 'exactly 15% counts');
    assert.equal(pickKind({ num: 149n, den: 1000n }, { num: 3n, den: 20n }), 'deny', '14.9% does not');
    assert.equal(HIGH_SHARE, 0.15);
  });

  it('weighs pick cost against denial value', () => {
    const kind = Object.fromEntries(ledger.pickValues.map((p) => [p.champion, p.kind]));
    assert.equal(kind.Vale, 'save');
    assert.equal(kind.Zinc, 'save');
    assert.equal(kind.Hazel, 'deny');
    assert.equal(kind.Brine, 'deny');
    assert.equal(kind.Quartz, 'contested');
    assert.equal(kind.Gale, undefined, 'locked champions cannot be picked');
    const quartz = ledger.pickValues.find((p) => p.champion === 'Quartz')!;
    assert.deepEqual(quartz.owner, { player: 'Tor', role: undefined, count: 4, games: 20 });
    assert.deepEqual(quartz.rival, { player: 'Lux', role: undefined, count: 2, games: 8 });
    assert.equal(pickKind({ num: 1n, den: 20n }, { num: 1n, den: 20n }), 'neutral');
  });

  it('orders players by coach-set role and knows when nothing carries forward', () => {
    const last = buildLedger({ ...input, targetGame: 3 }, { bestOf: 3, roles: { wren: 'Support', TOR: 'Top' } });
    assert.equal(last.gamesAfterTarget, 0);
    assert.deepEqual(last.pools[0].players.map((p) => [p.player, p.role]), [['Tor', 'Top'], ['Wren', 'Support']]);
  });

  it('never reads the target game or later', () => {
    const withGame3 = buildLedger({ ...input, games: [...games, draft(gameSpec(3))] });
    assert.deepEqual(withGame3.board.map((g) => g.gameNumber), [1, 2]);
    assert.equal(withGame3.locked.length, 20);
  });

  it('works before Game 1 with history only', () => {
    const fresh = buildLedger({ ...input, games: [], targetGame: 1 });
    assert.equal(fresh.board.length, 0);
    assert.equal(fresh.pools[0].remaining, 6);
    assert.equal(fresh.banPressure.length, 0);
    assert.equal(fresh.banTargets[0].champion, 'Quartz');
  });
});
