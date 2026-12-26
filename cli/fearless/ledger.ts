import { draftRecoveryNotes } from './draft-recovery.ts';
import { onPatch, playerKey, type PlayerHistory } from './history.ts';
import { championKey, type LockSource } from './rules.ts';
import type { DraftAction, GameDraft, MetaTeam, Side } from './types.ts';

/**
 * Series ledger: what is left for each team before Game N of a hard-Fearless series.
 * Built only from Games 1..N-1 and pre-series history, so it never reads the game being prepared.
 * Every figure is prior familiarity (games played), not pick likelihood.
 */

export type Role = 'Top' | 'Jungle' | 'Mid' | 'Bot' | 'Support';
export const ROLES: Role[] = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'];

export interface LedgerInput {
  games: GameDraft[];
  targetGame: number;
  planTeam: MetaTeam;
  opponent: MetaTeam;
  planHistories: PlayerHistory[];
  opponentHistories: PlayerHistory[];
  patch?: string;
}

export interface LedgerOptions {
  /** Maximum series length (3 or 5). Defaults to 5. */
  bestOf?: number;
  /** Prior games on a champion before it counts as a comfort pick. Defaults to 2. */
  minGames?: number;
  /** Limit familiarity totals to games on this patch. Earlier series picks still lock. */
  historyPatch?: string;
  /** Coach-set roles keyed by player name (GRID rosters have no role column). */
  roles?: Record<string, Role>;
  /** How many ranked rows to keep in ban and pick lists. Defaults to 10. */
  limit?: number;
}

export interface BoardBan { slot: number; champion: string; phase?: 1 | 2; source?: DraftAction['source'] }
export interface BoardPick { slot: number; champion: string; player?: string; role?: Role }
export interface BoardTeam { teamId: string; teamName: string; side?: Side; bans: BoardBan[]; picks: BoardPick[] }
export interface BoardGame { gameNumber: number; patch?: string; winnerTeamId?: string; teams: BoardTeam[]; draftNotes?: string[] }

export interface PoolEntry {
  champion: string;
  count: number;
  /** count / player's prior games. */
  share: number;
  lastPlayedAt?: string;
  lastPatch?: string;
  /** The earlier-game pick that locked the champion for both teams. */
  lockedBy?: LockSource;
}

export interface PlayerPool {
  playerId: string;
  player: string;
  teamId: string;
  role?: Role;
  /** Prior finished games before the series cutoff. */
  games: number;
  /** Fewer than 10 prior games: treat shares as anecdotes. */
  thin: boolean;
  comfort: PoolEntry[];
  remaining: number;
  /** Share of the player's prior games on comfort picks that are still available. */
  remainingShare: number;
  /** Share of the player's prior games on comfort picks already locked in this series. */
  lockedShare: number;
  seriesPicks: { gameNumber: number; champion: string }[];
}

export interface TeamPools {
  team: MetaTeam;
  players: PlayerPool[];
  comfort: number;
  remaining: number;
}

export interface BanPressure {
  champion: string;
  teamId: string;
  teamName: string;
  games: number[];
  firstPhaseGames: number[];
  repeated: boolean;
  /** Picked earlier in the series, so it no longer needs a ban. */
  locked: boolean;
  /** The other team's player with the highest prior share on the champion (familiarity, not intent). */
  target?: { player: string; count: number; games: number };
}

export interface BanCandidate {
  champion: string;
  /** Sum over the target team's players of their prior-game share on this still-available comfort pick. */
  impact: number;
  affected: { player: string; role?: Role; count: number; games: number; remainingBefore: number }[];
  /** The banning team's own prior share: a ban also removes the champion for them in that game. */
  ownShare: number;
  bannedEarlier: { gameNumber: number; teamName: string }[];
}

export type PickKind = 'deny' | 'save' | 'contested' | 'neutral';

export interface PickValue {
  champion: string;
  /** Our players' prior share on the champion: comfort we can no longer use after picking it. */
  cost: number;
  /** Opponent players' prior share on the champion: comfort they lose once it is picked. */
  denial: number;
  owner?: { player: string; role?: Role; count: number; games: number };
  rival?: { player: string; role?: Role; count: number; games: number };
  kind: PickKind;
}

