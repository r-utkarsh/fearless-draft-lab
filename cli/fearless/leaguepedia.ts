/**
 * Pure helpers for turning Leaguepedia Cargo rows (PicksAndBansS7 joined to ScoreboardGames) into a
 * one-match reference CSV. Network access lives in `cli/leaguepedia-reference.ts`.
 *
 * Leaguepedia stores each team's bans and picks in order; interleaving them into slots 1-20 uses
 * the standard tournament draft order (B1 R1 B2 R2 B3 R3 / B R R B B R / R4 B4 R5 B5 / R B B R).
 */
import { toCsvLine } from './csv.ts';

export const SLOT_FIELDS: [string, 'blue' | 'red', 'ban' | 'pick'][] = [
  ['Team1Ban1', 'blue', 'ban'], ['Team2Ban1', 'red', 'ban'], ['Team1Ban2', 'blue', 'ban'],
  ['Team2Ban2', 'red', 'ban'], ['Team1Ban3', 'blue', 'ban'], ['Team2Ban3', 'red', 'ban'],
  ['Team1Pick1', 'blue', 'pick'], ['Team2Pick1', 'red', 'pick'], ['Team2Pick2', 'red', 'pick'],
  ['Team1Pick2', 'blue', 'pick'], ['Team1Pick3', 'blue', 'pick'], ['Team2Pick3', 'red', 'pick'],
  ['Team2Ban4', 'red', 'ban'], ['Team1Ban4', 'blue', 'ban'], ['Team2Ban5', 'red', 'ban'],
  ['Team1Ban5', 'blue', 'ban'], ['Team2Pick4', 'red', 'pick'], ['Team1Pick4', 'blue', 'pick'],
  ['Team1Pick5', 'blue', 'pick'], ['Team2Pick5', 'red', 'pick'],
];

/**
 * One Cargo result row. `MatchId` is Leaguepedia's stable match identifier; `GN` is the game number in that match.
 * `Team1`/`Team2` come from PicksAndBansS7 and follow draft order (Team1 drafts first). `Blue`/`Red` are the
 * map sides from ScoreboardGames. Since First Selection (2026) the first drafter can be the red side.
 */
export type CargoGame = Record<string, string>;

export interface MatchSummary {
  matchId: string;
  teams: string;
  games: number[];
  overviewPage: string;
}

export class MatchSelectionError extends Error {}

export function summarizeMatches(rows: CargoGame[]): MatchSummary[] {
  const by = new Map<string, CargoGame[]>();
  for (const r of rows) {
    const id = r.MatchId?.trim();
    if (!id) throw new MatchSelectionError(`Leaguepedia row for game ${r.GameId ?? '?'} has no MatchId; cannot tell which match it belongs to`);
    by.set(id, [...(by.get(id) ?? []), r]);
  }
  return [...by.entries()].map(([matchId, games]) => ({
    matchId,
    teams: [...new Set(games.flatMap((g) => [g.Team1, g.Team2]))].sort().join(' vs '),
    games: games.map((g) => Number(g.GN)).sort((a, b) => a - b),
    overviewPage: [...new Set(games.map((g) => g.OP))].join('; '),
  }));
}

/**
 * Selects the rows of exactly one match. With several matches and no `matchId`, throws and lists the
 * candidates (ids, teams and game numbers only; no champions). Rejects repeated or invalid game numbers.
 */
export function selectMatch(rows: CargoGame[], matchId?: string): { match: MatchSummary; games: CargoGame[] } {
  const summaries = summarizeMatches(rows);
  if (summaries.length === 0) throw new MatchSelectionError('the query returned no games');
  if (!matchId && summaries.length > 1) {
    const list = summaries.map((s) => `  ${s.matchId}  (${s.teams}; games ${s.games.join(',')})`).join('\n');
    throw new MatchSelectionError(`the query returned ${summaries.length} matches; pass --match <MatchId> to choose one:\n${list}`);
  }
  const chosen = matchId ? summaries.find((s) => s.matchId === matchId) : summaries[0];
  if (!chosen) throw new MatchSelectionError(`--match "${matchId}" is not among: ${summaries.map((s) => s.matchId).join('; ')}`);
  const games = rows.filter((r) => r.MatchId.trim() === chosen.matchId).sort((a, b) => Number(a.GN) - Number(b.GN));
  const numbers = games.map((g) => Number(g.GN));
  if (numbers.some((n) => !Number.isInteger(n) || n < 1)) throw new MatchSelectionError(`match ${chosen.matchId} has an invalid game number: ${numbers.join(',')}`);
  const dup = numbers.find((n, i) => numbers.indexOf(n) !== i);
  if (dup !== undefined) throw new MatchSelectionError(`match ${chosen.matchId} has game ${dup} more than once; refusing an ambiguous record`);
  return { match: chosen, games };
}

/**
 * Reference CSV text (`game,slot,side,kind,champion,team,match`) for the selected match's games. The side
 * column is the acting team's map side when the scoreboard sides are present, otherwise the traditional
 * draft-order side (first drafter = blue), which only holds before First Selection.
 */
export function referenceCsv(match: MatchSummary, games: CargoGame[]): string {
  const lines = [toCsvLine(['game', 'slot', 'side', 'kind', 'champion', 'team', 'match'])];
  for (const g of games) {
    SLOT_FIELDS.forEach(([field, order, kind], i) => {
      const team = order === 'blue' ? g.Team1 : g.Team2;
      const side = g.Blue && g.Red ? (team === g.Blue ? 'blue' : team === g.Red ? 'red' : '') : order;
      if (!side) throw new MatchSelectionError(`game ${g.GN}: drafting team ${team} is neither scoreboard side (${g.Blue} / ${g.Red})`);
      lines.push(toCsvLine([g.GN, i + 1, side, kind, g[field] ?? '', team, match.matchId]));
    });
  }
  return `${lines.join('\n')}\n`;
}
