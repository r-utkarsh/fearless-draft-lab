import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { DEMO_ROLES, writeDemoLeague } from './demo-league.ts';
import { importDraftArchive } from './draft-archive.ts';
import { loadGames, loadRosters } from './grid-source.ts';
import { listSeries, listTeams, loadExample, loadUpcomingCatalog, loadWorkspace } from './workspace.ts';

export function fictionalPages(): Plugin {
  return {
    name: 'fictional-pages',
    async generateBundle() {
      const directory = await mkdtemp(join(tmpdir(), 'fearless-pages-'));
      try {
        writeDemoLeague(directory, { includeRegularSeason: true });
        const catalog = listSeries(directory).filter(({ id }) => !id.startsWith('DEMO-RS'));
        // Published files must not carry the build machine's temporary paths.
        const publicCatalog = <T extends { source: string }>(value: T): T => ({ ...value, source: 'fictional champion list' });
        const emit = (fileName: string, data: unknown) => this.emitFile({
          type: 'asset', fileName, source: JSON.stringify(data, (_key, value) => value instanceof Map ? [...value] : value),
        });
        emit('sample/series.json', catalog);
        emit('sample/example.json', loadExample(directory));
        emit('sample/roles.json', DEMO_ROLES);
        emit('sample/champions.json', publicCatalog(loadUpcomingCatalog(undefined, directory)));
        emit('sample/teams.json', listTeams(directory));
        // Upcoming-series history excludes the playoff games available for recorded reveal.
        const games = loadGames(directory).filter(({ seriesId }) => seriesId.startsWith('DEMO-RS'));
        const gameIds = new Set(games.map(({ gameId }) => gameId));
        const rosters = loadRosters(directory).filter(({ gameId }) => gameIds.has(gameId));
        emit('sample/team-history.json', { games, rosters });
        const archive = await importDraftArchive(directory);
        emit('sample/draft-study.json', archive.sessions.filter(({ seriesId }) => seriesId.startsWith('DEMO-RS')));
        for (const series of catalog) {
          for (const session of series.sessions) {
            for (const team of session.teams) {
              for (const targetGame of session.targets) {
                for (const blind of [true, false]) {
                  const selection = { seriesId: series.id, session: session.number, teamId: team.id, targetGame };
                  const input = await loadWorkspace(selection, blind, directory);
                  const key = [series.id, session.number, team.id, targetGame, blind ? 'blind' : 'recorded'].join('_');
                  emit('sample/' + key + '.json', { ...input, catalog: publicCatalog(input.catalog) });
                }
              }
            }
          }
        }
        this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' });
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
