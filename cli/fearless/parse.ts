import { recoverShortDraft, resolveMissingBans, type DraftRecoveryReference } from './draft-recovery.ts';
import type {
  DraftAction,
  DraftKind,
  FeedDraftAction,
  FeedEvent,
  FeedGame,
  GameDraft,
  GameMeta,
  Issue,
  ParsedFeed,
  RosterRow,
  SeriesDrafts,
  Side,
} from './types.ts';

const DRAFT_TYPES: Record<string, DraftKind> = {
  'team-picked-character': 'pick',
  'team-banned-character': 'ban',
};
const REVERSAL_TYPES: Record<string, DraftKind> = {
  'team-!picked-character': 'pick',
  'team-!banned-character': 'ban',
};

export const EXPECTED_DRAFT_ACTIONS = 20;

interface SessionState {
  session: number;
  pending: FeedDraftAction[];
  pendingIssues: Issue[];
  inProgressGameId?: string;
  startCount: number;
}

/**
 * Rebuilds per-game drafts from a feed, in source order.
 *
 * Draft actions are buffered and attached to the game whose `series-started-game` follows them.
 * Reversals are undone only when `revertedEventId` identifies the reversed action; otherwise the
 * draft is flagged as unresolved. Nothing is split by counting actions.
 */
export function parseFeed(events: Iterable<FeedEvent>): ParsedFeed {
  const games = new Map<string, FeedGame>();
  const rolledBack: string[] = [];
  const issues: Issue[] = [];
  let reversalsApplied = 0;
  let state: SessionState | undefined;

  const flushOrphans = (s: SessionState) => {
    if (s.pending.length > 0) {
      issues.push({
        severity: 'warning',
        code: 'orphan-draft',
        message: `session ${s.session}: ${s.pending.length} draft action(s) were never followed by a game start`,
      });
    }
    issues.push(...s.pendingIssues);
  };

  for (const ev of events) {
    if (!state || state.session !== ev.session) {
      if (state) flushOrphans(state);
      state = { session: ev.session, pending: [], pendingIssues: [], startCount: 0 };
    }
    const s = state;

    const draftKind = DRAFT_TYPES[ev.type];
    if (draftKind) {
      if (s.inProgressGameId) {
        s.pendingIssues.push({
          severity: 'error',
          code: 'draft-during-game',
          message: `draft action ${ev.eventId} (seq ${ev.envelopeSequence}) arrived while game ${s.inProgressGameId} was in progress`,
        });
      }
      s.pending.push({
        eventId: ev.eventId,
        envelopeSequence: ev.envelopeSequence,
        occurredAt: ev.occurredAt,
        draftSequence: ev.draftSequence,
        kind: draftKind,
        teamId: ev.actorId ?? '',
        teamName: ev.actorName ?? '',
        feedSide: ev.actorSide,
        championId: ev.targetId ?? '',
        champion: ev.targetName ?? '',
        deltaGameId: ev.deltaGameId,
      });
      continue;
    }

    const reversalKind = REVERSAL_TYPES[ev.type];
    if (reversalKind) {
      const outcome = undoReversal(ev, reversalKind, s.pending, games);
      if (outcome.issue) {
        if (outcome.game) outcome.game.issues.push(outcome.issue);
        else s.pendingIssues.push(outcome.issue);
      }
      if (outcome.undone) reversalsApplied++;
      continue;
    }

    switch (ev.type) {
      case 'series-started-game': {
        const gameId = ev.targetId ?? ev.deltaGameId ?? '';
        s.startCount++;
        const gameIssues: Issue[] = [...s.pendingIssues];
        if (games.has(gameId)) {
          gameIssues.push({ severity: 'error', code: 'duplicate-start', message: `game ${gameId} started twice`, gameId });
        }
        if (s.pending.length === 0) {
          gameIssues.push({ severity: 'error', code: 'missing-draft', message: `no draft actions preceded the start of game ${gameId}`, gameId });
        }
        const mismatched = s.pending.filter((a) => a.deltaGameId !== undefined && a.deltaGameId !== gameId);
        if (mismatched.length > 0) {
          gameIssues.push({
            severity: 'error',
            code: 'draft-game-mismatch',
            message: `${mismatched.length} buffered draft action(s) reference game ${[...new Set(mismatched.map((a) => a.deltaGameId))].join(', ')}, not the game that started (${gameId})`,
            gameId,
          });
        }
        games.set(gameId, {
          session: s.session,
          gameId,
          startOrder: s.startCount,
          startedSequence: ev.envelopeSequence,
          draft: s.pending,
          startedDraft: ev.startedDraft,
          ended: false,
          issues: gameIssues,
        });
        s.pending = [];
        s.pendingIssues = [];
        s.inProgressGameId = gameId;
        break;
      }
      case 'series-!started-game': {
        const gameId = ev.targetId ?? '';
        if (games.delete(gameId)) rolledBack.push(gameId);
        if (s.inProgressGameId === gameId) s.inProgressGameId = undefined;
        break;
      }
      case 'team-won-game': {
        const game = games.get(ev.targetId ?? '');
        if (game) game.winnerTeamId = ev.actorId;
        break;
      }
      case 'series-ended-game': {
        const game = games.get(ev.targetId ?? '');
        if (game) game.ended = true;
        if (s.inProgressGameId === ev.targetId) s.inProgressGameId = undefined;
        break;
      }
      default:
        break;
    }
  }
  if (state) flushOrphans(state);

  return { games: [...games.values()], rolledBackGameIds: rolledBack, reversalsApplied, issues };
}

