import type { DraftAction, GameDraft } from './types.ts';

/** Case- and punctuation-insensitive champion key ("Kai'Sa" === "kaisa"). */
export function championKey(name: string): string {
  return name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** The completed-game pick that makes a champion unavailable under hard Fearless. */
export interface LockSource {
  champion: string;
  gameNumber: number;
  slot: number;
  teamId: string;
  teamName: string;
  player?: string;
  edited: boolean;
}

export type ConflictReason = 'fearless-locked' | 'used-earlier-in-game';

export interface Conflict {
  gameNumber: number;
  action: DraftAction;
  reason: ConflictReason;
  lockedBy?: LockSource;
  earlierAction?: DraftAction;
}

export interface ReplayResult {
  legal: boolean;
  conflict?: Conflict;
  /** Lockouts after every fully replayed game (up to, not including, a game with a conflict). */
  lockouts: Map<string, LockSource>;
  actionsChecked: number;
}

/**
 * Checks one action against hard Fearless rules: champions picked in a completed game of the series
 * (by either team) are unavailable, and no champion can be picked or banned twice in one game.
 * Ordinary bans apply only to their own game.
 */
export function checkAction(
  action: DraftAction,
  gameNumber: number,
  lockouts: Map<string, LockSource>,
  usedThisGame: Map<string, DraftAction>,
): Conflict | undefined {
  const key = championKey(action.champion);
  const lockedBy = lockouts.get(key);
  if (lockedBy) return { gameNumber, action, reason: 'fearless-locked', lockedBy };
  const earlier = usedThisGame.get(key);
  if (earlier) return { gameNumber, action, reason: 'used-earlier-in-game', earlierAction: earlier };
  return undefined;
}

function lockSource(action: DraftAction, gameNumber: number): LockSource {
  return {
    champion: action.champion,
    gameNumber,
    slot: action.slot,
    teamId: action.teamId,
    teamName: action.teamName,
    player: action.player,
    edited: action.edited !== undefined,
  };
}

/** Replays games in order and stops at the first illegal action. */
export function replaySeries(games: GameDraft[]): ReplayResult {
  const lockouts = new Map<string, LockSource>();
  let actionsChecked = 0;
  for (const game of [...games].sort((a, b) => a.gameNumber - b.gameNumber)) {
    const used = new Map<string, DraftAction>();
    for (const action of game.actions) {
      actionsChecked++;
      const conflict = checkAction(action, game.gameNumber, lockouts, used);
      if (conflict) return { legal: false, conflict, lockouts, actionsChecked };
      used.set(championKey(action.champion), action);
    }
    for (const action of game.actions) {
      if (action.kind === 'pick') lockouts.set(championKey(action.champion), lockSource(action, game.gameNumber));
    }
  }
  return { legal: true, lockouts, actionsChecked };
}

export interface GameReplay {
  valid: boolean;
  conflict?: Conflict;
  /** Actions that are legal under the given lockouts, up to the first conflict. Freed bans are not included. */
  validActions: DraftAction[];
  /** The conflicting action and everything after it: reference evidence only. */
  referenceActions: DraftAction[];
  /**
   * Recorded bans of a champion that the scenario's earlier games already lock. The team would have
   * spent that ban elsewhere, which the record cannot tell, so the ban is set aside as a deviation from
   * the record and the replay continues instead of stopping.
   */
  freedBans: (DraftAction & { lockedBy: LockSource })[];
}

/** Replays a single game's actions under a fixed set of earlier-game lockouts. */
export function replayGame(game: GameDraft, lockouts: Map<string, LockSource>): GameReplay {
  const used = new Map<string, DraftAction>();
  const validActions: DraftAction[] = [];
  const freedBans: GameReplay['freedBans'] = [];
  for (let i = 0; i < game.actions.length; i++) {
    const action = game.actions[i];
    const conflict = checkAction(action, game.gameNumber, lockouts, used);
    if (conflict?.reason === 'fearless-locked' && action.kind === 'ban' && conflict.lockedBy) {
      freedBans.push({ ...action, lockedBy: conflict.lockedBy });
      continue;
    }
    if (conflict) {
      return { valid: false, conflict, validActions, referenceActions: game.actions.slice(i), freedBans };
    }
    used.set(championKey(action.champion), action);
    validActions.push(action);
  }
  return { valid: true, validActions, referenceActions: [], freedBans };
}

export interface PickEdit {
  gameNumber: number;
  slot: number;
  champion: string;
}

export class EditError extends Error {}

/**
 * Returns a copy of `games` with exactly one pick replaced. The input is not modified.
 * Throws EditError if the slot does not exist, is a ban, or would not change anything.
 */
export function applyEdit(games: GameDraft[], edit: PickEdit): { games: GameDraft[]; original: DraftAction; edited: DraftAction } {
  const game = games.find((g) => g.gameNumber === edit.gameNumber);
  if (!game) throw new EditError(`game ${edit.gameNumber} is not part of the replayed games`);
  const original = game.actions.find((a) => a.slot === edit.slot);
  if (!original) throw new EditError(`game ${edit.gameNumber} has no slot ${edit.slot}`);
  if (original.kind !== 'pick') throw new EditError(`game ${edit.gameNumber} slot ${edit.slot} is a ban (${original.champion}); only picks can be replaced`);
  if (championKey(original.champion) === championKey(edit.champion)) {
    throw new EditError(`game ${edit.gameNumber} slot ${edit.slot} already picks ${original.champion}`);
  }
  const edited: DraftAction = { ...original, champion: edit.champion, edited: { originalChampion: original.champion } };
  const copy = games.map((g) =>
    g.gameNumber === edit.gameNumber ? { ...g, actions: g.actions.map((a) => (a.slot === edit.slot ? edited : a)) } : g,
  );
  return { games: copy, original, edited };
}

/** Champions that became locked and freed between two lockout sets. */
export function diffLockouts(before: Map<string, LockSource>, after: Map<string, LockSource>): { locked: LockSource[]; freed: LockSource[] } {
  const locked = [...after.entries()].filter(([k]) => !before.has(k)).map(([, v]) => v);
  const freed = [...before.entries()].filter(([k]) => !after.has(k)).map(([, v]) => v);
  return { locked, freed };
}
