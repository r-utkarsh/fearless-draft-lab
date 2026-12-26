import type { CompareResult, RepairResult, ScenarioResult } from './analysis.ts';
import type { ChampionCatalog } from './champions.ts';
import { topChampions, type PlayerHistory } from './history.ts';
import type { BeforeDraftEvaluation, DenialEvidence, ResponseEvaluation, ResponseFinding } from './plans.ts';
import type { ReferenceComparison } from './reference.ts';
import { championKey, type Conflict, type LockSource } from './rules.ts';
import type { DraftAction, GameDraft, Issue, MetaTeam, SeriesDrafts, Side } from './types.ts';

export interface ReportContext {
  seriesId: string;
  event?: string;
  stage?: string;
  planTeam: MetaTeam;
  opponent: MetaTeam;
  targetGame: number;
  blind: boolean;
  referenceFile?: string;
  reference?: ReferenceComparison;
  /** Target-game sides from metadata only (shown in blind mode on purpose; no target feed data). */
  targetSides?: { id: string; name: string; side?: Side }[];
  champions?: ChampionCatalog;
  championNote?: string;
  normalizedChampions?: string[];
  /** Blind mode: the verified boundary after which the feed was not read. */
  feedStoppedAfter?: string;
}

const RULE = '-'.repeat(78);
const heading = (n: number, title: string) => `\n${n}. ${title}\n${RULE}`;
/** Side label of an action; `side?` when the feed and metadata disagree (never silently picks one). */
const side = (a: DraftAction) => {
  if (a.feedSide !== undefined && a.metaSide !== undefined && a.feedSide !== a.metaSide) return 'side?';
  return a.metaSide ?? a.feedSide ?? '?';
};

export function describeAction(a: DraftAction): string {
  const who = a.player ? ` (${a.player})` : '';
  const edited = a.edited ? ` [EDITED, was ${a.edited.originalChampion}]` : '';
  return `slot ${a.slot} ${a.teamName} ${side(a)} ${a.kind} ${a.champion}${who}${edited}`;
}

export function describeLock(l: LockSource): string {
  const who = l.player ? ` (${l.player})` : '';
  return `G${l.gameNumber} slot ${l.slot} ${l.teamName} pick${who}${l.edited ? ' [EDITED]' : ''}`;
}

export function describeConflict(c: Conflict): string {
  const why = c.reason === 'fearless-locked'
    ? `${c.action.champion} is locked by ${c.lockedBy ? describeLock(c.lockedBy) : 'an earlier pick'}`
    : `${c.action.champion} was already used at slot ${c.earlierAction?.slot} of this game`;
  return `G${c.gameNumber} ${describeAction(c.action)}: ${why}`;
}

function issueLines(issues: Issue[], indent = '    '): string[] {
  return issues.map((i) => `${indent}${i.severity === 'error' ? 'ERROR' : 'warn '} [${i.code}] ${i.message}`);
}

function gameValidationLine(g: GameDraft): string {
  const blue = g.teams.find((t) => t.side === 'blue')?.name ?? '?';
  const red = g.teams.find((t) => t.side === 'red')?.name ?? '?';
  const picks = g.actions.filter((a) => a.kind === 'pick').length;
  const sides = g.sideCheck === 'conflict'
    ? 'sides INCONCLUSIVE (feed and metadata disagree; side assignments withheld)'
    : `blue=${blue}  red=${red}`;
  const sideNote = g.sideCheck === 'agree' ? 'feed sides match metadata' : g.sideCheck === 'conflict' ? 'side-dependent claims withheld' : 'sides not checked';
  return `  G${g.gameNumber} ${g.startedAt?.slice(0, 10) ?? ''} patch ${g.patch ?? '?'}  ${sides}  ${g.status.toUpperCase()}  ` +
    `${g.actions.length} actions (${picks}P/${g.actions.length - picks}B), ${sideNote}`;
}