function undoReversal(
  ev: FeedEvent,
  kind: DraftKind,
  pending: FeedDraftAction[],
  games: Map<string, FeedGame>,
): { undone: boolean; issue?: Issue; game?: FeedGame } {
  const where = `reversal ${ev.eventId} (seq ${ev.envelopeSequence}, ${ev.targetName ?? ev.targetId ?? '?'})`;
  if (!ev.revertedEventId) {
    return { undone: false, issue: { severity: 'error', code: 'reversal-unlinked', message: `${where} does not name the action it reverses` } };
  }
  const matches = (a: FeedDraftAction) => a.kind === kind && a.teamId === ev.actorId && a.championId === ev.targetId;

  const idx = pending.findIndex((a) => a.eventId === ev.revertedEventId);
  if (idx >= 0) {
    if (!matches(pending[idx])) {
      return { undone: false, issue: { severity: 'error', code: 'reversal-mismatch', message: `${where} points at ${ev.revertedEventId}, which has a different team, kind or champion` } };
    }
    pending.splice(idx, 1);
    return { undone: true };
  }
  for (const game of games.values()) {
    const gi = game.draft.findIndex((a) => a.eventId === ev.revertedEventId);
    if (gi >= 0) {
      return {
        undone: false,
        game,
        issue: { severity: 'error', code: 'reversal-after-start', message: `${where} reverses a draft action of game ${game.gameId} after that game started`, gameId: game.gameId },
      };
    }
  }
  return { undone: false, issue: { severity: 'error', code: 'reversal-target-unknown', message: `${where} reverses ${ev.revertedEventId}, which is not a known draft action` } };
}

/** Structural checks for one draft. Twenty actions is a validation check, not a splitting rule. */
export function validateDraft(draft: FeedDraftAction[], gameId: string, allowMissingBans = false): Issue[] {
  const issues: Issue[] = [];
  const err = (code: string, message: string) => issues.push({ severity: 'error', code, message, gameId });
  if (!allowMissingBans && draft.length !== EXPECTED_DRAFT_ACTIONS) err('draft-length', `draft has ${draft.length} actions, expected ${EXPECTED_DRAFT_ACTIONS}`);
  const picks = draft.filter((a) => a.kind === 'pick').length;
  if (picks !== 10 || (allowMissingBans ? draft.length - picks > 10 : draft.length - picks !== 10)) err('draft-shape', `draft has ${picks} picks and ${draft.length - picks} bans, expected 10 picks and ${allowMissingBans ? 'at most ' : ''}10 bans`);
  const teams = new Set(draft.map((a) => a.teamId));
  if (teams.size !== 2) err('draft-teams', `draft has ${teams.size} acting team(s), expected 2`);
  for (const team of teams) {
    const tp = draft.filter((a) => a.teamId === team && a.kind === 'pick').length;
    const tb = draft.filter((a) => a.teamId === team && a.kind === 'ban').length;
    if (tp !== 5 || (allowMissingBans ? tb > 5 : tb !== 5)) err('draft-team-shape', `team ${team} has ${tp} picks and ${tb} bans, expected 5 picks and ${allowMissingBans ? 'at most ' : ''}5 bans`);
  }
  const seqs = draft.map((a) => a.draftSequence);
  if (seqs.some((q, i) => q !== i + 1)) err('draft-sequence', `draftActions sequence numbers are not 1..${draft.length} in source order: ${seqs.join(',')}`);
  const seen = new Map<string, number>();
  draft.forEach((a, i) => {
    const prev = seen.get(a.championId);
    if (prev !== undefined) err('draft-duplicate', `${a.champion} appears at slots ${prev + 1} and ${i + 1}`);
    seen.set(a.championId, i);
  });
  return issues;
}

