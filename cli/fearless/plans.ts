import { championCount, playerKey, type PlayerHistory } from './history.ts';
import { championKey, replayGame, type Conflict, type LockSource } from './rules.ts';
import type { DraftAction, GameDraft } from './types.ts';

export interface PlanSlot {
  player: string;
  /** Coach-stated role. GRID rosters carry no role column, so role fit is not verified here. */
  role: string;
  champion: string;
}

export interface Plan {
  id: string;
  label: string;
  slots: PlanSlot[];
}

export type HistoryLookup = (player: string) => PlayerHistory | undefined;

export interface SlotAvailability {
  slot: PlanSlot;
  available: boolean;
  lockedBy?: LockSource;
  priorCount: number;
  priorGames: number;
}

export interface BeforeDraftEvaluation {
  plan: Plan;
  available: boolean;
  slots: SlotAvailability[];
}

/** Evaluation 1: is every required champion still available after the earlier-game lockouts? */
export function evaluateBeforeDraft(plan: Plan, lockouts: Map<string, LockSource>, history: HistoryLookup): BeforeDraftEvaluation {
  const slots = plan.slots.map((slot) => {
    const h = history(slot.player);
    const lockedBy = lockouts.get(championKey(slot.champion));
    return { slot, available: !lockedBy, lockedBy, priorCount: championCount(h, slot.champion), priorGames: h?.games ?? 0 };
  });
  return { plan, available: slots.every((s) => s.available), slots };
}

export type ResponseOutcome =
  | 'secured'
  | 'picked-by-plan-team-other-player'
  | 'picked-by-plan-team-player-unknown'
  | 'denied-by-plan-team-ban'
  | 'denied-by-opponent-ban'
  | 'denied-by-opponent-pick'
  | 'untouched'
  | 'undetermined';

export interface ResponseFinding {
  slot: PlanSlot;
  outcome: ResponseOutcome;
  /** The action in the legal part of the response that decides the outcome. */
  action?: DraftAction;
  /** When undetermined: the later historical action touching this champion (reference only). */
  referenceAction?: DraftAction;
  /** An unrecorded ban could have touched this otherwise unseen champion. */
  unrecordedBan?: true;
}

export type ResponseVerdict = 'blocked-before-draft' | 'denied' | 'assignment-mismatch' | 'not-denied' | 'undetermined';

/**
 * Player-assignment check, separate from team-level availability:
 * - `mismatch`: the plan team picked a plan champion, but rosters show another player on it (confirmed).
 * - `unknown`: the plan team picked a plan champion, but rosters do not identify the player.
 * - `confirmed`: every plan champion the plan team picked was played by the planned player.
 * - `not-applicable`: the plan team picked none of the plan champions in the legal part of the response.
 */
export type AssignmentStatus = 'confirmed' | 'mismatch' | 'unknown' | 'not-applicable';

export interface ResponseEvaluation {
  plan: Plan;
  verdict: ResponseVerdict;
  assignment: AssignmentStatus;
  replayValid: boolean;
  conflict?: Conflict;
  findings: ResponseFinding[];
}

/**
 * Evaluation 2: against a stated Game N response (normally the historical Game N draft), which
 * explicit actions deny the plan? The response is replayed under the scenario's lockouts. If it
 * becomes illegal, actions from the first conflict onwards are reported as reference evidence only.
 */
export function evaluateAgainstResponse(
  plan: Plan,
  planTeamId: string,
  lockouts: Map<string, LockSource>,
  response: GameDraft,
): ResponseEvaluation {
  const replay = replayGame(response, lockouts);
  const before = evaluateBeforeDraft(plan, lockouts, () => undefined);
  const unrecordedBans = response.missingBans?.some(({ confirmedEmpty }) => !confirmedEmpty);
  const findings: ResponseFinding[] = plan.slots.map((slot) => {
    const key = championKey(slot.champion);
    const action = replay.validActions.find((a) => championKey(a.champion) === key);
    if (action) return { slot, outcome: classify(action, slot, planTeamId), action };
    const referenceAction = replay.referenceActions.find((a) => championKey(a.champion) === key);
    if (referenceAction) return { slot, outcome: 'undetermined', referenceAction };
    if (replay.valid && unrecordedBans) return { slot, outcome: 'undetermined', unrecordedBan: true };
    return { slot, outcome: replay.valid ? 'untouched' : 'undetermined' };
  });

  const has = (o: ResponseOutcome) => findings.some((f) => f.outcome === o);
  let assignment: AssignmentStatus;
  if (has('picked-by-plan-team-other-player')) assignment = 'mismatch';
  else if (has('picked-by-plan-team-player-unknown')) assignment = 'unknown';
  else if (has('secured')) assignment = 'confirmed';
  else assignment = 'not-applicable';

  let verdict: ResponseVerdict;
  if (!before.available) verdict = 'blocked-before-draft';
  else if (findings.some((f) => f.outcome.startsWith('denied'))) verdict = 'denied';
  else if (assignment === 'mismatch') verdict = 'assignment-mismatch';
  else if (has('undetermined')) verdict = 'undetermined';
  else verdict = 'not-denied';
  return { plan, verdict, assignment, replayValid: replay.valid, conflict: replay.conflict, findings };
}

