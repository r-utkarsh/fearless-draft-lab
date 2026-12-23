import fs from 'node:fs';
import path from 'node:path';
import { single, UsageError, type ParsedArgs } from './args.ts';
import { catalogFromDataDragon, catalogFromGridCharacters, type ChampionCatalog } from './champions.ts';
import { loadCharacterRows, loadGames, loadRosters, loadSeriesIndex, readFeedEvents, resolveDataDir } from './grid-source.ts';
import { buildPlayerHistories, playerKey, type PlayerHistory, type PlayerRef } from './history.ts';
import { parseFeed, reconcileSeries } from './parse.ts';
import { compareWithReference, parseReference, ReferenceError } from './reference.ts';
import type { ReportContext } from './report.ts';
import type { GameMeta, MetaTeam, RosterRow } from './types.ts';

function resolveTeam(teams: MetaTeam[], query: string): { planTeam: MetaTeam; opponent: MetaTeam } {
  const q = query.toLowerCase();
  const matches = teams.filter((t) => t.id === query || t.name.toLowerCase() === q);
  const loose = matches.length > 0 ? matches : teams.filter((t) => t.name.toLowerCase().includes(q));
  if (loose.length !== 1) throw new UsageError(`--team "${query}" must match exactly one of: ${teams.map((t) => `${t.name} (${t.id})`).join(', ')}`);
  const planTeam = loose[0];
  return { planTeam, opponent: teams.find((t) => t.id !== planTeam.id)! };
}

function seriesPlayers(rosters: RosterRow[], seriesId: string, session: number, teamId: string, beforeGame: number): PlayerRef[] {
  const refs = new Map<string, PlayerRef>();
  for (const r of rosters) {
    if (r.seriesId === seriesId && r.session === session && r.teamId === teamId && r.gameNumber < beforeGame) {
      refs.set(r.playerId, { playerId: r.playerId, player: r.playerName, teamId });
    }
  }
  return [...refs.values()];
}

export function loadChampionCatalog(dataDir: string, flag: string | undefined, earlierMeta: Pick<GameMeta, 'patch'>[]): { catalog: ChampionCatalog; note?: string } {
  const patches = [...new Set(earlierMeta.map((g) => g.patch).filter(Boolean))];
  const file = flag ?? (patches.length === 1 ? path.join('local-data', 'champions', `${patches[0]}.json`) : undefined);
  if (file && fs.existsSync(file)) {
    const catalog = catalogFromDataDragon(JSON.parse(fs.readFileSync(file, 'utf8')), file);
    const mismatch = patches.length === 1 && catalog.patch && !catalog.patch.startsWith(`${patches[0]}.`)
      ? `champion list is for ${catalog.patch}, but the series is on patch ${patches[0]}`
      : undefined;
    return { catalog, note: mismatch };
  }
  if (flag) throw new UsageError(`--champions file ${flag} does not exist`);
  const catalog = catalogFromGridCharacters(loadCharacterRows(dataDir), 'GRID meta/characters.csv');
  const fetch = patches.length === 1 ? ` (node cli/ddragon-champions.ts --patch ${patches[0]})` : '';
  return { catalog, note: `no patch champion list found${fetch}; using dataset-observed names only, so a real champion never played in the GRID sample is rejected` };
}

