import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UsageError, type ParsedArgs } from './args.ts';
import type { ChampionCatalog } from './champions.ts';
import { DEMO_EXAMPLE, DEMO_ROLES } from './demo-league.ts';
import { loadGames, loadRosters, loadSeriesIndex, resolveDataDir } from './grid-source.ts';
import { finishedGames, teamContextFromHistory } from './team-history.ts';
import { loadAnalysis, loadChampionCatalog } from './load-analysis.ts';
import { checkPrerequisites } from './parse.ts';
import type { GameMeta } from './types.ts';
import { compareFromInput, setupFromInput, type WorkspaceInput } from './workspace-core.ts';
import type { CompareRequest, ExampleCase, Selection, SeriesOption, TeamContext, TeamOption } from './workspace-types.ts';
import { ARCHIVE_FILE, readDraftArchive } from './draft-archive.ts';
import { scoutLeague, type ScoutQuery } from './scouting.ts';
import type { LedgerOptions } from './ledger.ts';

export async function loadScoutReport(query: ScoutQuery, dataDir?: string) {
  if (!existsSync(ARCHIVE_FILE)) throw new UsageError('Run npm run ingest to prepare the local draft archive.');
  const index = loadSeriesIndex(resolveDataDir(dataDir));
  const archive = await readDraftArchive();
  const imported = new Set(archive.sessions.map(({ seriesId }) => seriesId));
  if (!index.length || index.some(({ seriesId }) => !imported.has(seriesId))) {
    throw new UsageError('Run npm run ingest with this dataset to prepare its draft archive.');
  }
  return scoutLeague(archive.sessions, query);
}

