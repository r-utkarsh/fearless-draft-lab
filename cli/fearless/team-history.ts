import { UsageError } from './args.ts';
import { buildPlayerHistories, type PlayerRef } from './history.ts';
import type { GameMeta, RosterRow } from './types.ts';
import type { TeamContext } from './workspace-types.ts';

export interface TeamHistorySource {
  games: GameMeta[];
  rosters: RosterRow[];
}

export function finishedGames(games: GameMeta[], before?: string): GameMeta[] {
  const cutoff = before ? Date.parse(before) : Infinity;
  return games.filter((game) => game.finished && game.sessionValid && Date.parse(game.startedAt) < cutoff);
}

export function teamContextFromHistory(source: TeamHistorySource, teamId: string, before?: string): TeamContext {
  const games = finishedGames(source.games, before).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const latest = games.find((game) => game.teams.some((team) => team.id === teamId));
  if (!latest) throw new UsageError('The selected team has no finished game before the history cutoff.');
  const players = new Map<string, PlayerRef>();
  for (const row of source.rosters) {
    if (row.gameId === latest.gameId && row.teamId === teamId) {
      players.set(row.playerId, { playerId: row.playerId, player: row.playerName.trim(), teamId });
    }
  }
  const cutoff = before ?? new Date(Date.parse(games[0].startedAt) + 1000).toISOString();
  const team = latest.teams.find((entry) => entry.id === teamId)!;
  const histories = buildPlayerHistories(source.rosters, games, { before: cutoff, players: [...players.values()] });
  return {
    team: { id: team.id, name: team.name },
    cutoff,
    patch: latest.patch || undefined,
    players: [...histories.values()],
  };
}
