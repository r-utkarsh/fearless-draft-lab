import { checkPrerequisites } from './parse.ts';
import type { PlayerHistory } from './history.ts';
import {
  collectChampionEvidence,
  collectDenialEvidence,
  evaluateAgainstResponse,
  evaluateBeforeDraft,
  suggestRepairs,
  type BeforeDraftEvaluation,
  type DenialEvidence,
  type HistoryLookup,
  type Plan,
  type RepairCandidate,
  type ResponseEvaluation,
} from './plans.ts';
import {
  applyEdit,
  diffLockouts,
  EditError,
  replayGame,
  replaySeries,
  type GameReplay,
  type LockSource,
  type PickEdit,
  type ReplayResult,
} from './rules.ts';
import type { DraftAction, GameDraft, Issue, SeriesDrafts } from './types.ts';

export interface RepairResult {
  sourcePlanId: string;
  candidate: RepairCandidate;
  before: BeforeDraftEvaluation;
  response?: ResponseEvaluation;
  /** Possible-denial evidence for the replacement champion (earlier games and pre-series history only). */
  evidence: DenialEvidence;
}

export interface ScenarioResult {
  name: 'historical' | 'edited';
  replay: ReplayResult;
  before: BeforeDraftEvaluation[];
  responseReplay?: GameReplay;
  response: ResponseEvaluation[];
  repairs: RepairResult[];
}

export interface EditInfo {
  edit: PickEdit;
  original: DraftAction;
  edited: DraftAction;
  locked: LockSource[];
  freed: LockSource[];
}

export interface CompareInput {
  series: SeriesDrafts;
  planTeamId: string;
  targetGame: number;
  plans: Plan[];
  edit?: PickEdit;
  history: HistoryLookup;
  opponentHistories: PlayerHistory[];
  /** When true, the target game's draft is not read (pre-registration mode). */
  blind: boolean;
}

export interface CompareResult {
  prerequisiteIssues: Issue[];
  earlierGames: GameDraft[];
  targetGame?: GameDraft;
  responseUnavailable?: string;
  historical?: ScenarioResult;
  edited?: ScenarioResult;
  editInfo?: EditInfo;
  editError?: string;
  denialEvidence: Map<string, DenialEvidence[]>;
}

/**
 * Runs the historical scenario and, if an edit is given, the single-edit scenario. Games before the
 * target must pass the prerequisite gate, otherwise no Game N evaluation is produced.
 */
export function compareScenarios(input: CompareInput): CompareResult {
  const { series, planTeamId, targetGame, plans, edit } = input;
  const prerequisiteIssues = checkPrerequisites(series, targetGame);
  const earlierGames = series.games.filter((g) => g.gameNumber < targetGame);
  const result: CompareResult = { prerequisiteIssues, earlierGames, denialEvidence: new Map() };
  if (prerequisiteIssues.length > 0) return result;

  let response: GameDraft | undefined;
  if (input.blind) {
    result.responseUnavailable = `blind mode: the Game ${targetGame} draft was not read`;
  } else {
    const target = series.games.find((g) => g.gameNumber === targetGame);
    if (!target) result.responseUnavailable = `series has no Game ${targetGame}`;
    else if (target.status === 'unresolved') result.responseUnavailable = `Game ${targetGame} draft is unresolved: ${target.issues.filter((i) => i.severity === 'error').map((i) => i.code).join(', ')}`;
    else response = target;
    result.targetGame = target;
  }

  for (const plan of plans) {
    result.denialEvidence.set(plan.id, collectDenialEvidence(plan, planTeamId, earlierGames, input.opponentHistories));
  }

  result.historical = runScenario('historical', earlierGames, input, response, []);

  if (edit) {
    try {
      const applied = applyEdit(earlierGames, edit);
      const editedReplay = replaySeries(applied.games);
      const incomplete = earlierGames.find((game) => game.gameNumber >= edit.gameNumber && game.missingBans?.some(({ confirmedEmpty }) => !confirmedEmpty));
      if (editedReplay.legal && incomplete) {
        throw new EditError(`Game ${incomplete.gameNumber} has unrecorded bans, so the replacement champion's legality cannot be verified. Compare without an edit or supply a verified draft reference.`);
      }
      const diff = diffLockouts(result.historical.replay.lockouts, editedReplay.lockouts);
      result.editInfo = { edit, original: applied.original, edited: applied.edited, ...diff };
      result.edited = runScenario('edited', applied.games, input, response, [applied.original.champion]);
    } catch (e) {
      if (e instanceof EditError) result.editError = e.message;
      else throw e;
    }
  }
  return result;
}

function runScenario(
  name: ScenarioResult['name'],
  games: GameDraft[],
  input: CompareInput,
  response: GameDraft | undefined,
  freedChampions: string[],
): ScenarioResult {
  const replay = replaySeries(games);
  if (!replay.legal) return { name, replay, before: [], response: [], repairs: [] };
  const lockouts = replay.lockouts;
  const before = input.plans.map((p) => evaluateBeforeDraft(p, lockouts, input.history));
  const responseReplay = response ? replayGame(response, lockouts) : undefined;
  const responseEvals = response ? input.plans.map((p) => evaluateAgainstResponse(p, input.planTeamId, lockouts, response)) : [];
  const repairs: RepairResult[] = [];
  if (name === 'edited' || !input.edit) {
    for (const evaluation of before.filter((b) => !b.available)) {
      for (const candidate of suggestRepairs(evaluation, lockouts, input.history, { freedChampions })) {
        repairs.push({
          sourcePlanId: evaluation.plan.id,
          candidate,
          before: evaluateBeforeDraft(candidate.plan, lockouts, input.history),
          response: response ? evaluateAgainstResponse(candidate.plan, input.planTeamId, lockouts, response) : undefined,
          evidence: collectChampionEvidence(candidate.replacement.champion, input.planTeamId, games, input.opponentHistories),
        });
      }
    }
  }
  return { name, replay, before, responseReplay, response: responseEvals, repairs };
}
