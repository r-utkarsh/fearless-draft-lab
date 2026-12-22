import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCatalog } from './champions.ts';
import { emptyManualGame, manualDrafts, manualWorkspace, type ManualGame, type ManualSeries } from './manual-series.ts';
import { FOXES, history, OWLS } from './test-fixtures.ts';
import { compareFromInput, ledgerFromInput, readComparison, readPlanRequest, setupFromInput } from './workspace-core.ts';
import type { PlanComparison, TeamContext } from './workspace-types.ts';
import { teamContextFromHistory } from './team-history.ts';
import type { GameMeta, RosterRow } from './types.ts';

const names = ["Kai'Sa", 'Ahri', 'Azir', 'Vi', 'Sejuani', 'Rell', 'Nautilus', 'Jinx', 'Varus', 'Gnar', 'Rumble', 'Orianna', 'Taliyah', 'Xayah', 'Rakan', 'Corki', 'Ziggs', 'Poppy', 'Renekton', 'Lee Sin', 'Maokai', 'Ezreal'];
const catalog = buildCatalog(names.map((name) => ({ name })), { source: 'test list', patch: '16.23.1', kind: 'patch-list' });
const teams: [typeof OWLS, typeof FOXES] = [OWLS, FOXES];

function game(blue: string, owls: { bans: string[]; picks: [string, string][] }, foxes: { bans: string[]; picks: [string, string][] }): ManualGame {
  const g = emptyManualGame(teams, blue);
  g.drafts[OWLS.id] = { bans: owls.bans, picks: owls.picks.map(([player, champion]) => ({ player, champion })) };
  g.drafts[FOXES.id] = { bans: foxes.bans, picks: foxes.picks.map(([player, champion]) => ({ player, champion })) };
  return g;
}

const g1 = game(OWLS.id,
  { bans: ['Azir', 'Vi'], picks: [['Wren', 'kaisa'], ['Tor', 'Gnar']] },
  { bans: ['Rell'], picks: [['Kade', 'Ahri'], ['Lux', 'Jinx']] });

