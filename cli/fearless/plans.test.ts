import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareScenarios } from './analysis.ts';
import { parseEdit, parsePlan, UsageError } from './args.ts';
import { collectDenialEvidence, evaluateAgainstResponse, evaluateBeforeDraft, type Plan } from './plans.ts';
import { compareWithReference, parseReference } from './reference.ts';
import { replaySeries } from './rules.ts';
import { draft, FOXES, gameSpec, history, OWLS } from './test-fixtures.ts';
import type { SeriesDrafts } from './types.ts';

// Invented three-game series. Owls are blue in G1 and G3, red in G2.
// G1 slot 7: Owls pick Gale (Wren). G3: slot 2 Foxes ban Quartz, slot 3 Owls ban Reed,
// slot 7 Owls pick Vale (Wren), slot 10 Owls pick Zinc (Tor), slot 17 Foxes pick Hazel, slot 19 Owls pick Lichen (Mira).
const players = { Gale: 'Wren', Vale: 'Wren', Zinc: 'Tor', Lichen: 'Mira', Hazel: 'Kade' };
const games = [draft(gameSpec(1), players), draft(gameSpec(2), players), draft(gameSpec(3), players)];
const series: SeriesDrafts = { seriesId: 'S-1', session: 1, games, reversalsApplied: 0, issues: [] };

const histories = [
  history('Wren', OWLS.id, 30, { Vale: 9, Hazel: 5, Gale: 4, Moss: 2 }),
  history('Tor', OWLS.id, 30, { Zinc: 7 }),
  history('Mira', OWLS.id, 30, { Quartz: 6, Lichen: 3 }),
];
const lookup = (name: string) => histories.find((h) => h.player === name);
const opponents = [history('Kade', FOXES.id, 28, { Hazel: 4, Brine: 3 })];

const planA: Plan = { id: 'A', label: 'Front line', slots: [{ player: 'Wren', role: 'support', champion: 'Vale' }, { player: 'Tor', role: 'top', champion: 'Zinc' }] };
const planB: Plan = { id: 'B', label: 'Pick comp', slots: [{ player: 'Wren', role: 'support', champion: 'Hazel' }, { player: 'Mira', role: 'mid', champion: 'Quartz' }] };

const run = () =>
  compareScenarios({
    series,
    planTeamId: OWLS.id,
    targetGame: 3,
    plans: [planA, planB],
    edit: { gameNumber: 1, slot: 7, champion: 'Vale' },
    history: lookup,
    opponentHistories: opponents,
    blind: false,
  });

describe('plan survival across a single edit', () => {
  it('Plan A goes from available to blocked by the edited pick; Plan B stays available', () => {
    const r = run();
    assert.equal(r.edited?.replay.legal, true);
    assert.deepEqual(r.editInfo?.locked.map((l) => l.champion), ['Vale']);
    assert.deepEqual(r.editInfo?.freed.map((l) => l.champion), ['Gale']);

    const [histA, histB] = r.historical!.before;
    const [editA, editB] = r.edited!.before;
    assert.equal(histA.available, true);
    assert.equal(editA.available, false);
    const blocked = editA.slots.find((s) => !s.available)!;
    assert.equal(blocked.slot.champion, 'Vale');
    assert.equal(blocked.lockedBy?.gameNumber, 1);
    assert.equal(blocked.lockedBy?.slot, 7);
    assert.equal(blocked.lockedBy?.edited, true);
    assert.equal(blocked.priorCount, 9);
    assert.equal(histB.available, true);
    assert.equal(editB.available, true);
  });

  it('a plan that survives earlier lockouts can still be denied by the stated Game 3 response', () => {
    const r = run();
    const [respA, respB] = r.historical!.response;
    assert.equal(respA.verdict, 'not-denied');
    assert.deepEqual(respA.findings.map((f) => f.outcome), ['secured', 'secured']);
    assert.equal(respB.verdict, 'denied');
    const hazel = respB.findings.find((f) => f.slot.champion === 'Hazel')!;
    const quartz = respB.findings.find((f) => f.slot.champion === 'Quartz')!;
    assert.equal(hazel.outcome, 'denied-by-opponent-pick');
    assert.equal(hazel.action?.teamId, FOXES.id);
    assert.equal(hazel.action?.slot, 17);
    assert.equal(quartz.outcome, 'denied-by-opponent-ban');
    assert.equal(quartz.action?.slot, 2);
  });

  it('labels the Game 3 replay after the first edited-lockout conflict as reference only', () => {
    const r = run();
    const replay = r.edited!.responseReplay!;
    assert.equal(replay.valid, false);
    assert.equal(replay.conflict?.action.slot, 7);
    assert.equal(replay.conflict?.lockedBy?.edited, true);
    assert.equal(replay.validActions.length, 6);

    const [respA, respB] = r.edited!.response;
    assert.equal(respA.verdict, 'blocked-before-draft');
    const hazel = respB.findings.find((f) => f.slot.champion === 'Hazel')!;
    assert.equal(hazel.outcome, 'undetermined');
    assert.equal(hazel.referenceAction?.slot, 17);
    assert.equal(respB.verdict, 'denied', 'the Quartz ban at slot 2 is before the conflict and still denies Plan B');
  });

  it('surfaces the champion freed by the edit as a repair with prior history', () => {
    const r = run();
    const gale = r.edited!.repairs.find((x) => x.candidate.replacement.champion === 'Gale');
    assert.ok(gale, 'Gale is offered');
    assert.equal(gale.candidate.freedByEdit, true);
    assert.equal(gale.candidate.priorCount, 4);
    assert.equal(gale.before.available, true);
    assert.equal(gale.response?.verdict, 'undetermined');
    assert.ok(!r.edited!.repairs.some((x) => x.candidate.replacement.champion === 'Moss'), 'Moss is locked by a G2 pick');
  });

  it('reports an edit that invalidates a later recorded action and does not evaluate plans on it', () => {
    const g2Slot9 = games[1].actions[8].champion;
    const r = compareScenarios({
      series, planTeamId: OWLS.id, targetGame: 3, plans: [planA, planB],
      edit: { gameNumber: 1, slot: 7, champion: g2Slot9 }, history: lookup, opponentHistories: opponents, blind: false,
    });
    assert.equal(r.edited?.replay.legal, false);
    assert.equal(r.edited?.replay.conflict?.gameNumber, 2);
    assert.equal(r.edited?.replay.conflict?.action.slot, 9);
    assert.deepEqual(r.edited?.before, []);
  });

  it('blind mode does not read the target game draft', () => {
    const r = compareScenarios({ series, planTeamId: OWLS.id, targetGame: 3, plans: [planA, planB], history: lookup, opponentHistories: opponents, blind: true });
    assert.equal(r.targetGame, undefined);
    assert.deepEqual(r.historical?.response, []);
    assert.match(r.responseUnavailable ?? '', /blind/);
  });
});