export function formatDraft(g: GameDraft, indent = '    '): string[] {
  // In a side-conflict game no row gets a blue/red label, even where one team's labels happen to agree.
  const label = (a: DraftAction) => (g.sideCheck === 'conflict' ? 'side?' : side(a));
  return g.actions.map((a) => `${indent}${String(a.slot).padStart(2)} ${label(a).padEnd(4)} ${a.kind.padEnd(4)} ${a.teamName.padEnd(18)} ${a.champion}${a.player ? ` (${a.player})` : ''}${a.edited ? `  [EDITED, was ${a.edited.originalChampion}]` : ''}`);
}

export function formatValidation(
  series: SeriesDrafts,
  ctx: Pick<ReportContext, 'targetGame' | 'blind' | 'referenceFile' | 'reference' | 'feedStoppedAfter' | 'champions' | 'championNote' | 'normalizedChampions'>,
): string[] {
  const lines: string[] = [];
  const shown = series.games.filter((g) => !ctx.blind || g.gameNumber < ctx.targetGame);
  for (const g of shown) {
    lines.push(gameValidationLine(g));
    lines.push(...issueLines(g.issues));
  }
  if (ctx.blind) {
    lines.push(`  (blind: feed reading stopped after ${ctx.feedStoppedAfter ?? `Game ${ctx.targetGame - 1}`}; Game ${ctx.targetGame}+ feed events,`);
    lines.push(`   metadata rows, roster rows and reference rows were not used. Only Game ${ctx.targetGame} metadata sides are shown.)`);
  }
  lines.push(`  Reversal events undone via revertedEventId: ${series.reversalsApplied}`);
  lines.push(...issueLines(series.issues, '  '));
  lines.push('  Game association: each draft is buffered until the next series-started-game, and its seriesStateDelta game id must equal that game and its metadata row.');
  if (ctx.reference) {
    const r = ctx.reference;
    if (r.sideVerifiedGames.length > 0) {
      lines.push(`  Independent record (${ctx.referenceFile}): ${r.matched}/${r.compared} actions match on side, kind and champion for G${r.sideVerifiedGames.join(', G')}; blue side team matches ${r.blueTeamMatches}/${r.sideVerifiedGames.length}.`);
    } else {
      lines.push(`  Independent record (${ctx.referenceFile}): no side-verified game to compare.`);
    }
    for (const s of r.sideInconclusive) {
      lines.push(`    G${s.gameNumber}: sides INCONCLUSIVE (feed and metadata disagree). ${s.matchedKindChampion}/${s.compared} actions match on kind and champion only;`);
      lines.push(`      the reference side agrees with metadata on ${s.refAgreesWithMeta} and with the feed on ${s.refAgreesWithFeed} slots (reported, not used to pick a source).`);
    }
    for (const d of r.discrepancies) lines.push(`    MISMATCH ${d}`);
  } else {
    lines.push('  Independent record: not compared (pass --reference <csv>) -> INCONCLUSIVE for external verification.');
  }
  if (ctx.champions) {
    const c = ctx.champions;
    const what = c.kind === 'patch-list' ? `patch champion list ${c.patch ?? '?'}` : 'dataset-observed champion names';
    lines.push(`  Champion names checked against ${what} (${c.source}, ${c.size} champions). Tournament availability (pro-play holds) is not verified.`);
    if (ctx.championNote) lines.push(`    note: ${ctx.championNote}`);
    if (ctx.normalizedChampions?.length) lines.push(`    normalized input: ${ctx.normalizedChampions.join(', ')}`);
  }
  return lines;
}

function availabilityCell(s: BeforeDraftEvaluation['slots'][number]): string {
  return s.available ? 'available' : `BLOCKED by ${s.lockedBy ? describeLock(s.lockedBy) : '?'}`;
}