function classify(action: DraftAction, slot: PlanSlot, planTeamId: string): ResponseOutcome {
  const own = action.teamId === planTeamId;
  if (action.kind === 'ban') return own ? 'denied-by-plan-team-ban' : 'denied-by-opponent-ban';
  if (!own) return 'denied-by-opponent-pick';
  if (!action.player) return 'picked-by-plan-team-player-unknown';
  if (playerKey(action.player) !== playerKey(slot.player)) return 'picked-by-plan-team-other-player';
  return 'secured';
}

export interface OpponentUsage {
  player: string;
  count: number;
  games: number;
}

export interface DenialEvidence {
  champion: string;
  earlierBans: { gameNumber: number; slot: number; teamName: string; byOpponent: boolean }[];
  /** Opponent players with at least one prior game on the champion (familiarity, not pick likelihood). */
  opponentPriorUsage: OpponentUsage[];
  /** Opponent players with prior history (games > 0) but zero observed games on the champion. */
  opponentZeroUsage: OpponentUsage[];
  /** Opponent players with no finished, valid game before the series cutoff: usage is unknown, not zero. */
  opponentMissingHistory: string[];
}

/**
 * Possible-denial evidence for one champion: its earlier bans in this series (an earlier ban does not
 * lock it) and the opponent players' prior usage. Callers must pass only games before the target game
 * and histories built with the pre-series cutoff.
 */
export function collectChampionEvidence(
  champion: string,
  planTeamId: string,
  earlierGames: GameDraft[],
  opponentHistories: PlayerHistory[],
): DenialEvidence {
  const key = championKey(champion);
  const earlierBans = earlierGames.flatMap((g) =>
    g.actions
      .filter((a) => a.kind === 'ban' && championKey(a.champion) === key)
      .map((a) => ({ gameNumber: g.gameNumber, slot: a.slot, teamName: a.teamName, byOpponent: a.teamId !== planTeamId })),
  );
  const withHistory = opponentHistories.filter((h) => h.games > 0);
  const usage = withHistory.map((h) => ({ player: h.player, count: championCount(h, champion), games: h.games }));
  return {
    champion,
    earlierBans,
    opponentPriorUsage: usage.filter((u) => u.count > 0).sort((a, b) => b.count - a.count),
    opponentZeroUsage: usage.filter((u) => u.count === 0),
    opponentMissingHistory: opponentHistories.filter((h) => h.games === 0).map((h) => h.player),
  };
}

/**
 * Possible-denial evidence: earlier bans of a plan champion in this series and prior opponent usage.
 * This is evidence that the opponent could deny the plan, not an action that denies it.
 */
export function collectDenialEvidence(
  plan: Plan,
  planTeamId: string,
  earlierGames: GameDraft[],
  opponentHistories: PlayerHistory[],
): DenialEvidence[] {
  return plan.slots.map((slot) => collectChampionEvidence(slot.champion, planTeamId, earlierGames, opponentHistories));
}

export interface RepairCandidate {
  plan: Plan;
  replaces: PlanSlot;
  replacement: PlanSlot;
  priorCount: number;
  priorGames: number;
  freedByEdit: boolean;
}

/**
 * Manual repair candidates for a blocked plan: for each blocked slot, the same player's prior
 * champions that are available in the scenario and not already in the plan. A champion freed by the
 * edit is always listed when the player has prior games on it.
 */
export function suggestRepairs(
  evaluation: BeforeDraftEvaluation,
  lockouts: Map<string, LockSource>,
  history: HistoryLookup,
  options: { freedChampions?: string[]; perSlot?: number } = {},
): RepairCandidate[] {
  const perSlot = options.perSlot ?? 3;
  const freed = new Set((options.freedChampions ?? []).map(championKey));
  const inPlan = new Set(evaluation.plan.slots.map((s) => championKey(s.champion)));
  const result: RepairCandidate[] = [];
  for (const s of evaluation.slots.filter((x) => !x.available)) {
    const h = history(s.slot.player);
    if (!h) continue;
    const candidates = [...h.champions.entries()]
      .filter(([k]) => !lockouts.has(k) && !inPlan.has(k))
      .map(([k, c]) => ({ ...c, freedByEdit: freed.has(k) }))
      .sort((a, b) => b.count - a.count || a.champion.localeCompare(b.champion));
    const picked = candidates.slice(0, perSlot);
    for (const f of candidates.filter((o) => o.freedByEdit && !picked.includes(o))) picked.push(f);
    picked.forEach((c, i) => {
      const replacement: PlanSlot = { ...s.slot, champion: c.champion };
      result.push({
        plan: {
          id: `${evaluation.plan.id}-r${result.length + 1}`,
          label: `${evaluation.plan.label} (repair ${i + 1}: ${s.slot.player} ${c.champion})`,
          slots: evaluation.plan.slots.map((x) => (x === s.slot ? replacement : x)),
        },
        replaces: s.slot,
        replacement,
        priorCount: c.count,
        priorGames: h.games,
        freedByEdit: c.freedByEdit,
      });
    });
  }
  return result;
}