export interface Ledger {
  targetGame: number;
  bestOf: number;
  /** Games that can still follow the target game. 0 means nothing carries forward. */
  gamesAfterTarget: number;
  minGames: number;
  patch?: string;
  historyPatch?: string;
  board: BoardGame[];
  locked: LockSource[];
  pools: [TeamPools, TeamPools];
  banPressure: BanPressure[];
  /** Bans against the opponent, ranked by the share of their remaining comfort removed. */
  banTargets: BanCandidate[];
  /** The same ranking against the planning team: what they can take from us. */
  exposure: BanCandidate[];
  pickValues: PickValue[];
}

/**
 * A combined share is a sum of count / games fractions. Floating-point sums of equal totals can differ
 * (4/85 + 7/85 ends 3e-17 below 11/85), so rankings and the high-use threshold compare exact fractions.
 */
export interface Fraction { num: bigint; den: bigint }

const ZERO: Fraction = { num: 0n, den: 1n };
const HIGH_SHARE_FRACTION: Fraction = { num: 15n, den: 100n };

/** A share at or above this marks a champion as a meaningful part of a player's games. */
export const HIGH_SHARE = Number(HIGH_SHARE_FRACTION.num) / Number(HIGH_SHARE_FRACTION.den);

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** Adds count / games to a fraction. Zero games add nothing, as in `share`. */
export function addShare(total: Fraction, count: number, games: number): Fraction {
  if (!count || !games) return total;
  const den = total.den * BigInt(games);
  const num = total.num * BigInt(games) + BigInt(count) * total.den;
  const divisor = gcd(num, den);
  return { num: num / divisor, den: den / divisor };
}

function compareFractions(a: Fraction, b: Fraction): number {
  const difference = a.num * b.den - b.num * a.den;
  return difference > 0n ? 1 : difference < 0n ? -1 : 0;
}

const larger = (a: Fraction, b: Fraction) => (compareFractions(a, b) >= 0 ? a : b);
const toNumber = (value: Fraction) => Number(value.num) / Number(value.den);

function shareFraction(histories: PlayerHistory[], champion: string): Fraction {
  return histories.reduce((sum, history) => addShare(sum, history.champions.get(championKey(champion))?.count ?? 0, history.games), ZERO);
}

function lockoutsOf(games: GameDraft[]): Map<string, LockSource> {
  const lockouts = new Map<string, LockSource>();
  for (const game of [...games].sort((a, b) => a.gameNumber - b.gameNumber)) {
    for (const action of game.actions) {
      const key = championKey(action.champion);
      if (action.kind !== 'pick' || lockouts.has(key)) continue;
      lockouts.set(key, {
        champion: action.champion, gameNumber: game.gameNumber, slot: action.slot,
        teamId: action.teamId, teamName: action.teamName, player: action.player, edited: action.edited !== undefined,
      });
    }
  }
  return lockouts;
}

function share(history: PlayerHistory, champion: string): number {
  const count = history.champions.get(championKey(champion))?.count ?? 0;
  return history.games > 0 ? count / history.games : 0;
}

function roleOf(roles: Record<string, Role> | undefined, player: string | undefined): Role | undefined {
  if (!roles || !player) return undefined;
  const key = playerKey(player);
  return Object.entries(roles).find(([name]) => playerKey(name) === key)?.[1];
}

function buildBoard(games: GameDraft[], roles: LedgerOptions['roles']): BoardGame[] {
  return games.map((game) => {
    const teams = game.teams.map((team) => {
      const actions = game.actions.filter((action) => action.teamId === team.id);
      const bans = actions.filter((action) => action.kind === 'ban')
        .map((action): BoardBan => ({
          slot: action.slot, champion: action.champion,
          ...(!game.banOrderDisputed && { phase: action.slot <= 6 ? 1 : 2 }),
          ...(action.source && { source: action.source }),
        }));
      const picks = actions.filter((action) => action.kind === 'pick')
        .map((action): BoardPick => ({ slot: action.slot, champion: action.champion, player: action.player, role: roleOf(roles, action.player) }));
      return { teamId: team.id, teamName: team.name, side: team.side, bans, picks };
    });
    const draftNotes = draftRecoveryNotes(game);
    return { gameNumber: game.gameNumber, patch: game.patch, winnerTeamId: game.winnerTeamId, teams, ...(draftNotes && { draftNotes }) };
  });
}

