import { mkdir, writeFile } from 'node:fs/promises';
import { readDraftArchive } from './fearless/draft-archive.ts';
import { evaluateRecall } from './fearless/scouting.ts';

try {
  const report = evaluateRecall((await readDraftArchive()).sessions);
  await mkdir('local-data/validation', { recursive: true });
  await writeFile('local-data/validation/recall-at-10.json', JSON.stringify(report, null, 2) + '\n');
  console.log('Wrote local-data/validation/recall-at-10.json.');
  console.log(`Comfort ${(report.comfort.recall * 100).toFixed(1)}%, league ${(report.league.recall * 100).toFixed(1)}%, difference ${(report.difference * 100).toFixed(1)} points.`);
  console.log(`Held out ${report.heldOutGames} games (${report.comfort.picks} picks). Planned 10-point target ${report.meetsTarget ? 'met' : 'missed'}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
