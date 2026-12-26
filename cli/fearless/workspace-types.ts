import type { BeforeDraftEvaluation, DenialEvidence, Plan, ResponseEvaluation } from './plans.ts';
import type { LockSource, PickEdit } from './rules.ts';
import type { DraftAction, MetaTeam } from './types.ts';
import type { PlayerHistory } from './history.ts';
import type { Ledger } from './ledger.ts';

/** Series IDs of the invented datasets (test fixture `S-1`, demo league `DEMO-*`). Never a GRID series ID. */
export function isFictionalSeries(seriesId: string): boolean {
  return /^(S-\d+|DEMO-[A-Za-z0-9-]+)$/.test(seriesId);
}

export interface SeriesOption {
  id: string;
  event: string;
  stage: string;
  date: string;
  sessions: { number: number; teams: MetaTeam[]; targets: number[] }[];
}

export interface Selection {
  seriesId: string;
  session: number;
  teamId: string;
  targetGame: number;
}

export interface DraftSetup {
  team: string;
  opponent: string;
  patch?: string;
  champions: string[];
  championCatalog: 'patch-list' | 'dataset-observed';
  players: string[];
  picks: { gameNumber: number; slot: number; champion: string; teamName: string; player?: string }[];
}

export interface PlanRequest extends Selection {
  plans: Plan[];
}

export interface CompareRequest extends PlanRequest {
  edit?: PickEdit;
}

/** A ready-made scenario for the "Load example" button. Kept out of the UI source so no data-derived case is committed. */
export interface ExampleCase {
  label: string;
  selection: Selection;
  edit: PickEdit;
  plans: Plan[];
}

/** A team that can be chosen for an upcoming (not yet played) series. */
export interface TeamOption {
  id: string;
  name: string;
  /** Date (YYYY-MM-DD) of the team's latest finished game in the dataset. */
  lastPlayed: string;
  /** Players of that latest game. */
  players: string[];
}

/** Pre-series history for one team of an upcoming series. */
export interface TeamContext {
  team: MetaTeam;
  /** Histories count finished, valid games that started before this ISO timestamp. */
  cutoff: string;
  /** Patch of the team's latest game before the cutoff. */
  patch?: string;
  players: PlayerHistory[];
}

type Reference = { matched: number; compared: number } | undefined;

export interface PlanComparison {
  ledger: Ledger;
  edit?: { originalChampion: string; locks: LockSource[]; freed: string[] };
  earlierActionsChecked: number;
  /**
   * Target-game map sides from match metadata. Draft order is not inferred from them: since 2026,
   * First Selection lets the team with priority take either a map side or first pick.
   */
  targetSides?: { blue: string; red: string };
  reference: Reference;
  plans: { before: BeforeDraftEvaluation; originalAvailable: boolean; evidence: DenialEvidence[] }[];
  repairs: {
    planId: string;
    before: BeforeDraftEvaluation;
    evidence: DenialEvidence;
    player: string;
    freedByEdit: boolean;
    priorCount: number;
    priorGames: number;
  }[];
}

export interface RecordedComparison {
  actions: Pick<DraftAction, 'slot' | 'metaSide' | 'teamName' | 'kind' | 'champion' | 'player' | 'source'>[];
  draftNotes?: string[];
  actionsChecked: number;
  firstConflictSlot: number | undefined;
  /** Recorded bans of champions the edited scenario already locks: set aside, the replay continues. */
  freedBanSlots: number[];
  reference: Reference;
  plans: ResponseEvaluation[];
  repairs: ResponseEvaluation[];
}
