import { championKey } from './rules.ts';
import type { GameMeta, RosterRow } from './types.ts';

export interface ChampionCount {
  champion: string;
  count: number;
  /** Start time (ISO) of the latest counted game on this champion. */
  lastPlayedAt?: string;
  /** Patch of that latest game. */
  lastPatch?: string;
}

export interface UsageCounts {
  /** Distinct finished, valid games before the cutoff in which the player has a recorded champion. */
  games: number;
  champions: Map<string, ChampionCount>;
}

export interface PlayerHistory extends UsageCounts {
  playerId: string;
  player: string;
  teamId: string;
  patches?: Map<string, UsageCounts>;
}

export interface PlayerRef {
  playerId: string;
  player: string;
  teamId: string;
}

function countUsage(history: UsageCounts, champion: string, key: string, game: GameMeta) {
  history.games++;
  const count = history.champions.get(key) ?? { champion, count: 0 };
  count.count++;
  if (!count.lastPlayedAt || Date.parse(game.startedAt) > Date.parse(count.lastPlayedAt)) {
    count.lastPlayedAt = game.startedAt;
    count.lastPatch = game.patch || undefined;
  }
  history.champions.set(key, count);
}

/**
 * Counts which champions each player used in finished, session-valid games that started before
 * `before` (ISO timestamp). Rosters carry no role column, so these are player-champion counts,
 * not role counts. A row without a champion name is skipped: that game counts neither as one of the
 * player's games nor for any champion, so shares cover games with a known champion.
 */
export function buildPlayerHistories(
  rosters: RosterRow[],
  games: GameMeta[],
  options: { before: string; players: PlayerRef[] },
): Map<string, PlayerHistory> {
  const cutoff = Date.parse(options.before);
  const eligible = new Map(
    games.filter((g) => g.finished && g.sessionValid && Date.parse(g.startedAt) < cutoff).map((g) => [g.gameId, g]),
  );
  const result = new Map<string, PlayerHistory>();
  for (const p of options.players) {
    result.set(p.playerId, { ...p, games: 0, champions: new Map() });
  }
  const seen = new Set<string>();
  for (const r of rosters) {
    const h = result.get(r.playerId);
    const champion = r.champion.trim();
    const key = championKey(champion);
    if (!h || !key || !eligible.has(r.gameId)) continue;
    const dedupe = `${r.playerId}|${r.gameId}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const game = eligible.get(r.gameId)!;
    countUsage(h, champion, key, game);
    if (game.patch) {
      const patches = h.patches ??= new Map();
      const usage = patches.get(game.patch) ?? { games: 0, champions: new Map() };
      countUsage(usage, champion, key, game);
      patches.set(game.patch, usage);
    }
  }
  return result;
}

export function onPatch(history: PlayerHistory, patch: string): PlayerHistory {
  const usage = history.patches?.get(patch) ?? { games: 0, champions: new Map() };
  return { ...history, ...usage };
}

/** Compare player names with a trimmed, case-folded key. */
export function playerKey(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function championCount(history: PlayerHistory | undefined, champion: string): number {
  return history?.champions.get(championKey(champion))?.count ?? 0;
}

export function topChampions(history: PlayerHistory, limit: number): ChampionCount[] {
  return [...history.champions.values()].sort((a, b) => b.count - a.count || a.champion.localeCompare(b.champion)).slice(0, limit);
}
