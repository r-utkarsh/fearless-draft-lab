import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { parseCsv } from './csv.ts';
import type { FeedDraftAction, FeedEvent, GameMeta, RosterRow, Side } from './types.ts';

/**
 * Reads GRID data in place from STL_DATA_DIR. Nothing is copied or cached into the project.
 */

const KEEP_TYPES = new Set([
  'grid-started-feed',
  'team-picked-character',
  'team-banned-character',
  'team-!picked-character',
  'team-!banned-character',
  'series-started-game',
  'series-!started-game',
  'team-won-game',
  'series-ended-game',
]);

export function resolveDataDir(flag?: string): string {
  const dir = flag ?? process.env.STL_DATA_DIR ?? path.resolve('..', 'stl-hackathon-2026-grid-starter');
  if (!fs.existsSync(path.join(dir, 'lol', 'series.csv'))) {
    throw new Error(`GRID data not found at ${dir}. Set STL_DATA_DIR or pass --data <path>.`);
  }
  return dir;
}

export interface SeriesIndexRow {
  seriesId: string;
  event: string;
  stage: string;
  scheduledStart: string;
  teams: string;
  file: string;
}

const readCsv = (dir: string, rel: string) => parseCsv(fs.readFileSync(path.join(dir, rel), 'utf8'));
const truthy = (v: string | undefined) => /^(true|1)$/i.test(v ?? '');
const side = (v: string | undefined): Side | undefined => (v === 'blue' || v === 'red' ? v : undefined);

export function loadSeriesIndex(dir: string): SeriesIndexRow[] {
  return readCsv(dir, 'lol/series.csv').map((r) => ({
    seriesId: r.series_id,
    event: r.event,
    stage: r.stage,
    scheduledStart: r.scheduled_start,
    teams: r.teams,
    file: r.file,
  }));
}

export function loadGames(dir: string): GameMeta[] {
  return readCsv(dir, 'meta/games.csv')
    .filter((r) => r.title === 'lol')
    .map((r) => ({
      seriesId: r.series_id,
      gameId: r.game_id,
      gameNumber: Number(r.game_number),
      patch: r.patch,
      startedAt: r.started_at,
      finished: truthy(r.finished),
      sessionValid: truthy(r.session_valid),
      session: Number(r.session || '1'),
      winnerTeamId: r.winner_team_id,
      teams: [
        { id: r.team1_id, name: r.team1_name, side: side(r.team1_side) },
        { id: r.team2_id, name: r.team2_name, side: side(r.team2_side) },
      ],
    }));
}

/** Raw `meta/characters.csv` rows (champion validation fallback; see champions.ts). */
export function loadCharacterRows(dir: string): Record<string, string>[] {
  return readCsv(dir, 'meta/characters.csv');
}

export function loadRosters(dir: string): RosterRow[] {
  // `inactive` rows list a substitute who did not play that game (they never carry a champion).
  return readCsv(dir, 'meta/rosters.csv')
    .filter((r) => r.title === 'lol' && r.participation_status !== 'inactive')
    .map((r) => ({
      seriesId: r.series_id,
      gameId: r.game_id,
      gameNumber: Number(r.game_number),
      teamId: r.team_id,
      teamName: r.team_name,
      playerId: r.player_id,
      playerName: r.player_name.trim(),
      champion: r.character_name,
      session: Number(r.session || '1'),
    }));
}

interface RawEvent {
  id: string;
  type: string;
  actor?: { id?: string; state?: { name?: string; side?: string } };
  target?: { id?: string; state?: { name?: string } };
  includesFullState?: boolean;
  seriesState?: { format?: unknown; games?: RawSnapshotGame[] };
  seriesStateDelta?: { games?: { id?: string; draftActions?: { sequenceNumber?: number }[] }[] };
  revertedEventId?: string;
}

interface RawSnapshotGame {
  id?: string;
  teams?: { id?: string; name?: string; side?: string }[];
  draftActions?: {
    sequenceNumber?: number;
    type?: string;
    drafter?: { id?: string };
    draftable?: { id?: string; name?: string };
  }[];
}

