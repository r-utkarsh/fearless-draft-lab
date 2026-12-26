import { parseCsv } from './csv.ts';
import { championKey } from './rules.ts';
import type { DraftKind, SeriesDrafts, Side } from './types.ts';

/**
 * Independent draft record (e.g. Leaguepedia pick/ban history), one row per action:
 * `game,slot,side,kind,champion,team[,match]`. Slot is the 1-based position in the draft. The optional
 * `match` column identifies the source match; a file may describe only one match.
 */
export interface ReferenceAction {
  gameNumber: number;
  slot: number;
  side: Side;
  kind: DraftKind;
  champion: string;
  team: string;
  match?: string;
}

export class ReferenceError extends Error {}

/**
 * Parses and validates a reference file. Rejects rows from more than one match, duplicate game/slot
 * rows, non-integer game or slot numbers and empty champions, so that match counts are never computed
 * on an ambiguous record.
 *
 * `maxGame` (blind mode): rows whose game number is an integer above it are dropped before any other
 * check, so hidden games cannot cause an error, appear in a message or reach the comparison. A row
 * whose game number cannot be read is still rejected, because it cannot be shown to be hidden; such an
 * error repeats only the unreadable game value. Visible rows get the full validation, with their line
 * numbers in the original file. Without `maxGame` the whole file is validated.
 */
export function parseReference(text: string, options: { maxGame?: number } = {}): ReferenceAction[] {
  const { maxGame } = options;
  const visible = parseCsv(text)
    .map((r, i) => ({ r, line: i + 2, gameNumber: Number(r.game) }))
    .filter(({ r, line, gameNumber }) => {
      if (maxGame === undefined) return true;
      if (!Number.isInteger(gameNumber) || gameNumber < 1) {
        throw new ReferenceError(`reference row ${line}: game must be a positive integer (got "${r.game}")`);
      }
      return gameNumber <= maxGame;
    });
  const lineOf: number[] = [];
  const rows = visible.map(({ r, line, gameNumber }): ReferenceAction => {
    lineOf.push(line);
    const side = r.side?.toLowerCase();
    const kind = r.kind?.toLowerCase();
    if ((side !== 'blue' && side !== 'red') || (kind !== 'pick' && kind !== 'ban')) {
      throw new ReferenceError(`reference row ${line}: expected side blue|red and kind pick|ban`);
    }
    const slot = Number(r.slot);
    if (!Number.isInteger(gameNumber) || gameNumber < 1 || !Number.isInteger(slot) || slot < 1) {
      throw new ReferenceError(`reference row ${line}: game and slot must be positive integers (got "${r.game}", "${r.slot}")`);
    }
    if (!r.champion?.trim()) throw new ReferenceError(`reference row ${line}: champion is empty`);
    const match = r.match?.trim() || undefined;
    return { gameNumber, slot, side, kind, champion: r.champion.trim(), team: r.team ?? '', match };
  });

  const matches = [...new Set(rows.map((r) => r.match).filter((m): m is string => m !== undefined))];
  if (matches.length > 1) {
    throw new ReferenceError(`reference mixes ${matches.length} matches (${matches.join('; ')}); keep exactly one match per file`);
  }
  if (matches.length === 1 && rows.some((r) => r.match === undefined)) {
    throw new ReferenceError('reference has rows without a match id next to rows with one; cannot tell which match they belong to');
  }
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    const key = `${r.gameNumber}:${r.slot}`;
    const prev = seen.get(key);
    if (prev !== undefined) {
      throw new ReferenceError(`reference has duplicate rows for game ${r.gameNumber} slot ${r.slot} (rows ${lineOf[prev]} and ${lineOf[i]}); refusing an ambiguous record`);
    }
    seen.set(key, i);
  });
  return rows;
}