function formatBeforeDraft(hist: BeforeDraftEvaluation[], edited: BeforeDraftEvaluation[] | undefined): string[] {
  const lines: string[] = [];
  hist.forEach((h, i) => {
    const e = edited?.[i];
    lines.push(`  Plan ${h.plan.id} - ${h.plan.label}`);
    h.slots.forEach((s, j) => {
      const prior = s.priorGames > 0 ? `${s.priorCount}/${s.priorGames} prior games` : 'no prior history found';
      lines.push(`    ${s.slot.player} (${s.slot.role}*) ${s.slot.champion}  [${prior}]`);
      lines.push(`      historical: ${availabilityCell(s)}`);
      if (e) lines.push(`      edited:     ${availabilityCell(e.slots[j])}`);
    });
    lines.push(`    => historical: ${h.available ? 'AVAILABLE' : 'BLOCKED'}${e ? `   edited: ${e.available ? 'AVAILABLE' : 'BLOCKED'}` : ''}`);
  });
  lines.push('  * role is coach-stated; GRID rosters have no role column, so role fit is unknown. Counts are player-champion games before this series, not patch-adjusted.');
  return lines;
}

function findingText(f: ResponseFinding): string {
  const c = f.slot.champion;
  switch (f.outcome) {
    case 'secured': return `${c}: picked by the plan team at ${describeAction(f.action!)}`;
    case 'picked-by-plan-team-other-player': return `${c}: ASSIGNMENT MISMATCH - picked by the plan team, but rosters show ${f.action!.player} on it, not ${f.slot.player} (${describeAction(f.action!)})`;
    case 'picked-by-plan-team-player-unknown': return `${c}: picked by the plan team; player UNKNOWN (no roster row for this pick), so ${f.slot.player} is not confirmed (${describeAction(f.action!)})`;
    case 'denied-by-plan-team-ban': return `${c}: DENIED - the plan team itself banned it at ${describeAction(f.action!)}`;
    case 'denied-by-opponent-ban': return `${c}: DENIED - opponent ban at ${describeAction(f.action!)}`;
    case 'denied-by-opponent-pick': return `${c}: DENIED - opponent pick at ${describeAction(f.action!)}`;
    case 'untouched': return `${c}: not banned or picked by anyone in this response`;
    case 'undetermined': {
      if (f.unrecordedBan) return `${c}: UNDETERMINED because a ban slot has no record`;
      return f.referenceAction
        ? `${c}: UNDETERMINED - only touched after the first conflict (reference only: ${describeAction(f.referenceAction)})`
        : `${c}: UNDETERMINED - untouched in the legal slots before the first conflict; later slots are not a valid counterfactual`;
    }
  }
}

const VERDICT: Record<ResponseEvaluation['verdict'], string> = {
  'blocked-before-draft': 'BLOCKED before the draft (see section 4)',
  denied: 'DENIED by an explicit action in this response',
  'assignment-mismatch': 'NOT AS PLANNED - no denial, but the plan team gave a plan champion to a different player',
  'not-denied': 'NOT DENIED by this response at team level (availability only; not a win prediction)',
  undetermined: 'UNDETERMINED from the available draft actions',
};

function formatResponse(s: ScenarioResult, target: number): string[] {
  const lines: string[] = [];
  const r = s.responseReplay;
  if (!r) return lines;
  lines.push(`  [${s.name}] historical Game ${target} draft replayed under ${s.name} Game 1-${target - 1} lockouts: ${r.valid ? `LEGAL (${r.validActions.length} actions)` : 'INVALID'}`);
  for (const b of r.freedBans) {
    lines.push(`    freed ban: ${describeAction(b)} bans ${b.champion}, already locked by ${describeLock(b.lockedBy)}; set aside as a deviation from the record (the team would have banned something else) and the replay continues`);
  }
  if (r.conflict) {
    lines.push(`    first conflict: ${describeConflict(r.conflict)}`);
    lines.push(`    recorded slots ${r.conflict.action.slot}-${r.referenceActions.at(-1)!.slot} are reference evidence only, not a valid counterfactual.`);
  }
  for (const e of s.response) {
    lines.push(`    Plan ${e.plan.id}: ${VERDICT[e.verdict]}`);
    lines.push(`      player assignment: ${ASSIGNMENT[e.assignment]}`);
    for (const f of e.findings) lines.push(`      - ${findingText(f)}`);
  }
  return lines;
}

const ASSIGNMENT: Record<ResponseEvaluation['assignment'], string> = {
  confirmed: 'CONFIRMED for every plan champion the plan team picked',
  mismatch: 'MISMATCH (confirmed by rosters)',
  unknown: 'UNKNOWN (the feed names the team, but rosters do not name the player)',
  'not-applicable': 'not applicable (the plan team picked none of the plan champions here)',
};