export async function loadAnalysis(args: ParsedArgs) {
  const dataDir = resolveDataDir(single(args, 'data'));
  const seriesId = single(args, 'series', true);
  const session = Number(single(args, 'session') ?? '1');
  const targetGame = Number(single(args, 'target-game') ?? '3');
  if (!Number.isInteger(targetGame) || targetGame < 2) throw new UsageError('--target-game must be an integer >= 2');
  const blind = args.switches.has('blind');

  const index = loadSeriesIndex(dataDir).find((s) => s.seriesId === seriesId);
  if (!index) throw new UsageError(`series ${seriesId} is not in lol/series.csv`);
  const games = loadGames(dataDir);
  const rosters = loadRosters(dataDir);

  const allMetaRows: GameMeta[] = games.filter((g) => g.seriesId === seriesId && g.session === session);
  if (allMetaRows.length === 0) throw new UsageError(`series ${seriesId} has no metadata rows for session ${session}`);
  const earlierMeta = allMetaRows.filter((g) => g.gameNumber < targetGame);
  const targetMeta = allMetaRows.find((g) => g.gameNumber === targetGame);

  // Blind mode: keep the target game and everything after it out of the data passed to parsing,
  // evaluation and reporting. The feed stops at the verified end of game N-1; metadata and roster
  // rows for games >= N are dropped. Only the target game's metadata sides are kept, on purpose.
  let seriesMeta = games;
  let seriesRosters = rosters.filter((r) => r.seriesId === seriesId);
  let stopAfterGameEnd: { session: number; gameId: string } | undefined;
  if (blind) {
    const boundary = allMetaRows.find((g) => g.gameNumber === targetGame - 1);
    if (!boundary) throw new UsageError(`blind mode needs a metadata row for Game ${targetGame - 1} to find the feed boundary`);
    stopAfterGameEnd = { session, gameId: boundary.gameId };
    seriesMeta = games.filter((g) => g.seriesId !== seriesId || g.gameNumber < targetGame);
    seriesRosters = seriesRosters.filter((r) => r.gameNumber < targetGame);
  }
  const feed = await readFeedEvents(dataDir, index.file, { stopAfterGameEnd });
  if (blind && !feed.stoppedAtBoundary) {
    throw new Error(`blind mode: the feed has no series-ended-game for Game ${targetGame - 1} (${stopAfterGameEnd!.gameId}) in session ${session}; refusing to continue because the Game ${targetGame} boundary cannot be verified`);
  }
  const series = reconcileSeries(parseFeed(feed.events), seriesMeta, { seriesId, session, rosters: seriesRosters });

  const { planTeam, opponent } = resolveTeam(allMetaRows[0].teams.map((t) => ({ id: t.id, name: t.name })), single(args, 'team', true));
  const cutoff = (blind && earlierMeta.length ? earlierMeta : allMetaRows).map((g) => g.startedAt).sort()[0];
  const champions = loadChampionCatalog(dataDir, single(args, 'champions'), earlierMeta);

  const planPlayers = seriesPlayers(rosters, seriesId, session, planTeam.id, targetGame);
  const opponentPlayers = seriesPlayers(rosters, seriesId, session, opponent.id, targetGame);
  const histories = buildPlayerHistories(rosters, games, { before: cutoff, players: [...planPlayers, ...opponentPlayers] });
  const planHistories = planPlayers.map((p) => histories.get(p.playerId)!);
  const opponentHistories = opponentPlayers.map((p) => histories.get(p.playerId)!);

  const referenceFile = single(args, 'reference');
  const ctx: ReportContext = {
    seriesId, event: index.event, stage: index.stage, planTeam, opponent, targetGame, blind, referenceFile,
    targetSides: targetMeta?.teams.map((t) => ({ id: t.id, name: t.name, side: t.side })),
    champions: champions.catalog,
    championNote: champions.note,
    feedStoppedAfter: blind ? `Game ${targetGame - 1} series-ended-game (${stopAfterGameEnd!.gameId})` : undefined,
  };
  if (referenceFile) {
    // Blind mode: reference rows for the target game and later are dropped inside the parser before any
    // row validation, so they cannot fail the run, appear in diagnostics or reach the comparison.
    // Non-blind mode validates the whole file.
    const compareUpTo = blind ? targetGame - 1 : targetGame;
    let reference;
    try {
      reference = parseReference(fs.readFileSync(referenceFile, 'utf8'), blind ? { maxGame: compareUpTo } : {});
    } catch (e) {
      if (e instanceof ReferenceError) throw new UsageError(`--reference ${referenceFile}: ${e.message}`);
      throw e;
    }
    const usable = reference.filter((r) => r.gameNumber <= compareUpTo);
    ctx.reference = compareWithReference(series, usable, Array.from({ length: compareUpTo }, (_, i) => i + 1));
  }
  return { series, ctx, planHistories, opponentHistories, targetGame, blind, planTeam, opponent, catalog: champions.catalog, bestOf: feed.bestOf };
}

export function historyLookup(players: PlayerHistory[]) {
  return (name: string) => players.find((p) => playerKey(p.player) === playerKey(name));
}
