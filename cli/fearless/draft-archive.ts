import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadGames, loadRosters, loadSeriesIndex, readFeedEvents } from './grid-source.ts';
import { parseFeed, reconcileSeries } from './parse.ts';
import type { ArchivedSeries, GameMeta, RosterRow } from './types.ts';

export const ARCHIVE_FILE = 'local-data/drafts.json';

export interface DraftArchive {
  version: 1;
  sessions: ArchivedSeries[];
}

function bySeries<T extends GameMeta | RosterRow>(items: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    if (!groups.has(item.seriesId)) groups.set(item.seriesId, []);
    groups.get(item.seriesId)!.push(item);
  }
  return groups;
}

/** Imports the indexed LoL feeds in place. An unreadable feed still yields exclusion evidence. */
export async function importDraftArchive(dir: string, progress?: (done: number, total: number) => void): Promise<DraftArchive> {
  const games = bySeries(loadGames(dir));
  const rosters = bySeries(loadRosters(dir));
  const index = new Map(loadSeriesIndex(dir).map((entry) => [entry.seriesId, entry]));
  const ids = [...new Set([...index.keys(), ...games.keys()])];
  const root = path.resolve(dir);
  const sessions: ArchivedSeries[] = [];
  for (const [position, seriesId] of ids.entries()) {
    const rows = games.get(seriesId) ?? [];
    const entry = index.get(seriesId);
    let parsed = parseFeed([]);
    if (entry) {
      try {
        const file = path.resolve(root, entry.file);
        if (!file.startsWith(root + path.sep)) throw new Error('Feed path is outside the dataset.');
        parsed = parseFeed((await readFeedEvents(root, entry.file)).events);
      } catch {
        parsed.issues.push({ severity: 'error', code: 'feed-unreadable', message: 'The indexed feed could not be read.' });
      }
    } else {
      parsed.issues.push({ severity: 'error', code: 'feed-unindexed', message: 'The metadata has no indexed feed.' });
    }
    const numbers = new Set([...rows.map(({ session }) => session), ...parsed.games.map(({ session }) => session)]);
    if (!numbers.size) numbers.add(1);
    for (const session of numbers) {
      const startedAt = rows.filter((row) => row.session === session).map((row) => row.startedAt).filter(Boolean).sort()[0]
        ?? entry?.scheduledStart ?? '';
      sessions.push({
        ...reconcileSeries(parsed, rows, { seriesId, session, rosters: rosters.get(seriesId) }),
        event: entry?.event ?? '',
        startedAt,
      });
    }
    progress?.(position + 1, ids.length);
  }
  return { version: 1, sessions: sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt)) };
}

export async function readDraftArchive(file = ARCHIVE_FILE): Promise<DraftArchive> {
  const archive = JSON.parse(await readFile(file, 'utf8')) as DraftArchive;
  if (archive.version !== 1 || !Array.isArray(archive.sessions)) {
    throw new Error('The draft archive has an unsupported format. Run npm run ingest to rebuild it.');
  }
  return archive;
}

export async function writeDraftArchive(file: string, archive: DraftArchive): Promise<void> {
  const temporary = file + '.' + process.pid + '.tmp';
  await writeFile(temporary, JSON.stringify(archive) + '\n', { flag: 'wx' });
  await rename(temporary, file);
}