describe('typed-in series', () => {
  it('excludes a game starting exactly at the UTC history cutoff', () => {
    const prior: GameMeta = {
      seriesId: 'previous', gameId: 'prior', gameNumber: 1, patch: '16.22',
      startedAt: '2026-11-28T23:59:59.000Z', finished: true, sessionValid: true,
      session: 1, winnerTeamId: OWLS.id, teams,
    };
    const midnight = { ...prior, seriesId: 'later', gameId: 'midnight', patch: '16.23', startedAt: '2026-11-29T00:00:00.000Z' };
    const player: RosterRow = {
      seriesId: prior.seriesId, gameId: prior.gameId, gameNumber: 1, teamId: OWLS.id, teamName: OWLS.name,
      playerId: 'wren', playerName: 'Wren', champion: 'Gnar', session: 1,
    };
    const source = { games: [prior, midnight], rosters: [player, {
      ...player, seriesId: midnight.seriesId, gameId: midnight.gameId, playerId: 'tor', playerName: 'Tor',
    }] };
    const context = teamContextFromHistory(source, OWLS.id, '2026-11-29T00:00:00Z');
    assert.equal(context.patch, '16.22');
    assert.deepEqual(context.players.map(({ player: name, games }) => [name, games]), [['Wren', 1]]);
  });

  it('places each team\'s bans and picks in the standard draft slots and normalizes names', () => {
    const { games, issues } = manualDrafts({ teams, bestOf: 5, games: [g1] }, { catalog, patch: '16.23' });
    assert.deepEqual(issues, []);
    assert.deepEqual(games[0].actions.map((a) => [a.slot, a.kind, a.teamId, a.champion, a.player ?? '']), [
      [1, 'ban', OWLS.id, 'Azir', ''],
      [2, 'ban', FOXES.id, 'Rell', ''],
      [3, 'ban', OWLS.id, 'Vi', ''],
      [7, 'pick', OWLS.id, "Kai'Sa", 'Wren'],
      [8, 'pick', FOXES.id, 'Ahri', 'Kade'],
      [9, 'pick', FOXES.id, 'Jinx', 'Lux'],
      [10, 'pick', OWLS.id, 'Gnar', 'Tor'],
    ]);
    assert.deepEqual(games[0].teams.map((t) => [t.id, t.side]), [[OWLS.id, 'blue'], [FOXES.id, 'red']]);
    assert.equal(games[0].patch, '16.23');
  });

  it('reports hard-Fearless violations, duplicates and unknown names, and leaves them out', () => {
    const g2 = game(FOXES.id,
      { bans: ['Jinx', 'Ahri'], picks: [['Wren', 'Varus'], ['Tor', 'Varus']] },
      { bans: ['Orianna', 'Oriana2'], picks: [['Kade', 'Gnar'], ['Kade', 'Corki'], ['', 'Ziggs']] });
    const { games, issues } = manualDrafts({ teams, bestOf: 5, games: [g1, g2] }, { catalog });
    const messages = issues.map((i) => [i.gameNumber, i.teamId, i.kind, i.index, i.message]);
    assert.ok(messages.some(([n, team, kind, index, m]) => n === 2 && team === FOXES.id && kind === 'pick' && index === 0 && /Gnar was picked in Game 1 by Harbor Owls/.test(String(m))));
    assert.ok(messages.some(([, team, kind, index, m]) => team === OWLS.id && kind === 'pick' && index === 1 && /Varus is already picked/.test(String(m))));
    assert.ok(messages.some(([, , kind, index, m]) => kind === 'ban' && index === 1 && /Oriana2 is not a known champion/.test(String(m))));
    assert.ok(messages.some(([, , , , m]) => /Kade already has a pick/.test(String(m))));
    assert.ok(messages.some(([, , , , m]) => /Choose who played Ziggs/.test(String(m))));
    assert.ok(messages.some(([, team, kind, , m]) => team === OWLS.id && kind === 'ban' && /Jinx was picked in Game 1/.test(String(m))), 'a ban of a locked champion is flagged too');
    assert.ok(!games[1].actions.some((a) => a.champion === 'Gnar'));
    assert.equal(games[1].actions.filter((a) => a.champion === 'Varus').length, 1);
  });

  it('checks Game 1 plans without a pick edit and keeps the selected best-of limit', () => {
    const players = [history('Wren', OWLS.id, 40, { "Kai'Sa": 9 }), history('Tor', OWLS.id, 38, { Gnar: 8 })];
    const contexts: TeamContext[] = [
      { team: OWLS, cutoff: '2026-11-29T00:00:00Z', patch: '16.23', players },
      { team: FOXES, cutoff: '2026-11-29T00:00:00Z', patch: '16.23', players: [] },
    ];
    const series: ManualSeries = { teams, bestOf: 3, games: [] };
    const { input, issues } = manualWorkspace(series, contexts, catalog, OWLS.id);
    assert.deepEqual(issues, []);
    const plans = [{ player: 'Wren', role: 'Bot', champion: 'kaisa' }, { player: 'Tor', role: 'Top', champion: 'Gnar' }];
    const request = readPlanRequest({ seriesId: 'manual', session: 1, teamId: OWLS.id, targetGame: 1,
      plans: [{ label: 'Comfort', slots: plans }, { label: 'Alternative', slots: plans }] }, 1);
    const result = compareFromInput(request, input);
    assert.ok('ledger' in result);
    assert.equal(result.edit, undefined);
    assert.equal(result.ledger.patch, '16.23');
    assert.equal(result.ledger.gamesAfterTarget, 2);
    assert.ok(result.plans.every(({ before }) => before.available));
    assert.equal(result.plans[0].before.slots[0].slot.champion, "Kai'Sa");

    const blank = emptyManualGame(teams, OWLS.id);
    assert.match(manualWorkspace({ ...series, games: [blank] }, contexts, catalog, OWLS.id).issues[0].message, /at least one pick/);
  });

  it('feeds the ledger and the plan comparison for the next game', () => {
    const contexts: TeamContext[] = [
      { team: OWLS, cutoff: '2026-11-29T00:00:00Z', patch: '16.23', players: [history('Wren', OWLS.id, 40, { "Kai'Sa": 9, Xayah: 7, Ezreal: 3 }), history('Tor', OWLS.id, 38, { Gnar: 8, Rumble: 6, Poppy: 2 })] },
      { team: FOXES, cutoff: '2026-11-29T00:00:00Z', patch: '16.23', players: [history('Kade', FOXES.id, 41, { Ahri: 10, Taliyah: 6 }), history('Lux', FOXES.id, 39, { Jinx: 8, Xayah: 7 })] },
    ];
    const series: ManualSeries = { teams, bestOf: 5, games: [g1] };
    const { input, issues } = manualWorkspace(series, contexts, catalog, OWLS.id);
    assert.deepEqual(issues, []);
    assert.equal(input.targetGame, 2);
    assert.equal(input.series.seriesId, 'manual');

    const ledger = ledgerFromInput(input);
    assert.equal(ledger.targetGame, 2);
    assert.equal(ledger.patch, '16.23');
    const wren = ledger.pools[0].players.find((p) => p.player === 'Wren')!;
    assert.equal(wren.comfort.find((c) => c.champion === "Kai'Sa")?.lockedBy?.gameNumber, 1);
    assert.equal(ledger.pickValues.find((p) => p.champion === 'Xayah')?.kind, 'contested');

    const setup = setupFromInput(input);
    assert.deepEqual(setup.picks.map((p) => p.champion), ["Kai'Sa", 'Ahri', 'Jinx', 'Gnar']);
    const request = readComparison({
      seriesId: 'manual', session: 1, teamId: OWLS.id, targetGame: 2,
      edit: { gameNumber: 1, slot: 7, champion: 'Ezreal' },
      plans: [
        { label: 'Bot comfort', slots: [{ player: 'Wren', role: 'Bot', champion: "Kai'Sa" }, { player: 'Tor', role: 'Top', champion: 'Rumble' }] },
        { label: 'Lane swap', slots: [{ player: 'Wren', role: 'Bot', champion: 'Ezreal' }, { player: 'Tor', role: 'Top', champion: 'Poppy' }] },
      ],
    });
    const result = compareFromInput(request, input) as PlanComparison;
    assert.deepEqual(result.plans.map((p) => [p.originalAvailable, p.before.available]), [[false, true], [true, false]]);
    assert.deepEqual(result.edit?.freed, ["Kai'Sa"]);
  });
});
