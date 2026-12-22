import { resolveChampion, type ChampionCatalog } from './champions.ts';
import { playerKey } from './history.ts';
import { championKey, checkAction, type LockSource } from './rules.ts';
import type { DraftAction, DraftKind, GameDraft, MetaTeam, Side } from './types.ts';
import type { WorkspaceInput } from './workspace-core.ts';
import type { TeamContext } from './workspace-types.ts';

/**
 * An upcoming or live series typed in by the coach, game by game. Nothing here comes from a feed,
 * so it is checked against the same hard-Fearless rules as recorded drafts before it is analysed.
 */

export interface ManualPick { player: string; champion: string }
export interface ManualTeamDraft { bans: string[]; picks: ManualPick[] }

export interface ManualGame {
  /**
   * The team that drafts first (bans 1, 3, 5 and pick 1, slot order of the traditional blue side).
   * Under First Selection (from 2026) this can be the red-side team, so it records draft order only.
   */
  blueTeamId: string;
  winnerTeamId?: string;
  /** Keyed by team id. Up to five bans and five picks per team, in that team's draft order. */
  drafts: Record<string, ManualTeamDraft>;
}

export interface ManualSeries {
  teams: [MetaTeam, MetaTeam];
  bestOf: number;
  games: ManualGame[];
}

export interface ManualIssue {
  gameNumber: number;
  teamId: string;
  kind: DraftKind;
  /** 0-based position in the team's ban or pick list. */
  index: number;
  message: string;
}

/** Standard pro draft order: the n-th ban or pick of a side goes to these draft slots. */
const SLOTS: Record<Side, Record<DraftKind, number[]>> = {
  blue: { ban: [1, 3, 5, 14, 16], pick: [7, 10, 11, 18, 19] },
  red: { ban: [2, 4, 6, 13, 15], pick: [8, 9, 12, 17, 20] },
};

export const MANUAL_SERIES_ID = 'manual';

export function emptyManualGame(teams: [MetaTeam, MetaTeam], blueTeamId: string): ManualGame {
  const draft = (): ManualTeamDraft => ({ bans: ['', '', '', '', ''], picks: Array.from({ length: 5 }, () => ({ player: '', champion: '' })) });
  return { blueTeamId, drafts: { [teams[0].id]: draft(), [teams[1].id]: draft() } };
}

/**
 * Turns the typed-in games into validated drafts. Unknown champions and actions that break hard
 * Fearless (a champion picked in an earlier game, or used twice in one game) are reported and left
 * out, so the rest of the series can still be analysed.
 */
