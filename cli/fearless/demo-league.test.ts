import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeDemoLeague } from './demo-league.ts';
import { importDraftArchive } from './draft-archive.ts';
import { evaluateRecall, scoutLeague } from './scouting.ts';
import { compareFromInput, ledgerFromInput, readComparison } from './workspace-core.ts';
import { listSeries, loadExample, loadWorkspace } from './workspace.ts';

test('the demo final supports Game 4 pools, ban pressure and plan comparison without seeing the recorded draft', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fearless-demo-test-'));
  try {
    writeDemoLeague(directory);
    const example = loadExample(directory);
    assert.ok(example);
    assert.equal(example.selection.targetGame, 4);
    assert.deepEqual(listSeries(directory).find((series) => series.id === example.selection.seriesId)?.sessions[0].targets, [2, 3, 4, 5]);
    const blind = await loadWorkspace(example.selection, true, directory);
    assert.deepEqual(blind.series.games.map(({ gameNumber }) => gameNumber), [1, 2, 3]);
    const ledger = ledgerFromInput(blind);
    assert.equal(ledger.locked.length, 30);
    assert.equal(ledger.pools[0].players.find(({ role }) => role === 'Top')?.player, 'Tidewall');
    assert.deepEqual(ledger.banPressure.find(({ champion, teamName }) => champion === 'Vi' && teamName === 'Granite Foxes')?.games, [1, 2, 3]);
    assert.ok(ledger.banTargets.length > 0);
    const request = { ...example.selection, edit: example.edit, plans: example.plans };
    const originalRequest = readComparison({ ...example.selection, plans: example.plans });
    const original = compareFromInput(originalRequest, blind);
    assert.ok('ledger' in original);
    assert.equal(original.edit, undefined);
    assert.deepEqual(original.plans.map(({ before }) => before.available), [true, false]);
    assert.deepEqual(original.targetSides, { blue: 'Harbor Owls', red: 'Granite Foxes' });
    assert.ok(!('opponentFirstPick' in original), 'map side is reported without a first-pick claim');
    assert.ok(original.repairs.length > 0);
    const duplicateRoles = structuredClone(originalRequest);
    duplicateRoles.plans[0].slots[1].role = duplicateRoles.plans[0].slots[0].role;
    assert.throws(() => compareFromInput(duplicateRoles, blind), /distinct players, roles, and champions/);
    const edited = compareFromInput(request, blind);
    assert.ok('ledger' in edited);
    assert.deepEqual(edited.plans.map(({ originalAvailable, before }) => [originalAvailable, before.available]), [[true, false], [false, true]]);
    assert.ok(edited.ledger.locked.some((lock) => lock.champion === 'Fiora' && lock.edited));
    assert.ok(!edited.ledger.locked.some((lock) => lock.champion === "K'Sante"));
    const recorded = await loadWorkspace(example.selection, false, directory);
    assert.deepEqual(recorded.series.games.map(({ gameNumber }) => gameNumber), [1, 2, 3, 4]);
    const replay = compareFromInput(request, recorded);
    assert.ok('actions' in replay);
    assert.equal(replay.actions.length, 20);
    const originalReplay = compareFromInput(originalRequest, recorded);
    assert.ok('actions' in originalReplay);
    assert.equal(originalReplay.actionsChecked, 20);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('recorded series take their length from the feed format', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fearless-format-test-'));
  try {
    writeDemoLeague(directory, { includeRegularSeason: true });
    const series = listSeries(directory);
    const bo3 = series.find(({ id, sessions }) => id.startsWith('DEMO-RS') && sessions[0].targets.includes(3))!;
    const lastOfThree = await loadWorkspace({ seriesId: bo3.id, session: 1, teamId: bo3.sessions[0].teams[0].id, targetGame: 3 }, true, directory);
    assert.equal(lastOfThree.ledgerOptions?.bestOf, 3);
    assert.equal(ledgerFromInput(lastOfThree).gamesAfterTarget, 0, 'Game 3 of a best of 3 locks nothing for later');
    const final = { seriesId: 'DEMO-FINAL', session: 1, teamId: 'T-OWL' };
    const game4 = await loadWorkspace({ ...final, targetGame: 4 }, true, directory);
    assert.equal(ledgerFromInput(game4).gamesAfterTarget, 1);
    const game5 = await loadWorkspace({ ...final, targetGame: 5 }, true, directory);
    assert.equal(game5.ledgerOptions?.bestOf, 5);
    assert.equal(ledgerFromInput(game5).gamesAfterTarget, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('archived scouting shows counted and excluded games without using the selected series', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fearless-scouting-test-'));
  try {
    writeDemoLeague(directory, { includeRegularSeason: true });
    const { sessions } = await importDraftArchive(directory);
    const final = sessions.find(({ seriesId }) => seriesId === 'DEMO-FINAL')!;
    const sample = sessions.find((series) => series.seriesId.startsWith('DEMO-RS') &&
      series.games[0]?.teams.some(({ id }) => id === 'T-FOX'))!;
    sample.games[0].sideCheck = 'conflict';
    const report = scoutLeague(sessions, { before: final.startedAt, seriesId: final.seriesId, opponentId: 'T-FOX' });
    assert.ok(report.opponent.early.games > report.opponent.late.games);
    assert.ok(report.baseline.late.games > report.opponent.late.games);
    assert.ok(report.games.every((game) => game.seriesId !== final.seriesId));
    assert.ok(report.games.find((game) => game.seriesId === sample.seriesId && game.gameNumber === 1)
      ?.reasons.includes('feed and metadata sides disagree'));
    assert.equal(report.opponent.early.firstPhase.total, report.opponent.early.games * 3);
    assert.equal(report.opponent.early.secondPhase.total, report.opponent.early.games * 2);

    const recall = evaluateRecall(sessions);
    assert.ok(recall.heldOutGames >= Math.ceil(recall.candidateGames * 0.2));
    assert.equal(recall.comfort.picks, recall.heldOutGames * 10);
    assert.equal(recall.difference, (recall.comfort.hits - recall.league.hits) / recall.comfort.picks);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
