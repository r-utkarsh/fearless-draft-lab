export type DraftKind = 'pick' | 'ban';
export type Side = 'blue' | 'red';
export type Severity = 'error' | 'warning';

export interface Issue {
  severity: Severity;
  code: string;
  message: string;
  gameId?: string;
  gameNumber?: number;
}

/** A feed event reduced to the fields the draft parser needs. Built by the GRID source adapter. */
export interface FeedEvent {
  /** 1-based feed session (a new session starts at each `grid-started-feed`). */
  session: number;
  envelopeSequence: number;
  occurredAt: string;
  eventId: string;
  type: string;
  actorId?: string;
  actorName?: string;
  actorSide?: string;
  targetId?: string;
  targetName?: string;
  /** `seriesStateDelta.games[0].id`: the game the event says it belongs to. */
  deltaGameId?: string;
  /** `seriesStateDelta.games[0].draftActions[0].sequenceNumber`. */
  draftSequence?: number;
  /** A full snapshot for this game on its start event. Later snapshots are excluded. */
  startedDraft?: FeedDraftAction[];
  /** Present on `!` reversal events: the id of the event being reversed. */
  revertedEventId?: string;
}

export interface FeedDraftAction {
  eventId: string;
  envelopeSequence: number;
  occurredAt: string;
  draftSequence?: number;
  kind: DraftKind;
  teamId: string;
  teamName: string;
  feedSide?: string;
  championId: string;
  champion: string;
  deltaGameId?: string;
  source?: 'grid-start-snapshot';
}

export interface FeedGame {
  session: number;
  gameId: string;
  /** 1-based order of `series-started-game` within its session. */
  startOrder: number;
  startedSequence: number;
  draft: FeedDraftAction[];
  startedDraft?: FeedDraftAction[];
  winnerTeamId?: string;
  ended: boolean;
  issues: Issue[];
}

export interface ParsedFeed {
  games: FeedGame[];
  rolledBackGameIds: string[];
  reversalsApplied: number;
  issues: Issue[];
}

export interface MetaTeam {
  id: string;
  name: string;
  side?: Side;
}

export interface GameMeta {
  seriesId: string;
  gameId: string;
  gameNumber: number;
  patch: string;
  startedAt: string;
  finished: boolean;
  sessionValid: boolean;
  session: number;
  winnerTeamId: string;
  teams: [MetaTeam, MetaTeam];
}

export interface RosterRow {
  seriesId: string;
  gameId: string;
  gameNumber: number;
  teamId: string;
  teamName: string;
  playerId: string;
  playerName: string;
  champion: string;
  session: number;
}

export interface DraftAction {
  /** 1-based position in draft order. Unrecorded ban slots remain gaps. */
  slot: number;
  kind: DraftKind;
  teamId: string;
  teamName: string;
  champion: string;
  draftSequence?: number;
  envelopeSequence?: number;
  eventId?: string;
  source?: 'grid-start-snapshot' | 'independent-reference';
  /** Side label as reported by the feed. */
  feedSide?: string;
  /** Side of the acting team according to game metadata. */
  metaSide?: Side;
  /** Player who played the picked champion (from rosters), when known. */
  player?: string;
  playerId?: string;
  edited?: { originalChampion: string };
}

export type DraftStatus = 'ok' | 'flagged' | 'unresolved';

/**
 * Whether every action's feed side equals the acting team's metadata side. On `conflict`, side-dependent
 * conclusions (blue/red labels, first pick, side columns of a reference comparison) are inconclusive;
 * team-ID-based results (lockouts, who banned or picked what) are unaffected.
 */
export type SideCheck = 'agree' | 'conflict' | 'not-checked';

export interface GameDraft {
  gameNumber: number;
  gameId: string;
  patch?: string;
  startedAt?: string;
  teams: MetaTeam[];
  winnerTeamId?: string;
  actions: DraftAction[];
  /** Ban slots with no observed action. An independent record can confirm the slot was empty. */
  missingBans?: { slot: number; teamId: string; confirmedEmpty: boolean }[];
  /** The sources disagree on where observed bans fell in draft order. */
  banOrderDisputed?: boolean;
  status: DraftStatus;
  sideCheck: SideCheck;
  issues: Issue[];
}

export interface SeriesDrafts {
  seriesId: string;
  session: number;
  games: GameDraft[];
  reversalsApplied: number;
  issues: Issue[];
}

export interface ArchivedSeries extends SeriesDrafts {
  event: string;
  startedAt: string;
}
