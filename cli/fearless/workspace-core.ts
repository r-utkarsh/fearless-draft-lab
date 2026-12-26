import { compareScenarios } from './analysis.ts';
import { UsageError } from './args.ts';
import { validateChampionInputs, type ChampionCatalog } from './champions.ts';
import { draftRecoveryNotes } from './draft-recovery.ts';
import { playerKey, type PlayerHistory } from './history.ts';
import { buildLedger, type Ledger, type LedgerOptions } from './ledger.ts';
import { describeConflict } from './report.ts';
import { applyEdit, replaySeries } from './rules.ts';
import type { MetaTeam, SeriesDrafts } from './types.ts';
import type { CompareRequest, DraftSetup, PlanComparison, PlanRequest, RecordedComparison, Selection } from './workspace-types.ts';

export interface WorkspaceInput {
  series: SeriesDrafts;
  planTeam: MetaTeam;
  opponent: MetaTeam;
  targetGame: number;
  blind: boolean;
  planHistories: PlayerHistory[];
  opponentHistories: PlayerHistory[];
  catalog: ChampionCatalog;
  targetSides?: MetaTeam[];
  patch?: string;
  historyCutoff?: string;
  reference?: { matched: number; compared: number };
  ledgerOptions?: LedgerOptions;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new UsageError('Expected a JSON object.');
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
    throw new UsageError(label + ' must contain 1–100 characters.');
  }
  return value.trim();
}

function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new UsageError(label + ' must be between ' + min + ' and ' + max + '.');
  }
  return value;
}

export function readSelection(value: unknown, firstTarget = 2): Selection {
  const { seriesId, session, teamId, targetGame } = record(value);
  if (typeof seriesId !== 'string' || !/^[a-zA-Z0-9-]{1,40}$/.test(seriesId)) throw new UsageError('Choose a valid series.');
  if (typeof teamId !== 'string' || !/^[a-zA-Z0-9-]{1,40}$/.test(teamId)) throw new UsageError('Choose a valid team.');
  return {
    seriesId, teamId,
    session: integer(session, 1, 1000, 'Session'),
    targetGame: integer(targetGame, firstTarget, 20, 'Target game'),
  };
}

export function readPlanRequest(value: unknown, firstTarget = 2): PlanRequest {
  const body = record(value);
  const selection = readSelection(body, firstTarget);
  if (!Array.isArray(body.plans) || body.plans.length < 2 || body.plans.length > 6) {
    throw new UsageError('Enter two to six plans.');
  }
  const plans = body.plans.map((item: unknown, index: number) => {
    const plan = record(item);
    const id = String.fromCharCode(65 + index);
    if (!Array.isArray(plan.slots) || plan.slots.length < 2 || plan.slots.length > 3) {
      throw new UsageError('Plan ' + id + ' needs two or three champion assignments.');
    }
    const slots = plan.slots.map((item: unknown) => {
      const slot = record(item);
      const role = requiredText(slot.role, 'Role');
      if (!['Top', 'Jungle', 'Mid', 'Bot', 'Support'].includes(role)) throw new UsageError('Choose a valid role.');
      return { player: requiredText(slot.player, 'Player'), role, champion: requiredText(slot.champion, 'Champion') };
    });
    return { id, label: requiredText(plan.label, 'Plan ' + id + ' name'), slots };
  });
  return { ...selection, plans };
}

export function readComparison(value: unknown, firstTarget = 2): CompareRequest {
  const body = record(value);
  const request = readPlanRequest(body, firstTarget);
  if (body.edit === undefined) return request;
  const edit = record(body.edit);
  return {
    ...request,
    edit: {
      gameNumber: integer(edit.gameNumber, 1, request.targetGame - 1, 'Edited game'),
      slot: integer(edit.slot, 1, 20, 'Edited slot'),
      champion: requiredText(edit.champion, 'Replacement champion'),
    },
  };
}

export function setupFromInput(input: WorkspaceInput): DraftSetup {
  const replay = replaySeries(input.series.games);
  if (!replay.legal && replay.conflict) throw new UsageError('The earlier draft is illegal. ' + describeConflict(replay.conflict));
  return {
    team: input.planTeam.name, opponent: input.opponent.name,
    patch: input.patch ?? input.series.games[0]?.patch,
    champions: [...new Set(input.catalog.byKey.values())].sort((a, b) => a.localeCompare(b)),
    championCatalog: input.catalog.kind,
    players: input.planHistories.map((player) => player.player).sort(),
    picks: input.series.games.filter((game) => game.gameNumber < input.targetGame).flatMap((game) => game.actions
      .filter((action) => action.kind === 'pick')
      .map(({ slot, champion, teamName, player }) => ({ gameNumber: game.gameNumber, slot, champion, teamName, player }))),
  };
}