type TargetSide = {
  /** Metadata sides of the target game; omitted on a conflict so no caller can present them as settled. */
  sides?: { id: string; name: string; side?: Side }[];
  opponentSide?: Side;
  status: 'agree' | 'conflict' | 'metadata-only' | 'unknown';
  /** Why metadata-only: the target feed was not read (blind) or was read but sides could not be checked. */
  basis: string;
};

/**
 * Target-game side status shared by compare and inspect. Uses the parsed target draft's side check when
 * the target game was read; in blind mode (or without a parsed target draft) the sides are metadata-only.
 */
function targetSideStatus(series: SeriesDrafts, ctx: ReportContext): TargetSide {
  const targetDraft = ctx.blind ? undefined : series.games.find((g) => g.gameNumber === ctx.targetGame);
  const sides = ctx.targetSides;
  const opponentSide = sides?.find((t) => t.id === ctx.opponent.id)?.side;
  if (targetDraft?.sideCheck === 'conflict') return { status: 'conflict', basis: 'feed and metadata disagree' };
  if (targetDraft?.sideCheck === 'agree') return { sides, opponentSide, status: 'agree', basis: 'metadata and feed agree' };
  const basis = targetDraft ? 'metadata only; not checked against the feed' : 'metadata only; target feed not read';
  return { sides, opponentSide, status: sides?.some((t) => t.side) ? 'metadata-only' : 'unknown', basis };
}

/** Earlier bans of a champion in this series, each labelled own team or opponent. */
function earlierBansText(d: DenialEvidence): string {
  return d.earlierBans.length
    ? d.earlierBans.map((b) => `G${b.gameNumber} slot ${b.slot} by ${b.teamName} (${b.byOpponent ? 'opponent' : 'own team'})`).join('; ')
    : 'none';
}

/**
 * Opponent players' prior usage with denominators. Players with history and zero observed games are
 * listed separately from players with no prior history (unknown, not zero).
 */
function opponentUsageText(d: DenialEvidence): string {
  const parts: string[] = [];
  parts.push(d.opponentPriorUsage.length ? d.opponentPriorUsage.map((u) => `${u.player} ${u.count}/${u.games}`).join(', ') : 'none observed');
  if (d.opponentZeroUsage.length) parts.push(`0 observed: ${d.opponentZeroUsage.map((u) => `${u.player} 0/${u.games}`).join(', ')}`);
  if (d.opponentMissingHistory.length) parts.push(`no prior history (unknown): ${d.opponentMissingHistory.join(', ')}`);
  if (!d.opponentPriorUsage.length && !d.opponentZeroUsage.length && !d.opponentMissingHistory.length) return 'unknown (no opponent players identified)';
  return parts.join('; ');
}

function formatDenialEvidence(planId: string, evidence: DenialEvidence[], ctx: ReportContext, target: TargetSide): string[] {
  const lines = [`  Plan ${planId}:`];
  for (const d of evidence) {
    lines.push(`    ${d.champion}: earlier bans in this series: ${earlierBansText(d)}; ${ctx.opponent.name} players' prior games: ${opponentUsageText(d)}`);
  }
  if (target.status === 'conflict') {
    lines.push(`    Game ${ctx.targetGame} side and first pick: INCONCLUSIVE (feed and metadata sides disagree).`);
  } else if (target.opponentSide) {
    lines.push(`    ${ctx.opponent.name} is ${target.opponentSide} side in Game ${ctx.targetGame} (${target.basis}). Draft order is not inferred from the map side: under First Selection (from 2026) either side can pick first.`);
  }
  return lines;
}