function buildPools(team: MetaTeam, histories: PlayerHistory[], games: GameDraft[], lockouts: Map<string, LockSource>, options: Required<Pick<LedgerOptions, 'minGames'>> & LedgerOptions): TeamPools {
  const players = histories.map((history): PlayerPool => {
    const comfort = [...history.champions.entries()]
      .filter(([, c]) => c.count >= options.minGames)
      .map(([key, c]): PoolEntry => ({
        champion: c.champion, count: c.count, share: history.games ? c.count / history.games : 0,
        lastPlayedAt: c.lastPlayedAt, lastPatch: c.lastPatch, lockedBy: lockouts.get(key),
      }))
      .sort((a, b) => b.count - a.count || a.champion.localeCompare(b.champion));
    const open = comfort.filter((entry) => !entry.lockedBy);
    const seriesPicks = games.flatMap((game) => game.actions
      .filter((action) => action.kind === 'pick' && action.teamId === team.id && action.player && playerKey(action.player) === playerKey(history.player))
      .map((action) => ({ gameNumber: game.gameNumber, champion: action.champion })));
    return {
      playerId: history.playerId, player: history.player, teamId: team.id, role: roleOf(options.roles, history.player),
      games: history.games, thin: history.games < 10, comfort,
      remaining: open.length,
      remainingShare: open.reduce((sum, entry) => sum + entry.share, 0),
      lockedShare: comfort.filter((entry) => entry.lockedBy).reduce((sum, entry) => sum + entry.share, 0),
      seriesPicks,
    };
  });
  if (options.roles) {
    const order = (pool: PlayerPool) => pool.role ? ROLES.indexOf(pool.role) : ROLES.length;
    players.sort((a, b) => order(a) - order(b));
  }
  return {
    team, players,
    comfort: players.reduce((sum, player) => sum + player.comfort.length, 0),
    remaining: players.reduce((sum, player) => sum + player.remaining, 0),
  };
}

function buildBanPressure(games: GameDraft[], input: LedgerInput, lockouts: Map<string, LockSource>): BanPressure[] {
  const byKey = new Map<string, BanPressure>();
  for (const game of games) {
    for (const action of game.actions) {
      if (action.kind !== 'ban') continue;
      const key = action.teamId + '|' + championKey(action.champion);
      const entry = byKey.get(key) ?? {
        champion: action.champion, teamId: action.teamId, teamName: action.teamName,
        games: [], firstPhaseGames: [], repeated: false, locked: lockouts.has(championKey(action.champion)),
      };
      if (!entry.games.includes(game.gameNumber)) entry.games.push(game.gameNumber);
      if (!game.banOrderDisputed && action.slot <= 6 && !entry.firstPhaseGames.includes(game.gameNumber)) entry.firstPhaseGames.push(game.gameNumber);
      entry.repeated = entry.games.length > 1;
      byKey.set(key, entry);
    }
  }
  for (const entry of byKey.values()) {
    const others = entry.teamId === input.planTeam.id ? input.opponentHistories : input.planHistories;
    const best = others
      .map((history) => ({ player: history.player, count: history.champions.get(championKey(entry.champion))?.count ?? 0, games: history.games }))
      .filter((usage) => usage.count > 0)
      .sort((a, b) => b.count / b.games - a.count / a.games || a.player.localeCompare(b.player))[0];
    if (best) entry.target = best;
  }
  return [...byKey.values()].sort((a, b) =>
    Number(b.repeated) - Number(a.repeated) || b.firstPhaseGames.length - a.firstPhaseGames.length ||
    b.games.length - a.games.length || a.games[0] - b.games[0] || a.champion.localeCompare(b.champion));
}

function rankBans(target: TeamPools, own: PlayerHistory[], games: GameDraft[], limit: number): BanCandidate[] {
  const candidates = new Map<string, BanCandidate>();
  const impacts = new Map<BanCandidate, Fraction>();
  for (const pool of target.players) {
    for (const entry of pool.comfort) {
      if (entry.lockedBy) continue;
      const key = championKey(entry.champion);
      const candidate = candidates.get(key) ?? { champion: entry.champion, impact: 0, affected: [], ownShare: 0, bannedEarlier: [] };
      impacts.set(candidate, addShare(impacts.get(candidate) ?? ZERO, entry.count, pool.games));
      candidate.affected.push({ player: pool.player, role: pool.role, count: entry.count, games: pool.games, remainingBefore: pool.remaining });
      candidates.set(key, candidate);
    }
  }
  for (const [key, candidate] of candidates) {
    candidate.impact = toNumber(impacts.get(candidate)!);
    candidate.ownShare = own.reduce((sum, history) => sum + share(history, candidate.champion), 0);
    candidate.affected.sort((a, b) => b.count / b.games - a.count / a.games);
    candidate.bannedEarlier = games.flatMap((game) => game.actions
      .filter((action) => action.kind === 'ban' && championKey(action.champion) === key)
      .map((action) => ({ gameNumber: game.gameNumber, teamName: action.teamName })));
  }
  return [...candidates.values()]
    .sort((a, b) => compareFractions(impacts.get(b)!, impacts.get(a)!) || b.affected.length - a.affected.length || a.champion.localeCompare(b.champion))
    .slice(0, limit);
}