describe('response classification and denial evidence', () => {
  const lockouts = replaySeries(games.slice(0, 2)).lockouts;

  it('attributes a ban by the plan team itself and a pick by a different own player', () => {
    const plan: Plan = { id: 'C', label: 'x', slots: [{ player: 'Mira', role: 'mid', champion: 'Reed' }, { player: 'Tor', role: 'top', champion: 'Lichen' }] };
    const e = evaluateAgainstResponse(plan, OWLS.id, lockouts, games[2]);
    assert.deepEqual(e.findings.map((f) => f.outcome), ['denied-by-plan-team-ban', 'picked-by-plan-team-other-player']);
    assert.equal(e.verdict, 'denied');
  });

  it('reports untouched champions as not denied', () => {
    const plan: Plan = { id: 'D', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'Ruby' }, { player: 'Tor', role: 'top', champion: 'Sage' }] };
    const e = evaluateAgainstResponse(plan, OWLS.id, lockouts, games[2]);
    assert.equal(e.verdict, 'not-denied');
    assert.deepEqual(e.findings.map((f) => f.outcome), ['untouched', 'untouched']);
    assert.equal(evaluateBeforeDraft(plan, lockouts, lookup).slots[0].priorGames, 30);
  });

  it('keeps earlier bans and prior opponent usage as possible-denial evidence', () => {
    const plan: Plan = { id: 'E', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'Brine' }, { player: 'Tor', role: 'top', champion: 'Zinc' }] };
    const [brine, zinc] = collectDenialEvidence(plan, OWLS.id, games.slice(0, 2), opponents);
    assert.deepEqual(brine.earlierBans, [{ gameNumber: 1, slot: 2, teamName: FOXES.name, byOpponent: true }]);
    assert.deepEqual(brine.opponentPriorUsage, [{ player: 'Kade', count: 3, games: 28 }]);
    assert.deepEqual(zinc.earlierBans, []);
  });
});

describe('CLI inputs and reference comparison', () => {
  it('parses edits and plans and rejects malformed input', () => {
    assert.deepEqual(parseEdit('G1:17=Alder'), { gameNumber: 1, slot: 17, champion: 'Alder' });
    const p = parsePlan('A;Front line;Wren/support/Vale,Tor/top/Zinc');
    assert.equal(p.slots.length, 2);
    assert.equal(p.slots[1].role, 'top');
    assert.throws(() => parseEdit('17=Alder'), UsageError);
    assert.throws(() => parsePlan('A;only one;Wren/support/Vale'), UsageError);
    assert.throws(() => parsePlan('A;bad;Wren/Vale,Tor/top/Zinc'), UsageError);
  });

  it('counts matching slots and reports discrepancies', () => {
    const rows = ['game,slot,side,kind,champion,team'];
    games[0].actions.forEach((a) => rows.push(`1,${a.slot},${a.metaSide},${a.kind},${a.slot === 5 ? 'Wrong' : a.champion},${a.teamName}`));
    const cmp = compareWithReference(series, parseReference(rows.join('\n')), [1]);
    assert.equal(cmp.compared, 20);
    assert.equal(cmp.matched, 19);
    assert.equal(cmp.blueTeamMatches, 1);
    assert.match(cmp.discrepancies[0], /slot 5/);
  });
});