function formatRepairs(repairs: RepairResult[], target: number, opponentName: string): string[] {
  if (repairs.length === 0) return ['  No blocked plan in the edited scenario, or no prior-history candidates for the blocked slot.'];
  const lines: string[] = [];
  for (const r of repairs) {
    const c = r.candidate;
    lines.push(`  ${c.plan.slots.map((s) => s.champion).join(' + ')}  (replace ${c.replaces.player} ${c.replaces.champion} -> ${c.replacement.champion}; ${c.priorCount}/${c.priorGames} prior games${c.freedByEdit ? '; FREED by the edit' : ''})`);
    lines.push(`    before the Game ${target} draft: ${r.before.available ? 'AVAILABLE' : `BLOCKED (${r.before.slots.filter((s) => !s.available).map((s) => s.slot.champion).join(', ')})`}`);
    lines.push(`    warnings for ${c.replacement.champion} (possible denial, not a denial): earlier bans in this series: ${earlierBansText(r.evidence)}`);
    lines.push(`      ${opponentName} players' prior games: ${opponentUsageText(r.evidence)}`);
    if (r.response) {
      lines.push(`    against stated response: ${VERDICT[r.response.verdict]}`);
      for (const f of r.response.findings) lines.push(`      - ${findingText(f)}`);
    }
  }
  lines.push('  Repair assumptions: the same player plays the replacement in the same coach-stated role; neither team bans it and the opponent does not pick it');
  lines.push('  before the plan team does in the target game; the rest of the edited earlier games stays as recorded. Prior counts show familiarity, not strength on this patch.');
  lines.push(`  Warnings use Games 1-${target - 1} and pre-series history only. An earlier ban does not lock a champion; opponent prior games show familiarity,`);
  lines.push('  not how likely a pick or ban is. Order is by the plan player\'s prior count (unchanged by warnings).');
  return lines;
}

export function formatCompare(series: SeriesDrafts, result: CompareResult, ctx: ReportContext): string {
  const out: string[] = [];
  const target = ctx.targetGame;
  out.push(`FEARLESS PLAN CHECK - series ${ctx.seriesId}${ctx.event ? ` (${ctx.event}${ctx.stage ? `, ${ctx.stage}` : ''})` : ''}, session ${series.session}`);
  out.push(`Plan team: ${ctx.planTeam.name} (id ${ctx.planTeam.id})   Opponent: ${ctx.opponent.name} (id ${ctx.opponent.id})   Target: Game ${target}`);
  out.push('Rules assumed: hard Fearless - picks in completed games lock the champion for both teams; ordinary bans apply only to their own game.');

  out.push(heading(1, 'Reconstruction and validation'));
  out.push(...formatValidation(series, ctx));
  if (result.prerequisiteIssues.length > 0) {
    out.push(`\nUNRESOLVED: Games 1-${target - 1} did not pass the prerequisite check, so no Game ${target} champion pool is produced.`);
    out.push(...issueLines(result.prerequisiteIssues, '  '));
    return out.join('\n');
  }

  out.push(heading(2, `Recorded Games 1-${target - 1} drafts`));
  for (const g of result.earlierGames) {
    out.push(`  Game ${g.gameNumber}`);
    out.push(...formatDraft(g));
  }

  out.push(heading(3, 'Edit and legality replay'));
  const hist = result.historical!;
  out.push(`  historical Games 1-${target - 1}: ${hist.replay.legal ? `LEGAL (${hist.replay.actionsChecked} actions checked), ${hist.replay.lockouts.size} champions locked` : `ILLEGAL - ${describeConflict(hist.replay.conflict!)}`}`);
  if (result.editError) out.push(`  EDIT REJECTED: ${result.editError}`);
  if (result.editInfo && result.edited) {
    const ei = result.editInfo;
    out.push(`  edit: Game ${ei.edit.gameNumber} slot ${ei.edit.slot}, ${ei.original.teamName} ${side(ei.original)} pick${ei.original.player ? ` (${ei.original.player})` : ''}: ${ei.original.champion} -> ${ei.edited.champion}`);
    const er = result.edited.replay;
    if (er.legal) {
      out.push(`  edited Games 1-${target - 1}: LEGAL (${er.actionsChecked} actions checked; no ban, duplicate or cross-game lockout conflict)`);
      out.push(`  lockout change: locked ${ei.locked.map((l) => l.champion).join(', ') || 'none'}; freed ${ei.freed.map((l) => l.champion).join(', ') || 'none'}`);
    } else {
      out.push(`  edited Games 1-${target - 1}: INVALID - first conflict ${describeConflict(er.conflict!)}`);
      out.push('  The edited scenario is not evaluated further. Recorded actions were not changed to repair it.');
    }
  } else if (!result.editError) {
    out.push('  no edit given (--edit G<n>:<slot>=<Champion>)');
  }

  out.push(heading(4, `Evaluation 1 - before the Game ${target} draft (Game 1-${target - 1} lockouts only)`));
  out.push(...formatBeforeDraft(hist.before, result.edited?.replay.legal ? result.edited.before : undefined));

  out.push(heading(5, `Evaluation 2 - against a stated Game ${target} response`));
  if (result.responseUnavailable) {
    out.push(`  Not evaluated: ${result.responseUnavailable}.`);
  } else {
    out.push(`  Stated response: the recorded Game ${target} draft, actions kept in recorded order.`);
    if (result.targetGame) {
      out.push(`  Game ${target} recorded draft:`);
      out.push(...formatDraft(result.targetGame));
    }
    out.push(...formatResponse(hist, target));
    if (result.edited?.replay.legal) out.push(...formatResponse(result.edited, target));
  }

  out.push(heading(6, 'Possible denial evidence (not actions that deny the plan)'));
  const targetSide = targetSideStatus(series, ctx);
  for (const [planId, evidence] of result.denialEvidence) out.push(...formatDenialEvidence(planId, evidence, ctx, targetSide));

  if (result.edited?.replay.legal) {
    out.push(heading(7, 'Manual repair candidates in the edited scenario'));
    out.push(...formatRepairs(result.edited.repairs, target, ctx.opponent.name));
  }

  out.push(`\nAvailability is not a win prediction. "Not denied" means no recorded action removed the champion; it says nothing about whether the plan would win.`);
  return out.join('\n');
}