/**
 * Joins parsed feed games to `meta/games.csv` rows for one series session and checks the game
 * association, team identity, sides, completion and validity. Sides are never flipped: the feed
 * side and the metadata side are kept separately and disagreements are flagged.
 */
export function reconcileSeries(
  parsed: ParsedFeed,
  meta: GameMeta[],
  options: { seriesId: string; session: number; rosters?: RosterRow[]; reference?: DraftRecoveryReference },
): SeriesDrafts {
  const { seriesId, session } = options;
  const issues: Issue[] = [...parsed.issues];
  const rows = meta
    .filter((m) => m.seriesId === seriesId && m.session === session)
    .sort((a, b) => a.gameNumber - b.gameNumber);
  if (rows.length === 0) {
    issues.push({ severity: 'error', code: 'no-metadata', message: `no metadata rows for series ${seriesId} session ${session}` });
  }
  const feedGames = parsed.games.filter((g) => g.session === session);
  const byId = new Map(feedGames.map((g) => [g.gameId, g]));
  const metaIds = new Set(rows.map((r) => r.gameId));
  for (const g of feedGames) {
    if (!metaIds.has(g.gameId)) {
      issues.push({ severity: 'warning', code: 'feed-game-not-in-metadata', message: `feed game ${g.gameId} (start #${g.startOrder}) has no metadata row` });
    }
  }

  const games: GameDraft[] = rows.map((row, idx) => {
    const gameIssues: Issue[] = [];
    const add = (severity: Issue['severity'], code: string, message: string) =>
      gameIssues.push({ severity, code, message, gameId: row.gameId, gameNumber: row.gameNumber });
    if (!row.finished) add('error', 'game-unfinished', 'metadata marks the game as not finished');
    if (!row.sessionValid) add('error', 'session-invalid', 'metadata marks the feed session as invalid');
    if (row.gameNumber !== idx + 1) add('error', 'game-number-gap', `expected game ${idx + 1} at this position, metadata has game ${row.gameNumber}`);

    const fg = byId.get(row.gameId);
    if (!fg) {
      add('error', 'missing-feed-game', 'the feed has no started game with this game id');
      return { gameNumber: row.gameNumber, gameId: row.gameId, patch: row.patch, startedAt: row.startedAt, teams: row.teams, winnerTeamId: row.winnerTeamId, actions: [], status: 'unresolved', sideCheck: 'not-checked', issues: gameIssues };
    }
    for (const i of fg.issues) gameIssues.push({ ...i, gameNumber: row.gameNumber });
    if (fg.startOrder !== row.gameNumber) add('error', 'game-order-mismatch', `game started #${fg.startOrder} in the feed but is game ${row.gameNumber} in metadata`);
    if (!fg.ended) add('error', 'game-not-ended', 'the feed has no series-ended-game for this game');
    if (fg.winnerTeamId && row.winnerTeamId && fg.winnerTeamId !== row.winnerTeamId) {
      add('warning', 'winner-mismatch', `feed winner ${fg.winnerTeamId} differs from metadata winner ${row.winnerTeamId}`);
    }

    const teamById = new Map(row.teams.map((t) => [t.id, t]));
    const sideMismatch = new Set<string>();
    const unknownTeams = new Set<string>();
    const roster = (options.rosters ?? []).filter((r) => r.seriesId === seriesId && r.session === session && r.gameId === row.gameId);
    const recovery = !gameIssues.some(({ severity }) => severity === 'error') ? recoverShortDraft(fg, row, roster) : undefined;
    const draft = recovery?.actions ?? fg.draft;
    for (const i of validateDraft(draft, row.gameId, Boolean(recovery))) gameIssues.push({ ...i, gameNumber: row.gameNumber });
    const actions: DraftAction[] = draft.map((a, i) => {
      const team = teamById.get(a.teamId);
      if (!team) unknownTeams.add(a.teamId);
      const metaSide: Side | undefined = team?.side;
      if (team && metaSide && a.feedSide !== metaSide) sideMismatch.add(`${team.name}: feed says ${a.feedSide ?? 'none'}, metadata says ${metaSide}`);
      const player = a.kind === 'pick' ? roster.find((r) => r.teamId === a.teamId && r.champion === a.champion) : undefined;
      return {
        slot: recovery?.slots[i] ?? i + 1,
        kind: a.kind,
        teamId: a.teamId,
        teamName: team?.name ?? a.teamName,
        champion: a.champion,
        draftSequence: a.draftSequence,
        envelopeSequence: a.envelopeSequence,
        eventId: a.eventId,
        ...(a.source && { source: a.source }),
        feedSide: a.feedSide,
        metaSide,
        player: player?.playerName,
        playerId: player?.playerId,
      };
    });
    for (const t of unknownTeams) add('error', 'unknown-team', `acting team ${t} is not one of the metadata teams`);
    for (const m of sideMismatch) {
      add('warning', 'side-mismatch', `unresolved side mismatch (${m}); labels were not changed. Side-dependent claims for this game are inconclusive; team-ID-based lockouts still apply`);
    }
    const metaSidesKnown = row.teams.every((t) => t.side !== undefined);
    const sideCheck = sideMismatch.size > 0 ? 'conflict' : metaSidesKnown && actions.length > 0 ? 'agree' : 'not-checked';

    const game: GameDraft = { gameNumber: row.gameNumber, gameId: row.gameId, patch: row.patch, startedAt: row.startedAt, teams: row.teams, winnerTeamId: row.winnerTeamId, actions, status: gameIssues.some((i) => i.severity === 'error') ? 'unresolved' : 'ok', sideCheck, issues: gameIssues };
    if (recovery) {
      const fromSnapshot = actions.filter(({ source }) => source === 'grid-start-snapshot').map(({ slot }) => slot);
      if (fromSnapshot.length) add('warning', 'grid-start-snapshot-bans', `Recovered ban slots ${fromSnapshot.join(', ')} from the GRID game-start snapshot.`);
      if (recovery.missingBans.length) {
        game.missingBans = recovery.missingBans;
        if (options.reference) resolveMissingBans(game, options.reference);
        const fromReference = game.actions.filter(({ source }) => source === 'independent-reference').map(({ slot }) => slot);
        if (fromReference.length) add('warning', 'independent-reference-bans', `Recovered ban slots ${fromReference.join(', ')} from the independent draft record.`);
        const unknown = game.missingBans.filter(({ confirmedEmpty }) => !confirmedEmpty).map(({ slot }) => slot);
        const empty = game.missingBans.filter(({ confirmedEmpty }) => confirmedEmpty).map(({ slot }) => slot);
        if (unknown.length) add('warning', 'unrecorded-bans', `No ban is recorded in slots ${unknown.join(', ')}. All ten picks are verified against the GRID rosters.`);
        if (empty.length) add('warning', 'empty-bans', `The independent record confirms empty ban slots ${empty.join(', ')}.`);
      }
    }
    if (game.status === 'ok' && gameIssues.length) game.status = 'flagged';
    return game;
  });

  return { seriesId, session, games, reversalsApplied: parsed.reversalsApplied, issues };
}

/**
 * Games 1..target-1 must all be present, complete, valid and from this series session before a
 * Game N champion pool may be computed.
 */
export function checkPrerequisites(series: SeriesDrafts, targetGame: number): Issue[] {
  const issues: Issue[] = [];
  for (let n = 1; n < targetGame; n++) {
    const g = series.games.find((x) => x.gameNumber === n);
    if (!g) {
      issues.push({ severity: 'error', code: 'prerequisite-missing', message: `game ${n} is missing from series ${series.seriesId} session ${series.session}`, gameNumber: n });
    } else if (g.status === 'unresolved') {
      issues.push({ severity: 'error', code: 'prerequisite-unresolved', message: `game ${n} is unresolved: ${g.issues.filter((i) => i.severity === 'error').map((i) => i.code).join(', ')}`, gameNumber: n });
    }
  }
  return issues;
}
