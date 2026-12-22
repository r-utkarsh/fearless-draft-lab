/**
 * Repair-level denial evidence: each suggested replacement carries its earlier bans in the series
 * (own team vs opponent) and the opponent players' prior usage, with zero observed usage kept apart
 * from missing history. Invented teams and champions only.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareScenarios } from './analysis.ts';
import { collectChampionEvidence, suggestRepairs, type Plan } from './plans.ts';
import { formatCompare, type ReportContext } from './report.ts';
import { draft, FOXES, gameSpec, history, OWLS } from './test-fixtures.ts';
import type { SeriesDrafts } from './types.ts';

// Owls blue in G1 and G3, red in G2. G1: slot 1 Owls ban Aster, slot 2 Foxes ban Brine, slot 7 Owls pick Gale (Wren).
// G2: slot 2 Owls ban Vesper. G3: slot 1 Owls ban Pebble (target game only).
const players = { Gale: 'Wren' };
const games = [draft(gameSpec(1), players), draft(gameSpec(2), players), draft(gameSpec(3), players)];
const series: SeriesDrafts = { seriesId: 'S-1', session: 1, games, reversalsApplied: 0, issues: [] };

const wren = history('Wren', OWLS.id, 40, { Saffron: 9, Brine: 6, Aster: 5, Pebble: 4, Vesper: 3, Gale: 2 });
const tor = history('Tor', OWLS.id, 40, { Sage: 5 });
const lookup = (name: string) => [wren, tor].find((h) => h.player === name);
const opponents = [
  history('Kade', FOXES.id, 20, { Brine: 3, Vesper: 1 }),
  history('Lux', FOXES.id, 15, { Opal: 4 }),
  history('Moe', FOXES.id, 0, {}),
];

const planA: Plan = { id: 'A', label: 'Engage', slots: [{ player: 'Wren', role: 'support', champion: 'Saffron' }, { player: 'Tor', role: 'top', champion: 'Sage' }] };
const planB: Plan = { id: 'B', label: 'Other', slots: [{ player: 'Tor', role: 'top', champion: 'Sage' }, { player: 'Wren', role: 'support', champion: 'Ruby' }] };

const run = (blind: boolean) =>
  compareScenarios({
    series, planTeamId: OWLS.id, targetGame: 3, plans: [planA, planB],
    edit: { gameNumber: 1, slot: 7, champion: 'Saffron' }, history: lookup, opponentHistories: opponents, blind,
  });

const evidenceOf = (r: ReturnType<typeof run>, champion: string) =>
  r.edited!.repairs.find((x) => x.candidate.replacement.champion === champion)!.evidence;

describe('repair-level denial evidence', () => {
  it('keeps the existing repair order (prior count, then freed champions)', () => {
    const r = run(false);
    const lockouts = r.edited!.replay.lockouts;
    const blocked = r.edited!.before.find((b) => !b.available)!;
    const expected = suggestRepairs(blocked, lockouts, lookup, { freedChampions: ['Gale'] }).map((c) => c.replacement.champion);
    assert.deepEqual(r.edited!.repairs.map((x) => x.candidate.replacement.champion), expected);
    assert.deepEqual(expected, ['Brine', 'Aster', 'Pebble', 'Gale']);
  });

  it('labels own-team and opponent earlier bans with game and slot', () => {
    const r = run(false);
    assert.deepEqual(evidenceOf(r, 'Brine').earlierBans, [{ gameNumber: 1, slot: 2, teamName: FOXES.name, byOpponent: true }]);
    assert.deepEqual(evidenceOf(r, 'Aster').earlierBans, [{ gameNumber: 1, slot: 1, teamName: OWLS.name, byOpponent: false }]);
    assert.deepEqual(evidenceOf(r, 'Gale').earlierBans, []);
  });

  it('separates opponent usage, zero observed usage with history, and missing history', () => {
    const brine = evidenceOf(run(false), 'Brine');
    assert.deepEqual(brine.opponentPriorUsage, [{ player: 'Kade', count: 3, games: 20 }]);
    assert.deepEqual(brine.opponentZeroUsage, [{ player: 'Lux', count: 0, games: 15 }]);
    assert.deepEqual(brine.opponentMissingHistory, ['Moe']);
    const none = collectChampionEvidence('Brine', OWLS.id, games.slice(0, 2), []);
    assert.deepEqual([none.opponentPriorUsage, none.opponentZeroUsage, none.opponentMissingHistory], [[], [], []]);
  });

  it('keeps a target-game ban out of the warnings and reports it only as a confirmed denial', () => {
    const r = run(false);
    const pebble = r.edited!.repairs.find((x) => x.candidate.replacement.champion === 'Pebble')!;
    assert.deepEqual(pebble.evidence.earlierBans, [], 'the Game 3 ban is not an earlier ban');
    assert.equal(pebble.response?.findings.find((f) => f.slot.champion === 'Pebble')?.outcome, 'denied-by-plan-team-ban');
  });

  it('blind mode gives the same warnings from earlier games and pre-series history only', () => {
    const full = run(false);
    const blind = run(true);
    assert.deepEqual(blind.edited!.repairs.map((x) => x.evidence), full.edited!.repairs.map((x) => x.evidence));
    assert.ok(blind.edited!.repairs.every((x) => x.response === undefined));
    assert.ok(blind.edited!.repairs.every((x) => x.evidence.earlierBans.every((b) => b.gameNumber < 3)));
  });

  it('prints repair warnings with labels and denominators, separate from the stated response', () => {
    const ctx: ReportContext = { seriesId: 'S-1', planTeam: OWLS, opponent: FOXES, targetGame: 3, blind: false };
    const out = formatCompare(series, run(false), ctx);
    const section7 = out.slice(out.indexOf('7. Manual repair candidates'));
    assert.match(section7, /warnings for Brine \(possible denial, not a denial\): earlier bans in this series: G1 slot 2 by Granite Foxes \(opponent\)/);
    assert.match(section7, /Granite Foxes players' prior games: Kade 3\/20; 0 observed: Lux 0\/15; no prior history \(unknown\): Moe/);
    assert.match(section7, /warnings for Aster .*G1 slot 1 by Harbor Owls \(own team\)/);
    assert.match(section7, /warnings for Gale .*earlier bans in this series: none/);
    assert.match(section7, /warnings for Pebble .*earlier bans in this series: none[\s\S]*?DENIED - the plan team itself banned it at slot 1/);
  });
});