export function formatInspect(
  series: SeriesDrafts,
  ctx: ReportContext,
  lockouts: Map<string, LockSource> | undefined,
  histories: { team: MetaTeam; players: PlayerHistory[] }[],
): string {
  const out: string[] = [];
  out.push(`FEARLESS INSPECT - series ${ctx.seriesId}${ctx.event ? ` (${ctx.event}${ctx.stage ? `, ${ctx.stage}` : ''})` : ''}, session ${series.session}`);
  out.push(heading(1, 'Reconstruction and validation'));
  out.push(...formatValidation(series, ctx));
  out.push(heading(2, ctx.blind ? `Games 1-${ctx.targetGame - 1} drafts (blind)` : 'Drafts'));
  for (const g of series.games.filter((x) => !ctx.blind || x.gameNumber < ctx.targetGame)) {
    out.push(`  Game ${g.gameNumber}`);
    out.push(...formatDraft(g));
  }
  out.push(heading(3, `Champions locked before Game ${ctx.targetGame}`));
  if (!lockouts) out.push('  not computed: earlier games are unresolved or illegal');
  else out.push(`  ${[...lockouts.values()].map((l) => l.champion).sort().join(', ')}`);
  const ts = targetSideStatus(series, ctx);
  if (ts.status === 'conflict') {
    out.push(`  Game ${ctx.targetGame} sides: INCONCLUSIVE (feed and metadata disagree); side assignments and first pick withheld. Team-ID lockouts are unaffected.`);
  } else if (ts.sides) {
    out.push(`  Game ${ctx.targetGame} sides (${ts.basis}): ${ts.sides.map((t) => `${t.name}=${t.side ?? '?'}`).join(', ')}`);
  }
  out.push(heading(4, 'Prior player history (finished, valid games before this series; top 8)'));
  for (const { team, players } of histories) {
    out.push(`  ${team.name}`);
    for (const p of players) {
      const tops = topChampions(p, 8).map((c) => `${c.champion} ${c.count}${lockouts?.has(championKey(c.champion)) ? ' [locked]' : ''}`);
      out.push(`    ${p.player.padEnd(12)} ${String(p.games).padStart(3)} games: ${tops.join(', ')}`);
    }
  }
  return out.join('\n');
}
