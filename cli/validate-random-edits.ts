import { readFile, writeFile } from 'node:fs/promises';
import { readDraftArchive } from './fearless/draft-archive.ts';
import { loadGames, loadRosters, resolveDataDir } from './fearless/grid-source.ts';
import { buildPlayerHistories } from './fearless/history.ts';
import { evaluateAgainstResponse, evaluateBeforeDraft, type Plan } from './fearless/plans.ts';
import { applyEdit, championKey, replaySeries, type PickEdit } from './fearless/rules.ts';

interface FrozenCase {
  seriesId: string;
  planningTeam: string;
  plans: Plan[];
  targetedEdit?: PickEdit;
}

function counts() {
  return { draws: 0, availabilityChanged: 0, realizedOwnPick: 0, openPlanRemoved: 0 };
}

try {
  const path = process.argv[2] ?? 'local-data/validation/random-edit-cases.json';
  const cases = JSON.parse(await readFile(path, 'utf8')) as FrozenCase[];
  if (!Array.isArray(cases) || !cases.length) throw new Error('Supply at least one frozen case.');
  const { sessions } = await readDraftArchive();
  const dir = resolveDataDir();
  const games = loadGames(dir);
  const rosters = loadRosters(dir);
  const results = cases.map((frozen) => {
    const series = sessions.find((candidate) => candidate.seriesId === frozen.seriesId && candidate.session === 1);
    const earlier = [1, 2].map((number) => series?.games.find((game) => game.gameNumber === number));
    const recorded = series?.games.find((game) => game.gameNumber === 3);
    if (!series || !recorded || recorded.status === 'unresolved' || earlier.some((game) => !game || game.status === 'unresolved')) {
      throw new Error('Missing resolved Games 1–3 for ' + frozen.seriesId + '.');
    }
    const prefix = earlier.filter((game) => game !== undefined);
    const team = prefix[0].teams.find(({ name }) => name === frozen.planningTeam);
    const baseline = replaySeries(prefix);
    if (!team || !baseline.legal) throw new Error('The planning team or original draft is invalid for ' + frozen.seriesId + '.');
    const priorPicks = prefix.flatMap((game) => game.actions
      .filter((pick) => pick.kind === 'pick' && pick.teamId === team.id && pick.player && pick.playerId)
      .map((pick) => ({ ...pick, gameNumber: game.gameNumber })));
    const players = [...new Map(priorPicks.map((pick) => [pick.playerId!, { playerId: pick.playerId!, player: pick.player!, teamId: team.id }])).values()];
    const histories = buildPlayerHistories(rosters, games, { before: series.startedAt, players });
    const legal = priorPicks.flatMap((pick) => {
      const history = histories.get(pick.playerId!);
      return [...(history?.champions.values() ?? [])]
        .filter(({ champion, count }) => count >= 2 && championKey(champion) !== championKey(pick.champion))
        .map(({ champion }) => ({ gameNumber: pick.gameNumber, slot: pick.slot, champion }))
        .map((edit) => ({ edit, replay: replaySeries(applyEdit(prefix, edit).games), playerId: pick.playerId }))
        .filter(({ replay }) => replay.legal);
    });
    if (!legal.length) throw new Error('No legal random edits for ' + frozen.seriesId + '.');

    const original = frozen.plans.map((plan) => ({
      available: evaluateBeforeDraft(plan, baseline.lockouts, () => undefined).available,
      response: evaluateAgainstResponse(plan, team.id, baseline.lockouts, recorded),
    }));
    const score = ({ edit, replay }: (typeof legal)[number]) => {
      const blocked = original.filter(({ available, response }) => available &&
        !evaluateBeforeDraft(response.plan, replay.lockouts, () => undefined).available);
      const availabilityChanged = original.some(({ available, response }) => available !==
        evaluateBeforeDraft(response.plan, replay.lockouts, () => undefined).available);
      const recordedAction = recorded.actions.find((action) => championKey(action.champion) === championKey(edit.champion));
      return {
        availabilityChanged,
        realizedOwnPick: blocked.length > 0 && recordedAction?.kind === 'pick' && recordedAction.teamId === team.id,
        openPlanRemoved: !recordedAction && blocked.some(({ response }) => response.verdict === 'not-denied' && response.assignment !== 'unknown'),
      };
    };
    const tally = (edits: typeof legal) => {
      const count = counts();
      for (const candidate of edits) {
        count.draws++;
        const outcome = score(candidate);
        count.availabilityChanged += Number(outcome.availabilityChanged);
        count.realizedOwnPick += Number(outcome.realizedOwnPick);
        count.openPlanRemoved += Number(outcome.openPlanRemoved);
      }
      return count;
    };
    const targeted = frozen.targetedEdit && legal.find(({ edit }) =>
      edit.gameNumber === frozen.targetedEdit!.gameNumber && edit.slot === frozen.targetedEdit!.slot &&
      championKey(edit.champion) === championKey(frozen.targetedEdit!.champion));
    if (frozen.targetedEdit && !targeted) throw new Error('The frozen targeted edit is outside the legal sampling frame for ' + frozen.seriesId + '.');
    return {
      seriesId: frozen.seriesId, random: tally(legal),
      samePlayerRandom: targeted ? tally(legal.filter(({ playerId }) => playerId === targeted.playerId)) : undefined,
      targeted: targeted && score(targeted),
    };
  });
  const matched = results.filter(({ targeted }) => targeted);
  if (!matched.length) throw new Error('Provide at least one matched case with a legal targeted edit.');
  function average(field: 'random' | 'samePlayerRandom', subset: typeof results) {
    return {
      cases: subset.length,
      legalPairs: subset.reduce((sum, entry) => sum + entry[field]!.draws, 0),
      ...Object.fromEntries((['availabilityChanged', 'realizedOwnPick', 'openPlanRemoved'] as const)
        .map((key) => [key, subset.reduce((sum, entry) => sum + entry[field]![key] / entry[field]!.draws, 0) / subset.length])),
    };
  }
  const report = {
    protocol: 'Exact uniform draw among legal own-team slot × same-player champion pairs in each frozen case. At least two pre-series uses. Cases weighted equally.',
    allCases: average('random', results),
    matched: average('random', matched),
    matchedSamePlayer: average('samePlayerRandom', matched),
    targeted: { cases: matched.length, availabilityChanged: matched.filter(({ targeted }) => targeted?.availabilityChanged).length,
      realizedOwnPick: matched.filter(({ targeted }) => targeted?.realizedOwnPick).length,
      openPlanRemoved: matched.filter(({ targeted }) => targeted?.openPlanRemoved).length },
    cases: results,
  };
  await writeFile('local-data/validation/random-edit-baseline.json', JSON.stringify(report, null, 2) + '\n');
  console.log('Wrote local-data/validation/random-edit-baseline.json.');
  console.log(JSON.stringify({ allCases: report.allCases, matched: report.matched, matchedSamePlayer: report.matchedSamePlayer, targeted: report.targeted }));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