function gameStartDraft(event: RawEvent, envelopeSequence: number, occurredAt: string): FeedDraftAction[] | undefined {
  if (event.type !== 'series-started-game' || event.includesFullState !== true || !event.target?.id) return;
  const games = event.seriesState?.games?.filter((game) => game.id === event.target!.id);
  if (games?.length !== 1) return;
  const game = games[0];
  if (!game.draftActions?.length) return;
  const actions: FeedDraftAction[] = [];
  for (const action of game.draftActions) {
    const team = game.teams?.find((team) => team.id === action.drafter?.id);
    const { draftable, sequenceNumber, type } = action;
    if (!team?.id || !draftable?.id || !draftable.name || !Number.isInteger(sequenceNumber) || (type !== 'ban' && type !== 'pick')) return;
    actions.push({
      eventId: event.id, envelopeSequence, occurredAt, draftSequence: sequenceNumber, kind: type,
      teamId: team.id, teamName: team.name ?? '', feedSide: team.side,
      championId: draftable.id, champion: draftable.name, deltaGameId: game.id, source: 'grid-start-snapshot',
    });
  }
  return actions;
}

/** Maximum series length from a GRID series format such as `best-of-3`; undefined when absent or unrecognised. */
export function bestOfFromFormat(format: unknown): number | undefined {
  const match = typeof format === 'string' ? /^best-of-(\d)$/.exec(format) : null;
  return match ? Number(match[1]) : undefined;
}

export interface FeedReadOptions {
  /**
   * Stop reading right after the `series-ended-game` of this game id in this session. Used by blind
   * mode: everything after the verified end of the last prerequisite game (including the target
   * game's draft, which arrives before its `series-started-game`) is never decoded or returned.
   */
  stopAfterGameEnd?: { session: number; gameId: string };
}

export interface FeedRead {
  events: FeedEvent[];
  /** True when `stopAfterGameEnd` was given and the boundary was found. */
  stoppedAtBoundary: boolean;
  /**
   * Series length from the first `seriesState.format` read. GRID states it when the series starts and
   * on every game start, so it is known before any game of the series is prepared.
   */
  bestOf?: number;
}

/** Streams one series feed and returns only the events the draft parser needs, in source order. */
export async function readFeedEvents(dir: string, relFile: string, options: FeedReadOptions = {}): Promise<FeedRead> {
  const file = await fs.promises.open(path.join(dir, relFile), 'r');
  const stream = file.createReadStream();
  const input = stream.pipe(zlib.createZstdDecompress());
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  stream.on('error', (error) => input.destroy(error));
  const out: FeedEvent[] = [];
  const stop = options.stopAfterGameEnd;
  let session = 0;
  let stopped = false;
  let bestOf: number | undefined;
  try {
    for await (const line of lines) {
      if (!line) continue;
      const env = JSON.parse(line) as { occurredAt: string; sequenceNumber: number; events: RawEvent[] };
      for (const ev of env.events) {
        bestOf ??= bestOfFromFormat(ev.seriesState?.format);
        if (!KEEP_TYPES.has(ev.type)) continue;
        if (ev.type === 'grid-started-feed') {
          session++;
          continue;
        }
        const game = ev.seriesStateDelta?.games?.[0];
        out.push({
          session: Math.max(session, 1),
          envelopeSequence: env.sequenceNumber,
          occurredAt: env.occurredAt,
          eventId: ev.id,
          type: ev.type,
          actorId: ev.actor?.id,
          actorName: ev.actor?.state?.name,
          actorSide: ev.actor?.state?.side,
          targetId: ev.target?.id,
          targetName: ev.target?.state?.name,
          deltaGameId: game?.id,
          draftSequence: game?.draftActions?.[0]?.sequenceNumber,
          startedDraft: gameStartDraft(ev, env.sequenceNumber, env.occurredAt),
          revertedEventId: ev.revertedEventId,
        });
        if (stop && ev.type === 'series-ended-game' && Math.max(session, 1) === stop.session && ev.target?.id === stop.gameId) {
          stopped = true;
          break;
        }
      }
      if (stopped) break;
    }
  } finally {
    lines.close();
    input.destroy();
    stream.destroy();
  }
  return { events: out, stoppedAtBoundary: stopped, bestOf };
}
