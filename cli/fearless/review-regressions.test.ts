/**
 * Regression tests for the review findings: player assignment, champion validation, reference match
 * selection and duplicates, and feed/metadata side conflicts. Invented teams, players and champions;
 * the champion-catalog tests use a small hand-written catalog in Data Dragon's shape.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareScenarios } from './analysis.ts';
import { catalogFromDataDragon, catalogFromGridCharacters, resolveChampion, validateChampionInputs } from './champions.ts';
import { MatchSelectionError, referenceCsv, selectMatch, SLOT_FIELDS, type CargoGame } from './leaguepedia.ts';
import { parseFeed, reconcileSeries } from './parse.ts';
import { evaluateAgainstResponse, type Plan } from './plans.ts';
import { compareWithReference, parseReference, ReferenceError } from './reference.ts';
import { formatCompare, formatInspect, type ReportContext } from './report.ts';
import { replaySeries } from './rules.ts';
import { appendGame, draft, FOXES, gameSpec, history, metaFor, newFeed, OWLS } from './test-fixtures.ts';
import type { GameDraft, SeriesDrafts } from './types.ts';

// G3 (Owls blue): slot 7 Vale (Wren), slot 10 Zinc (Tor), slot 11 Acorn (player unknown), slot 19 Lichen (Mira).
const players = { Gale: 'Wren', Vale: 'Wren', Zinc: 'Tor', Lichen: 'Mira' };
const games = [draft(gameSpec(1), players), draft(gameSpec(2), players), draft(gameSpec(3), players)];
const lockouts = replaySeries(games.slice(0, 2)).lockouts;
const g3 = games[2];
const champAt = (g: GameDraft, slot: number) => g.actions[slot - 1].champion;

describe('finding 1: player assignment is separate from team-level availability', () => {
  it('a plan champion picked by another teammate is an assignment mismatch, not NOT DENIED', () => {
    const plan: Plan = { id: 'A', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'Lichen' }, { player: 'Tor', role: 'top', champion: 'Zinc' }] };
    const e = evaluateAgainstResponse(plan, OWLS.id, lockouts, g3);
    assert.deepEqual(e.findings.map((f) => f.outcome), ['picked-by-plan-team-other-player', 'secured']);
    assert.equal(e.assignment, 'mismatch');
    assert.equal(e.verdict, 'assignment-mismatch');
  });

  it('a plan champion picked by the plan team with no roster player is unknown, not confirmed', () => {
    assert.equal(champAt(g3, 11), 'Acorn');
    const plan: Plan = { id: 'B', label: 'x', slots: [{ player: 'Mira', role: 'mid', champion: 'Acorn' }, { player: 'Tor', role: 'top', champion: 'Zinc' }] };
    const e = evaluateAgainstResponse(plan, OWLS.id, lockouts, g3);
    assert.deepEqual(e.findings.map((f) => f.outcome), ['picked-by-plan-team-player-unknown', 'secured']);
    assert.equal(e.assignment, 'unknown');
    assert.equal(e.verdict, 'not-denied', 'team-level: no explicit action denied it');
  });

  it('confirmed only when every picked plan champion went to the planned player', () => {
    const plan: Plan = { id: 'C', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'Vale' }, { player: 'Tor', role: 'top', champion: 'Zinc' }] };
    const e = evaluateAgainstResponse(plan, OWLS.id, lockouts, g3);
    assert.equal(e.assignment, 'confirmed');
    assert.equal(e.verdict, 'not-denied');
  });

  it('an opponent denial still outranks an assignment mismatch', () => {
    const plan: Plan = { id: 'D', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'Lichen' }, { player: 'Tor', role: 'top', champion: champAt(g3, 17) }] };
    const e = evaluateAgainstResponse(plan, OWLS.id, lockouts, g3);
    assert.equal(e.verdict, 'denied');
    assert.equal(e.assignment, 'mismatch');
  });
});

describe('finding 2: champion names are validated against a trusted list', () => {
  const ddragon = {
    version: '99.1.1',
    data: {
      Kairho: { id: 'Kairho', name: "Kai'Rho" },
      MonkeyKing: { id: 'MonkeyKing', name: 'Wukong' },
      Nunu: { id: 'Nunu', name: 'Nunu & Willump' },
      Brightwing: { id: 'Brightwing', name: 'Brightwing' },
    },
  };
  const catalog = catalogFromDataDragon(ddragon, 'test champion.json');

  it('accepts case, punctuation and id variants and returns the catalog spelling', () => {
    assert.deepEqual(resolveChampion(catalog, 'kairho'), { ok: true, name: "Kai'Rho" });
    assert.deepEqual(resolveChampion(catalog, 'KAI RHO'), { ok: true, name: "Kai'Rho" });
    assert.deepEqual(resolveChampion(catalog, 'MonkeyKing'), { ok: true, name: 'Wukong' });
    assert.deepEqual(resolveChampion(catalog, 'Nunu'), { ok: true, name: 'Nunu & Willump' });
    assert.equal(catalog.patch, '99.1.1');
    assert.equal(catalog.kind, 'patch-list');
  });

  it('rejects typos with a suggestion and invented names without one', () => {
    const typo = resolveChampion(catalog, 'Brightwign');
    assert.equal(typo.ok, false);
    assert.deepEqual(!typo.ok && typo.suggestions, ['Brightwing']);
    assert.deepEqual(resolveChampion(catalog, 'Zorblax'), { ok: false, suggestions: [] });
  });

  it('validates both plans and the edit, independent of series or history', () => {
    const plans: Plan[] = [{ id: 'A', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'wukong' }, { player: 'Tor', role: 'top', champion: 'Zorblax' }] }];
    const r = validateChampionInputs(catalog, plans, { gameNumber: 1, slot: 7, champion: 'Brightwign' });
    assert.equal(r.errors.length, 2);
    assert.match(r.errors[0], /plan A \(Tor\): "Zorblax"/);
    assert.match(r.errors[1], /--edit G1:7: "Brightwign".*did you mean Brightwing/);
    assert.equal(r.plans[0].slots[0].champion, 'Wukong');
    assert.deepEqual(r.normalized, ['wukong -> Wukong']);
  });

  it('the GRID fallback keeps only LoL rows and is labelled dataset-observed', () => {
    const c = catalogFromGridCharacters([{ title: 'lol', name: 'Brightwing' }, { title: 'val', name: 'Agentname' }], 'characters.csv');
    assert.equal(c.kind, 'dataset-observed');
    assert.equal(c.size, 1);
    assert.equal(resolveChampion(c, 'Agentname').ok, false);
  });
});

describe('finding 4: reference records must describe exactly one match without duplicate slots', () => {
  const cargo = (matchId: string, gn: number, team1: string, team2: string, prefix: string): CargoGame => {
    const row: CargoGame = { MatchId: matchId, GN: String(gn), Team1: team1, Team2: team2, GameId: `${matchId}_${gn}`, OP: 'Invented League' };
    SLOT_FIELDS.forEach(([f], i) => { row[f] = `${prefix}${gn}x${i}`; });
    return row;
  };
  // Two matches on the same day for the same team, both with games 1 and 2.
  const rows = [
    cargo('Invented League_Week 1_1', 1, OWLS.name, FOXES.name, 'Early'),
    cargo('Invented League_Week 1_1', 2, FOXES.name, OWLS.name, 'Early'),
    cargo('Invented League_Week 1_2', 1, 'Tide Herons', OWLS.name, 'Late'),
    cargo('Invented League_Week 1_2', 2, OWLS.name, 'Tide Herons', 'Late'),
  ];

  it('refuses to guess between two same-day matches and lists them without champions', () => {
    assert.throws(() => selectMatch(rows), (e: Error) => {
      assert.ok(e instanceof MatchSelectionError);
      assert.match(e.message, /2 matches; pass --match/);
      assert.match(e.message, /Week 1_1.*games 1,2/);
      assert.ok(!/Early|Late/.test(e.message), 'no champion names in the listing');
      return true;
    });
  });

  it('selects one match by its stable id and writes the id into the reference', () => {
    const { match, games: picked } = selectMatch(rows, 'Invented League_Week 1_2');
    assert.deepEqual(picked.map((g) => g.GN), ['1', '2']);
    const ref = parseReference(referenceCsv(match, picked));
    assert.equal(ref.length, 40);
    assert.ok(ref.every((r) => r.match === 'Invented League_Week 1_2' && r.champion.startsWith('Late')));
    assert.throws(() => selectMatch(rows, 'nope'), MatchSelectionError);
  });

  it('rejects repeated game numbers inside one match', () => {
    const dup = [rows[0], { ...rows[1], GN: '1' }];
    assert.throws(() => selectMatch(dup), /game 1 more than once/);
  });

  it('labels sides from the scoreboard when the first drafter is on red side (First Selection)', () => {
    const game = { ...cargo('Invented League_Week 2_1', 1, OWLS.name, FOXES.name, 'Split'), Blue: FOXES.name, Red: OWLS.name };
    const { match, games: picked } = selectMatch([game]);
    const ref = parseReference(referenceCsv(match, picked));
    const slot = (n: number) => ref.find((r) => r.slot === n)!;
    assert.deepEqual([slot(1).team, slot(1).side, slot(7).team, slot(7).side], [OWLS.name, 'red', OWLS.name, 'red']);
    assert.deepEqual([slot(2).team, slot(2).side, slot(20).team, slot(20).side], [FOXES.name, 'blue', FOXES.name, 'blue']);
    const legacy = parseReference(referenceCsv(match, [rows[0]]));
    assert.equal(legacy.find((r) => r.slot === 1)!.side, 'blue', 'without scoreboard sides the first drafter keeps the traditional blue label');
    assert.throws(() => referenceCsv(match, [{ ...game, Blue: 'Tide Herons' }]), /neither scoreboard side/);
  });

  it('parseReference rejects duplicate game/slot rows and mixed match ids', () => {
    const a = selectMatch(rows, 'Invented League_Week 1_1');
    const b = selectMatch(rows, 'Invented League_Week 1_2');
    const mixed = referenceCsv(a.match, a.games) + referenceCsv(b.match, b.games).split('\n').slice(1).join('\n');
    assert.throws(() => parseReference(mixed), (e: Error) => e instanceof ReferenceError && /mixes 2 matches/.test(e.message));
    const noIds = (text: string) => text.split('\n').map((l) => l.split(',').slice(0, 6).join(',')).join('\n');
    assert.throws(() => parseReference(noIds(mixed)), /duplicate rows for game 1 slot 1/);
  });
});

describe('finding 5: side-dependent conclusions are withheld when feed and metadata disagree', () => {
  const build = () => {
    const b = newFeed();
    const specs = [gameSpec(1), gameSpec(2), gameSpec(3, { feedSides: { [OWLS.id]: 'red', [FOXES.id]: 'blue' } })];
    const g1 = gameSpec(1, { feedSides: { [OWLS.id]: 'red', [FOXES.id]: 'blue' } });
    appendGame(b, g1);
    appendGame(b, specs[1]);
    appendGame(b, specs[2]);
    return reconcileSeries(parseFeed(b.events), specs.map((s) => metaFor(s)), { seriesId: 'S-1', session: 1 });
  };

  it('marks the game as a side conflict and keeps team-ID lockouts', () => {
    const series = build();
    assert.deepEqual(series.games.map((g) => g.sideCheck), ['conflict', 'agree', 'conflict']);
    assert.equal(series.games[0].status, 'flagged');
    const plan: Plan = { id: 'A', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: champAt(series.games[0], 7) }, { player: 'Tor', role: 'top', champion: 'Saffron' }] };
    const r = compareScenarios({ series, planTeamId: OWLS.id, targetGame: 3, plans: [plan, plan], history: () => undefined, opponentHistories: [], blind: false });
    assert.deepEqual(r.prerequisiteIssues, []);
    const blocked = r.historical!.before[0].slots[0];
    assert.equal(blocked.available, false);
    assert.equal(blocked.lockedBy?.teamId, OWLS.id, 'lock attributed by team id, not side');
  });

  it('the reference comparison does not score sides for a conflicting game', () => {
    const series = build();
    const rows = ['game,slot,side,kind,champion,team'];
    for (const g of series.games.slice(0, 2)) for (const a of g.actions) rows.push(`${g.gameNumber},${a.slot},${a.metaSide},${a.kind},${a.champion},${a.teamName}`);
    const cmp = compareWithReference(series, parseReference(rows.join('\n')), [1, 2]);
    assert.deepEqual(cmp.sideVerifiedGames, [2]);
    assert.equal(cmp.compared, 20);
    assert.equal(cmp.matched, 20);
    assert.equal(cmp.blueTeamMatches, 1);
    assert.deepEqual(cmp.sideInconclusive, [{ gameNumber: 1, compared: 20, matchedKindChampion: 20, refAgreesWithMeta: 20, refAgreesWithFeed: 0 }]);
  });

  it('the report withholds blue/red labels and the first-pick claim for conflicting games', () => {
    const series = build();
    const plan: Plan = { id: 'A', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'Saffron' }, { player: 'Tor', role: 'top', champion: 'Tundra' }] };
    const result = compareScenarios({ series, planTeamId: FOXES.id, targetGame: 3, plans: [plan, plan], history: () => history('Wren', FOXES.id, 1, {}), opponentHistories: [], blind: false });
    const ctx: ReportContext = {
      seriesId: 'S-1', planTeam: FOXES, opponent: OWLS, targetGame: 3, blind: false,
      targetSides: series.games[2].teams.map((t) => ({ id: t.id, name: t.name, side: t.side })),
    };
    const text = formatCompare(series, result, ctx);
    assert.match(text, /G1 .*sides INCONCLUSIVE/);
    assert.match(text, /Game 3 side and first pick: INCONCLUSIVE/);
    assert.ok(!/is blue side in Game 3/.test(text), 'no first-pick claim from one side label');
    assert.match(text, / 1 side\? ban /);
  });

  it('names the target map side without inferring first pick when sides agree', () => {
    const b = newFeed();
    const specs = [gameSpec(1), gameSpec(2), gameSpec(3)];
    for (const spec of specs) appendGame(b, spec);
    const series = reconcileSeries(parseFeed(b.events), specs.map((s) => metaFor(s)), { seriesId: 'S-1', session: 1 });
    const plan: Plan = { id: 'A', label: 'x', slots: [{ player: 'Wren', role: 'support', champion: 'Saffron' }, { player: 'Tor', role: 'top', champion: 'Tundra' }] };
    const result = compareScenarios({ series, planTeamId: FOXES.id, targetGame: 3, plans: [plan, plan], history: () => undefined, opponentHistories: [], blind: false });
    const ctx: ReportContext = {
      seriesId: 'S-1', planTeam: FOXES, opponent: OWLS, targetGame: 3, blind: false,
      targetSides: series.games[2].teams.map((t) => ({ id: t.id, name: t.name, side: t.side })),
    };
    const side = series.games[2].teams.find((t) => t.id === OWLS.id)?.side;
    assert.ok(side);
    const text = formatCompare(series, result, ctx);
    assert.match(text, new RegExp(OWLS.name + ' is ' + side + ' side in Game 3 .*Draft order is not inferred'));
    assert.ok(!/has first pick/.test(text), 'map side alone does not establish draft order');
  });
});

describe('inspect withholds target-game sides on a feed/metadata conflict', () => {
  // Game 3: feed says Owls red / Foxes blue; metadata says Owls blue / Foxes red.
  const build = () => {
    const b = newFeed();
    const specs = [gameSpec(1), gameSpec(2), gameSpec(3)];
    appendGame(b, specs[0]);
    appendGame(b, specs[1]);
    appendGame(b, gameSpec(3, { feedSides: { [OWLS.id]: 'red', [FOXES.id]: 'blue' } }));
    return reconcileSeries(parseFeed(b.events), specs.map((s) => metaFor(s)), { seriesId: 'S-1', session: 1 });
  };
  const ctxFor = (series: SeriesDrafts, blind: boolean): ReportContext => ({
    seriesId: 'S-1', planTeam: OWLS, opponent: FOXES, targetGame: 3, blind,
    targetSides: series.games[2].teams.map((t) => ({ id: t.id, name: t.name, side: t.side })),
  });
  const sideClaim = (name: string) => new RegExp(`${name}=(blue|red)|${name} (blue|red)\\b`);

  it('full inspect labels Game 3 sides INCONCLUSIVE and settles neither assignment', () => {
    const series = build();
    assert.equal(series.games[2].sideCheck, 'conflict');
    const text = formatInspect(series, ctxFor(series, false), replaySeries(series.games.slice(0, 2)).lockouts, []);
    assert.match(text, /Game 3 sides: INCONCLUSIVE/);
    assert.ok(!/Game 3 sides \(metadata only/.test(text), 'no metadata-only label for a parsed, conflicting target');
    const g3Text = text.split('\n').filter((l) => /^ {2}G3 /.test(l) || /Game 3 sides/.test(l)).join('\n');
    assert.ok(!sideClaim(OWLS.name).test(g3Text) && !sideClaim(FOXES.name).test(g3Text), g3Text);
    const g3Draft = text.split('  Game 3\n')[1].split('\n3. ')[0];
    assert.ok(!/ (blue|red) +(pick|ban) /.test(g3Draft), 'no blue/red label on any Game 3 draft row');
  });

  it('full inspect keeps normal side output when feed and metadata agree', () => {
    const b = newFeed();
    const specs = [gameSpec(1), gameSpec(2), gameSpec(3)];
    specs.forEach((s) => appendGame(b, s));
    const series = reconcileSeries(parseFeed(b.events), specs.map((s) => metaFor(s)), { seriesId: 'S-1', session: 1 });
    const text = formatInspect(series, ctxFor(series, false), undefined, []);
    assert.match(text, /Game 3 sides \(metadata and feed agree\): /);
    assert.ok(!/sides:? INCONCLUSIVE|side\?/.test(text), 'no side conflict reported');
    assert.match(text, /G3 .*blue=Harbor Owls {2}red=Granite Foxes/);
  });

  it('blind inspect shows explicitly labelled metadata-only sides', () => {
    const series = build();
    const blindSeries: SeriesDrafts = { ...series, games: series.games.slice(0, 2) };
    const text = formatInspect(blindSeries, ctxFor(series, true), undefined, []);
    assert.match(text, new RegExp(`Game 3 sides \\(metadata only; target feed not read\\): ${OWLS.name}=blue, ${FOXES.name}=red`));
  });
});

describe('series-level sanity for the fixtures above', () => {
  it('fixture series is legal through Game 2', () => {
    const s: SeriesDrafts = { seriesId: 'S-1', session: 1, games, reversalsApplied: 0, issues: [] };
    assert.equal(replaySeries(s.games.slice(0, 2)).legal, true);
  });
});
