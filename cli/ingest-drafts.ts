import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ARCHIVE_FILE, importDraftArchive, writeDraftArchive } from './fearless/draft-archive.ts';
import { resolveDataDir } from './fearless/grid-source.ts';

try {
  const { values } = parseArgs({ options: { data: { type: 'string' } } });
  const archive = await importDraftArchive(resolveDataDir(values.data), (done, total) => {
    if (done % 50 === 0 || done === total) console.log(`Imported ${done}/${total} series feeds and metadata groups.`);
  });
  await mkdir('local-data', { recursive: true });
  await writeDraftArchive(ARCHIVE_FILE, archive);
  const games = archive.sessions.flatMap((session) => session.games);
  const complete = games.filter((game) => game.status !== 'unresolved');
  console.log(`Wrote ${ARCHIVE_FILE}. ${archive.sessions.length} sessions, ${complete.length}/${games.length} reconstructed games, ${complete.filter((game) => game.sideCheck === 'conflict').length} side conflicts.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
