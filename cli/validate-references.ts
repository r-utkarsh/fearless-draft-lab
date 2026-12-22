import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { readDraftArchive } from './fearless/draft-archive.ts';
import { compareWithReference, parseReference } from './fearless/reference.ts';
import { championKey } from './fearless/rules.ts';

try {
  const { sessions } = await readDraftArchive();
  const root = 'local-data';
  const paths = await readdir(root, { recursive: true });
  const cases = new Map<string, string>();
  for (const relative of paths.sort()) {
    const seriesId = basename(relative, '.csv');
    if (/^\d+$/.test(seriesId) && relative.endsWith('.csv') && !cases.has(seriesId)) {
      cases.set(seriesId, join(root, relative));
    }
  }
  const report = { games: 0, actions: 0, matchedContent: 0, exactGames: 0, missingDrafts: 0, cases: [] as unknown[] };
  for (const [seriesId, file] of cases) {
    const reference = parseReference(await readFile(file, 'utf8'));
    const numbers = [...new Set(reference.map(({ gameNumber }) => gameNumber))];
    const series = sessions.find((entry) => entry.seriesId === seriesId && entry.session === 1);
    if (!series) {
      report.missingDrafts += numbers.length;
      continue;
    }
    const details = numbers.map((number) => {
      const rows = reference.filter(({ gameNumber }) => gameNumber === number);
      const draft = series.games.find(({ gameNumber }) => gameNumber === number);
      const comparison = compareWithReference(series, rows, [number]);
      const content = rows.filter((row) => draft?.actions.some((action) =>
        action.slot === row.slot && action.kind === row.kind && championKey(action.champion) === championKey(row.champion))).length;
      const exact = comparison.compared === 20 && comparison.matched === 20 && comparison.blueTeamMatches === 1 && rows.length === 20;
      report.games++;
      report.actions += rows.length;
      report.matchedContent += content;
      report.exactGames += Number(exact);
      return { game: number, referenceActions: rows.length, matchingKindChampionSlot: content, exact, discrepancies: comparison.discrepancies };
    });
    report.cases.push({ seriesId, file, details });
  }
  if (!report.games) throw new Error('No local reference CSVs matched the draft archive.');
  await mkdir('local-data/validation', { recursive: true });
  await writeFile('local-data/validation/reference-audit.json', JSON.stringify(report, null, 2) + '\n');
  console.log(`Compared ${report.games} games. ${report.matchedContent}/${report.actions} slots match in kind and champion. ${report.exactGames} games also match side and blue team.`);
  console.log('Wrote local-data/validation/reference-audit.json.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