export function manualDrafts(series: ManualSeries, options: { catalog?: ChampionCatalog; patch?: string } = {}): { games: GameDraft[]; issues: ManualIssue[] } {
  const issues: ManualIssue[] = [];
  const lockouts = new Map<string, LockSource>();
  const games: GameDraft[] = [];
  series.games.forEach((game, i) => {
    const gameNumber = i + 1;
    const blue = series.teams.find((team) => team.id === game.blueTeamId) ?? series.teams[0];
    const red = series.teams.find((team) => team.id !== blue.id)!;
    const candidates: (DraftAction & { index: number })[] = [];
    for (const [team, side] of [[blue, 'blue'], [red, 'red']] as const) {
      const draft = game.drafts[team.id] ?? { bans: [], picks: [] };
      const add = (kind: DraftKind, index: number, input: string, player?: string) => {
        const text = input.trim();
        if (!text) return;
        let champion = text;
        if (options.catalog) {
          const resolved = resolveChampion(options.catalog, text);
          if (!resolved.ok) {
            const hint = resolved.suggestions.length ? ' Did you mean ' + resolved.suggestions.join(', ') + '?' : '';
            issues.push({ gameNumber, teamId: team.id, kind, index, message: text + ' is not a known champion.' + hint });
            return;
          }
          champion = resolved.name;
        }
        if (index >= 5) {
          issues.push({ gameNumber, teamId: team.id, kind, index, message: 'A team has at most five ' + kind + 's per game.' });
          return;
        }
        candidates.push({
          slot: SLOTS[side][kind][index], kind, teamId: team.id, teamName: team.name, champion,
          metaSide: side, feedSide: side, player: player?.trim() || undefined, index,
        });
      };
      draft.bans.forEach((champion, index) => add('ban', index, champion));
      const players = new Map<string, number>();
      draft.picks.forEach((pick, index) => {
        add('pick', index, pick.champion, pick.player);
        if (!pick.champion.trim()) return;
        if (!pick.player.trim()) {
          issues.push({ gameNumber, teamId: team.id, kind: 'pick', index, message: 'Choose who played ' + pick.champion.trim() + '.' });
          return;
        }
        const key = playerKey(pick.player);
        if (players.has(key)) issues.push({ gameNumber, teamId: team.id, kind: 'pick', index, message: pick.player.trim() + ' already has a pick in this game.' });
        players.set(key, index);
      });
    }
    candidates.sort((a, b) => a.slot - b.slot);
    const used = new Map<string, DraftAction>();
    const actions: DraftAction[] = [];
    for (const { index, ...action } of candidates) {
      const conflict = checkAction(action, gameNumber, lockouts, used);
      if (conflict) {
        const message = conflict.reason === 'fearless-locked'
          ? action.champion + ' was picked in Game ' + conflict.lockedBy!.gameNumber + ' by ' + conflict.lockedBy!.teamName + ', so it is locked for both teams.'
          : action.champion + ' is already ' + (conflict.earlierAction!.kind === 'ban' ? 'banned' : 'picked') + ' in this game.';
        issues.push({ gameNumber, teamId: action.teamId, kind: action.kind, index, message });
        continue;
      }
      used.set(championKey(action.champion), action);
      actions.push(action);
    }
    for (const action of actions) {
      if (action.kind === 'pick') {
        lockouts.set(championKey(action.champion), {
          champion: action.champion, gameNumber, slot: action.slot, teamId: action.teamId,
          teamName: action.teamName, player: action.player, edited: false,
        });
      }
    }
    games.push({
      gameNumber, gameId: 'M-' + gameNumber, patch: options.patch,
      teams: [{ ...blue, side: 'blue' }, { ...red, side: 'red' }],
      winnerTeamId: game.winnerTeamId, actions, status: 'ok', sideCheck: 'agree', issues: [],
    });
  });
  return { games, issues };
}

/** The analysis input for the next game of a typed-in series, as seen by `planTeamId`. */
export function manualWorkspace(
  series: ManualSeries,
  contexts: TeamContext[],
  catalog: ChampionCatalog,
  planTeamId: string,
): { input: WorkspaceInput; issues: ManualIssue[] } {
  const plan = contexts.find((context) => context.team.id === planTeamId);
  const opponent = contexts.find((context) => context.team.id !== planTeamId);
  if (!plan || !opponent) throw new Error('Choose two different teams.');
  const patch = plan.patch ?? opponent.patch;
  const { games, issues } = manualDrafts(series, { catalog, patch });
  for (const game of games) {
    if (!game.actions.some((action) => action.kind === 'pick') && !issues.some((issue) => issue.gameNumber === game.gameNumber)) {
      issues.push({ gameNumber: game.gameNumber, teamId: planTeamId, kind: 'pick', index: 0, message: 'Enter at least one pick before using this game for preparation.' });
    }
  }
  return {
    issues,
    input: {
      series: { seriesId: MANUAL_SERIES_ID, session: 1, games, reversalsApplied: 0, issues: [] },
      planTeam: plan.team,
      opponent: opponent.team,
      targetGame: games.length + 1,
      blind: true,
      patch,
      historyCutoff: plan.cutoff,
      ledgerOptions: { bestOf: series.bestOf },
      planHistories: plan.players,
      opponentHistories: opponent.players,
      catalog,
    },
  };
}