export function listSeries(dataDir?: string): SeriesOption[] {
  const dir = resolveDataDir(dataDir);
  const bySeries = new Map<string, Map<number, GameMeta[]>>();
  for (const game of loadGames(dir)) {
    if (!game.sessionValid) continue;
    const sessions = bySeries.get(game.seriesId) ?? new Map<number, GameMeta[]>();
    const games = sessions.get(game.session) ?? [];
    games.push(game);
    sessions.set(game.session, games);
    bySeries.set(game.seriesId, sessions);
  }

  return loadSeriesIndex(dir).flatMap((row) => {
    const sessions = [...(bySeries.get(row.seriesId) ?? [])].flatMap(([number, games]) => {
      const first = games.find((game) => game.gameNumber === 1);
      if (!first) return [];
      const targets: number[] = [];
      for (let target = 2; games.some((game) => game.gameNumber === target) &&
        games.some((game) => game.gameNumber === target - 1 && game.finished); target++) {
        targets.push(target);
      }
      return targets.length ? [{ number, teams: first.teams.map(({ id, name }) => ({ id, name })), targets }] : [];
    });
    return sessions.length ? [{ id: row.seriesId, event: row.event, stage: row.stage, date: row.scheduledStart.slice(0, 10), sessions }] : [];
  }).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

export async function loadWorkspace(selection: Selection, blind: boolean, demoDir?: string): Promise<WorkspaceInput> {
  const { seriesId, teamId, session, targetGame } = selection;
  const flags: ParsedArgs['flags'] = new Map([
    ['series', [seriesId]], ['team', [teamId]], ['session', [String(session)]], ['target-game', [String(targetGame)]],
  ]);
  const fictional = seriesId.startsWith('DEMO-');
  if (demoDir) flags.set('data', [demoDir]);
  if (fictional) {
    const champions = join(resolveDataDir(demoDir), 'champions.json');
    if (existsSync(champions)) flags.set('champions', [champions]);
  }
  if (session === 1 && !demoDir) {
    const referenceFile = [
      'local-data/references/' + seriesId + '.csv',
      'local-data/validation/fallback-study/references/' + seriesId + '.csv',
    ].find(existsSync);
    if (referenceFile) flags.set('reference', [referenceFile]);
  }
  const input = await loadAnalysis({ command: 'compare', flags, switches: new Set(blind ? ['blind'] : []) });
  const issues = checkPrerequisites(input.series, targetGame);
  if (issues.length) {
    const reasons = issues.map((issue) => {
      const game = input.series.games.find(({ gameNumber }) => gameNumber === issue.gameNumber);
      const detail = game?.issues.find(({ severity }) => severity === 'error')?.message;
      return detail ? `Game ${issue.gameNumber} could not be reconstructed (${detail}).` : `Game ${issue.gameNumber} is missing from the feed or metadata.`;
    });
    throw new UsageError(`${reasons.join(' ')} Game ${targetGame} preparation needs every earlier draft, so choose an earlier target game or another series.`);
  }
  const { ctx, bestOf, ...analysis } = input;
  const ledgerOptions: LedgerOptions = { ...(bestOf !== undefined && { bestOf }), ...(fictional && { roles: DEMO_ROLES }) };
  return {
    ...analysis,
    series: { ...input.series, games: input.series.games.filter((game) => game.gameNumber <= (blind ? targetGame - 1 : targetGame)) },
    targetSides: ctx.targetSides,
    reference: ctx.reference,
    ledgerOptions,
  };
}

export async function loadDraftSetup(selection: Selection) {
  return setupFromInput(await loadWorkspace(selection, true));
}

export async function compareWorkspace(request: CompareRequest, blind: boolean) {
  return compareFromInput(request, await loadWorkspace(request, blind));
}

/** The workspace input for Game N with Game N and later hidden: the client builds the series ledger from it. */
export async function loadBlindWorkspace(selection: Selection, demoDir?: string) {
  return loadWorkspace(selection, true, demoDir);
}

/** Teams with at least one finished game (before `before`, when given), newest first. */
export function listTeams(dataDir?: string, before?: string): TeamOption[] {
  const dir = resolveDataDir(dataDir);
  const latest = new Map<string, GameMeta>();
  for (const game of finishedGames(loadGames(dir), before)) {
    for (const team of game.teams) {
      const current = latest.get(team.id);
      if (!current || game.startedAt > current.startedAt) latest.set(team.id, game);
    }
  }
  const rosters = loadRosters(dir);
  return [...latest].map(([teamId, game]) => ({
    id: teamId,
    name: game.teams.find((team) => team.id === teamId)!.name,
    lastPlayed: game.startedAt.slice(0, 10),
    players: [...new Set(rosters.filter((row) => row.gameId === game.gameId && row.teamId === teamId).map((row) => row.playerName.trim()))],
  })).sort((a, b) => b.lastPlayed.localeCompare(a.lastPlayed) || a.name.localeCompare(b.name));
}

/**
 * The players of a team's latest game before `before` and their champion history over every finished,
 * valid game before `before` (for any team). Used to plan a series that has not been played yet.
 */
export function loadTeamContext(teamId: string, before?: string, dataDir?: string): TeamContext {
  const dir = resolveDataDir(dataDir);
  return teamContextFromHistory({ games: loadGames(dir), rosters: loadRosters(dir) }, teamId, before);
}

/** Champion names for planning an upcoming series on `patch`: a local patch list when present, else dataset names. */
export function loadUpcomingCatalog(patch: string | undefined, dataDir?: string): ChampionCatalog {
  const dir = resolveDataDir(dataDir);
  const demoList = join(dir, 'champions.json');
  return loadChampionCatalog(dir, existsSync(demoList) ? demoList : undefined, patch ? [{ patch }] : []).catalog;
}

/**
 * The "Load example" scenario. For local GRID data it is read from the git-ignored
 * `local-data/example.json`, so no data-derived case lives in the public source.
 */
export function loadExample(dataDir?: string, file = join('local-data', 'example.json')): ExampleCase | null {
  if (loadSeriesIndex(resolveDataDir(dataDir)).some(({ seriesId }) => seriesId === DEMO_EXAMPLE.selection.seriesId)) return DEMO_EXAMPLE;
  if (dataDir || !existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as ExampleCase;
}