/** The series ledger for the input's target game, from earlier games and pre-series history only. */
export function ledgerFromInput(input: WorkspaceInput, options: LedgerOptions = {}): Ledger {
  return buildLedger({
    games: input.series.games.filter((game) => game.gameNumber < input.targetGame),
    targetGame: input.targetGame,
    planTeam: input.planTeam,
    opponent: input.opponent,
    planHistories: input.planHistories,
    opponentHistories: input.opponentHistories,
    patch: input.patch ?? input.series.games.find((game) => game.patch)?.patch,
  }, { ...input.ledgerOptions, ...options });
}

function mapSides(teams: MetaTeam[] | undefined): { blue: string; red: string } | undefined {
  const blue = teams?.find((team) => team.side === 'blue');
  const red = teams?.find((team) => team.side === 'red');
  return blue && red ? { blue: blue.name, red: red.name } : undefined;
}

export function compareFromInput(request: CompareRequest, input: WorkspaceInput): PlanComparison | RecordedComparison {
  const { blind } = input;
  const history = (name: string) => input.planHistories.find((player) => playerKey(player.player) === playerKey(name));
  const checked = validateChampionInputs({ ...input.catalog, source: input.catalog.kind === 'patch-list' ? 'local patch list' : 'GRID' }, request.plans, request.edit);
  if (checked.errors.length) throw new UsageError(checked.errors.join(' '));
  for (const plan of checked.plans) {
    const players = plan.slots.map((slot) => {
      const player = history(slot.player);
      if (!player) throw new UsageError('Plan ' + plan.id + ': ' + slot.player + ' is not on the selected ' + input.planTeam.name + ' roster.');
      return player.playerId;
    });
    if (new Set(players).size !== players.length || new Set(plan.slots.map((slot) => slot.champion)).size !== plan.slots.length || new Set(plan.slots.map((slot) => slot.role)).size !== plan.slots.length) {
      throw new UsageError('Plan ' + plan.id + ' needs distinct players, roles, and champions.');
    }
  }

  const result = compareScenarios({
    series: input.series, planTeamId: input.planTeam.id, targetGame: input.targetGame,
    blind, plans: checked.plans, edit: checked.edit, history, opponentHistories: input.opponentHistories,
  });
  if (result.editError) throw new UsageError(result.editError);
  const { edited, editInfo, historical } = result;
  const scenario = edited ?? historical;
  if (!scenario || !historical || (request.edit && !editInfo)) throw new UsageError('The plans could not be evaluated for this series.');
  if (!scenario.replay.legal) {
    const message = edited ? 'This edit makes the earlier draft illegal.' : 'The earlier draft is illegal.';
    throw new UsageError(message + (scenario.replay.conflict ? ' ' + describeConflict(scenario.replay.conflict) : ''));
  }
  const reference = input.reference && { matched: input.reference.matched, compared: input.reference.compared };

  if (blind) {
    const games = editInfo ? applyEdit(result.earlierGames, editInfo.edit).games : result.earlierGames;
    const ledger = ledgerFromInput({ ...input, series: { ...input.series, games } });
    return {
      ledger,
      edit: editInfo && { originalChampion: editInfo.original.champion, locks: editInfo.locked, freed: editInfo.freed.map((source) => source.champion) },
      earlierActionsChecked: scenario.replay.actionsChecked,
      targetSides: mapSides(input.targetSides),
      reference,
      plans: scenario.before.map((before, i) => ({
        before, originalAvailable: historical.before[i].available, evidence: result.denialEvidence.get(before.plan.id) ?? [],
      })),
      repairs: scenario.repairs.map(({ before, evidence, candidate, sourcePlanId }) => ({
        before, evidence, planId: sourcePlanId, player: candidate.replacement.player,
        freedByEdit: candidate.freedByEdit, priorCount: candidate.priorCount, priorGames: candidate.priorGames,
      })),
    };
  }

  const replay = scenario.responseReplay;
  const target = result.targetGame;
  if (!replay || !target) throw new UsageError(result.responseUnavailable ?? 'The recorded draft is unavailable.');
  return {
    actions: target.actions.map(({ slot, metaSide, teamName, kind, champion, player, source }) => ({
      slot, metaSide: target.sideCheck === 'agree' ? metaSide : undefined, teamName, kind, champion, player, source,
    })),
    draftNotes: draftRecoveryNotes(target),
    actionsChecked: replay.validActions.length,
    firstConflictSlot: replay.conflict?.action.slot,
    freedBanSlots: replay.freedBans.map((action) => action.slot),
    plans: scenario.response,
    repairs: scenario.repairs.flatMap(({ response }) => response ? [response] : []),
    reference,
  };
}