function topUser(histories: PlayerHistory[], champion: string, roles: LedgerOptions['roles']) {
  return histories
    .map((history) => ({ player: history.player, role: roleOf(roles, history.player), count: history.champions.get(championKey(champion))?.count ?? 0, games: history.games }))
    .filter((usage) => usage.count > 0)
    .sort((a, b) => b.count / b.games - a.count / a.games || a.player.localeCompare(b.player))[0];
}

/** Classifies a pick by each team's exact combined share against HIGH_SHARE. */
export function pickKind(cost: Fraction, denial: Fraction): PickKind {
  const costly = compareFractions(cost, HIGH_SHARE_FRACTION) >= 0;
  const denying = compareFractions(denial, HIGH_SHARE_FRACTION) >= 0;
  if (costly && denying) return 'contested';
  if (denying) return 'deny';
  if (costly) return 'save';
  return 'neutral';
}

function rankPicks(input: LedgerInput, pools: [TeamPools, TeamPools], lockouts: Map<string, LockSource>, options: LedgerOptions, limit: number): PickValue[] {
  const champions = new Map<string, string>();
  for (const pool of pools) {
    for (const player of pool.players) {
      for (const entry of player.comfort) if (!entry.lockedBy) champions.set(championKey(entry.champion), entry.champion);
    }
  }
  const peaks = new Map<PickValue, Fraction>();
  const values = [...champions].filter(([key]) => !lockouts.has(key)).map(([, champion]): PickValue => {
    const cost = shareFraction(input.planHistories, champion);
    const denial = shareFraction(input.opponentHistories, champion);
    const value: PickValue = {
      champion, cost: toNumber(cost), denial: toNumber(denial), kind: pickKind(cost, denial),
      owner: topUser(input.planHistories, champion, options.roles),
      rival: topUser(input.opponentHistories, champion, options.roles),
    };
    peaks.set(value, larger(cost, denial));
    return value;
  });
  return values
    .sort((a, b) => compareFractions(peaks.get(b)!, peaks.get(a)!) || a.champion.localeCompare(b.champion))
    .slice(0, limit * 2);
}

export function buildLedger(input: LedgerInput, options: LedgerOptions = {}): Ledger {
  const bestOf = options.bestOf ?? 5;
  const minGames = options.minGames ?? 2;
  const limit = options.limit ?? 10;
  const { historyPatch } = options;
  const scoped = historyPatch ? {
    ...input,
    planHistories: input.planHistories.map((history) => onPatch(history, historyPatch)),
    opponentHistories: input.opponentHistories.map((history) => onPatch(history, historyPatch)),
  } : input;
  const resolved = { ...options, minGames };
  const games = input.games.filter((game) => game.gameNumber < input.targetGame).sort((a, b) => a.gameNumber - b.gameNumber);
  const lockouts = lockoutsOf(games);
  const pools: [TeamPools, TeamPools] = [
    buildPools(input.planTeam, scoped.planHistories, games, lockouts, resolved),
    buildPools(input.opponent, scoped.opponentHistories, games, lockouts, resolved),
  ];
  return {
    targetGame: input.targetGame,
    bestOf,
    gamesAfterTarget: Math.max(0, bestOf - input.targetGame),
    minGames,
    patch: input.patch,
    historyPatch,
    board: buildBoard(games, options.roles),
    locked: [...lockouts.values()],
    pools,
    banPressure: buildBanPressure(games, scoped, lockouts),
    banTargets: rankBans(pools[1], scoped.planHistories, games, limit),
    exposure: rankBans(pools[0], scoped.opponentHistories, games, limit),
    pickValues: rankPicks(scoped, pools, lockouts, options, limit),
  };
}