export interface ReferenceComparison {
  gamesCompared: number[];
  /** Games whose feed and metadata sides agree: side, kind and champion are compared. */
  sideVerifiedGames: number[];
  compared: number;
  matched: number;
  blueTeamMatches: number;
  /**
   * Games whose feed and metadata sides disagree: side columns are inconclusive, so only kind and
   * champion in slot order are compared. The side agreement with each source is reported, not scored.
   */
  sideInconclusive: { gameNumber: number; compared: number; matchedKindChampion: number; refAgreesWithMeta: number; refAgreesWithFeed: number }[];
  discrepancies: string[];
}

const looseTeam = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Compares the reconstructed drafts with the reference for the given games. For side-verified games:
 * each slot's acting side, action kind and champion, plus the blue-side team name (loose match). For
 * games with a feed/metadata side conflict, only kind and champion are scored.
 */
export function compareWithReference(series: SeriesDrafts, reference: ReferenceAction[], gameNumbers: number[]): ReferenceComparison {
  const result: ReferenceComparison = { gamesCompared: [], sideVerifiedGames: [], compared: 0, matched: 0, blueTeamMatches: 0, sideInconclusive: [], discrepancies: [] };
  const { discrepancies } = result;
  for (const n of gameNumbers) {
    const game = series.games.find((g) => g.gameNumber === n);
    const ref = reference.filter((r) => r.gameNumber === n).sort((a, b) => a.slot - b.slot);
    if (!game || ref.length === 0) {
      discrepancies.push(`G${n}: ${!game ? 'no reconstructed draft' : 'no reference rows'}`);
      continue;
    }
    result.gamesCompared.push(n);
    const sideVerified = game.sideCheck === 'agree';
    const slots = Math.max(...game.actions.map(({ slot }) => slot), ...ref.map(({ slot }) => slot));

    if (sideVerified) {
      result.sideVerifiedGames.push(n);
      const blue = game.teams.find((t) => t.side === 'blue');
      const refBlue = ref.find((r) => r.side === 'blue')?.team ?? '';
      if (blue && refBlue && (looseTeam(blue.name).includes(looseTeam(refBlue)) || looseTeam(refBlue).includes(looseTeam(blue.name)))) {
        result.blueTeamMatches++;
      } else {
        discrepancies.push(`G${n}: blue side is ${blue?.name ?? '?'} in metadata, ${refBlue || '?'} in reference`);
      }
    }
    const inconclusive = { gameNumber: n, compared: 0, matchedKindChampion: 0, refAgreesWithMeta: 0, refAgreesWithFeed: 0 };
    for (let s = 1; s <= slots; s++) {
      const a = game.actions.find((x) => x.slot === s);
      const r = ref.find((x) => x.slot === s);
      // The independent record supplied these facts. Counting them here would compare it to itself.
      if (a?.source === 'independent-reference' || game.missingBans?.some(({ slot, confirmedEmpty }) => slot === s && confirmedEmpty)) continue;
      if (sideVerified) result.compared++;
      else inconclusive.compared++;
      if (!a || !r) {
        discrepancies.push(`G${n} slot ${s}: ${!a ? 'missing in reconstruction' : 'missing in reference'}`);
        continue;
      }
      const sameContent = a.kind === r.kind && championKey(a.champion) === championKey(r.champion);
      if (sideVerified) {
        if (a.metaSide === r.side && sameContent) result.matched++;
        else discrepancies.push(`G${n} slot ${s}: reconstructed ${a.metaSide ?? '?'} ${a.kind} ${a.champion}, reference ${r.side} ${r.kind} ${r.champion}`);
      } else {
        if (sameContent) inconclusive.matchedKindChampion++;
        else discrepancies.push(`G${n} slot ${s}: reconstructed ${a.kind} ${a.champion}, reference ${r.kind} ${r.champion} (side not compared)`);
        if (a.metaSide === r.side) inconclusive.refAgreesWithMeta++;
        if (a.feedSide === r.side) inconclusive.refAgreesWithFeed++;
      }
    }
    if (!sideVerified) result.sideInconclusive.push(inconclusive);
  }
  return result;
}
