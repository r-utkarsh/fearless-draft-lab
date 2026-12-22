import { EXPECTED_DRAFT_ACTIONS } from './parse.ts';
import { championKey, replaySeries } from './rules.ts';
import type { ArchivedSeries, DraftAction, GameDraft } from './types.ts';

const COMFORT_USES = 2;
const EARLY_LAST_SLOT = 12;

export interface ScoutQuery {
  opponentId: string;
  before: string;
  seriesId?: string;
}

interface CohortGame {
  series: ArchivedSeries;
  game: GameDraft;
  reasons: string[];
}

interface Familiarity {
  games: number;
  comfort: number;
  occasional: number;
  new: number;
  unknown: number;
  firstPhase: PhaseCounts;
  secondPhase: PhaseCounts;
}

interface PhaseCounts {
  total: number;
  comfort: number;
  new: number;
}

export interface ScoutGame {
  seriesId: string;
  session: number;
  gameNumber: number;
  date?: string;
  patch?: string;
  event: string;
  reasons: string[];
}

export interface ScoutReport {
  league: string;
  before: string;
  opponent: { early: Familiarity; late: Familiarity };
  baseline: { early: Familiarity; late: Familiarity };
  games: ScoutGame[];
  leagueExcluded: number;
}

interface PastUsage {
  games: number;
  champions: Map<string, number>;
}

type History = Map<string, PastUsage>;

function leagueOf(event: string): string {
  return event.split(' - ')[0].trim();
}

function reasonLabel(code: string): string {
  return code.split('-').join(' ');
}

/** Determine eligibility using only this game and its predecessors. */
function cohort(sessions: ArchivedSeries[]): CohortGame[] {
  return sessions.flatMap((series) => {
    const games = [...series.games].sort((a, b) => a.gameNumber - b.gameNumber);
    const prefix: GameDraft[] = [];
    let priorError: number | undefined;
    return games.map((game) => {
      const reasons = game.issues.filter(({ severity }) => severity === 'error').map(({ code }) => reasonLabel(code));
      if (game.status === 'unresolved' && !reasons.length) reasons.push('unresolved draft');
      if (game.actions.length !== EXPECTED_DRAFT_ACTIONS && !reasons.includes('draft length')) reasons.push('incomplete draft slots');
      if (game.sideCheck !== 'agree') reasons.push(game.sideCheck === 'conflict' ? 'feed and metadata sides disagree' : 'sides unavailable');
      if (!Number.isFinite(Date.parse(game.startedAt ?? ''))) reasons.push('game start unavailable');
      if (game.gameNumber !== prefix.length + 1) reasons.push('earlier game is missing');
      if (priorError !== undefined) reasons.push('earlier Game ' + priorError + ' was excluded');
      prefix.push(game);
      if (!reasons.length && !replaySeries(prefix).legal) reasons.push('draft sequence conflicts with hard Fearless');
      if (reasons.length) {
        priorError ??= game.gameNumber;
        for (const issue of series.issues.filter(({ code }) => code.startsWith('feed-un'))) reasons.push(issue.message);
      }
      return { series, game, reasons };
    });
  });
}

function historyGames(sessions: ArchivedSeries[]): GameDraft[] {
  return sessions.flatMap(({ games }) => games.filter((game) => game.status !== 'unresolved' && Number.isFinite(Date.parse(game.startedAt ?? ''))))
    .sort((a, b) => Date.parse(a.startedAt!) - Date.parse(b.startedAt!));
}

function addHistory(history: History, game: GameDraft): void {
  const players = new Set<string>();
  for (const action of game.actions) {
    if (action.kind !== 'pick' || !action.playerId || players.has(action.playerId)) continue;
    players.add(action.playerId);
    const usage = history.get(action.playerId) ?? { games: 0, champions: new Map<string, number>() };
    const key = championKey(action.champion);
    usage.games++;
    usage.champions.set(key, (usage.champions.get(key) ?? 0) + 1);
    history.set(action.playerId, usage);
  }
}

function familiarity(): Familiarity {
  return {
    games: 0, comfort: 0, occasional: 0, new: 0, unknown: 0,
    firstPhase: { total: 0, comfort: 0, new: 0 },
    secondPhase: { total: 0, comfort: 0, new: 0 },
  };
}

function summarize(teamId: string, draft: GameDraft, history: History, counts: Familiarity): void {
  counts.games++;
  for (const pick of draft.actions.filter((action) => action.kind === 'pick' && action.teamId === teamId)) {
    const player = pick.playerId ? history.get(pick.playerId) : undefined;
    const uses = player?.champions.get(championKey(pick.champion)) ?? 0;
    const phase = pick.slot <= EARLY_LAST_SLOT ? counts.firstPhase : counts.secondPhase;
    const kind = !player ? 'unknown' : uses >= COMFORT_USES ? 'comfort' : uses > 0 ? 'occasional' : 'new';
    counts[kind]++;
    phase.total++;
    if (kind === 'comfort' || kind === 'new') phase[kind]++;
  }
}

export function scoutLeague(sessions: ArchivedSeries[], query: ScoutQuery): ScoutReport {
  const cutoff = Date.parse(query.before);
  const older = sessions.filter((series) => series.seriesId !== query.seriesId && Date.parse(series.startedAt) < cutoff)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const league = leagueOf(sessions.find((series) => series.seriesId === query.seriesId)?.event
    ?? older.findLast((series) => series.games.some((game) => game.teams.some(({ id }) => id === query.opponentId)))?.event ?? '');
  const leagueGames = cohort(older).filter(({ series, game }) =>
    (!league || leagueOf(series.event) === league) && (Date.parse(game.startedAt ?? '') < cutoff || !Number.isFinite(Date.parse(game.startedAt ?? ''))));
  const past = historyGames(older);
  const history: History = new Map();
  const report: ScoutReport = {
    league: league || 'All imported competitions',
    before: query.before,
    opponent: { early: familiarity(), late: familiarity() },
    baseline: { early: familiarity(), late: familiarity() },
    games: [],
    leagueExcluded: 0,
  };
  let cursor = 0;
  for (const { series, game, reasons } of leagueGames) {
    const team = game.teams.some(({ id }) => id === query.opponentId);
    if (team) report.games.push({
      seriesId: series.seriesId, session: series.session, gameNumber: game.gameNumber,
      date: game.startedAt?.slice(0, 10), patch: game.patch, event: series.event, reasons,
    });
    if (reasons.length) {
      report.leagueExcluded++;
      continue;
    }
    while (cursor < past.length && Date.parse(past[cursor].startedAt!) < Date.parse(series.startedAt)) {
      addHistory(history, past[cursor++]);
    }
    const phase = game.gameNumber >= 3 ? 'late' : 'early';
    for (const side of game.teams) {
      summarize(side.id, game, history, report.baseline[phase]);
      if (side.id === query.opponentId) summarize(side.id, game, history, report.opponent[phase]);
    }
  }
  return report;
}

interface RecallCount {
  hits: number;
  picks: number;
  recall: number;
}

export interface RecallReport {
  cutoff: string;
  trainingGames: number;
  candidateGames: number;
  heldOutGames: number;
  heldOutSeries: number;
  comfort: RecallCount;
  league: RecallCount;
  difference: number;
  meetsTarget: boolean;
}

function rankTopTen(scores: Map<string, number>, locked: Set<string>): Set<string> {
  return new Set([...scores.entries()].filter(([key]) => !locked.has(key))
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 10).map(([key]) => key));
}

function rankComfort(history: History, picks: DraftAction[], locked: Set<string>): Set<string> {
  const scores = new Map<string, number>();
  for (const id of new Set(picks.flatMap((pick) => pick.playerId ? [pick.playerId] : []))) {
    const usage = history.get(id);
    if (!usage) continue;
    for (const [champion, count] of usage.champions) {
      if (count >= COMFORT_USES) scores.set(champion, (scores.get(champion) ?? 0) + count / usage.games);
    }
  }
  return rankTopTen(scores, locked);
}

export function evaluateRecall(sessions: ArchivedSeries[]): RecallReport {
  const eligible = cohort(sessions).filter(({ game, reasons, series }) => game.gameNumber >= 3 && !reasons.length && Number.isFinite(Date.parse(series.startedAt)))
    .sort((a, b) => Date.parse(a.series.startedAt) - Date.parse(b.series.startedAt) || a.game.gameNumber - b.game.gameNumber);
  if (!eligible.length) throw new Error('The archive has no eligible Game 3+ drafts.');
  const cutoff = eligible[eligible.length - Math.ceil(eligible.length * 0.2)].series.startedAt;
  const cutoffTime = Date.parse(cutoff);
  const heldOut = eligible.filter(({ series }) => Date.parse(series.startedAt) >= cutoffTime);
  const heldOutIds = new Set(heldOut.map(({ series }) => series.seriesId));
  const train = sessions.filter((series) => Date.parse(series.startedAt) < cutoffTime && !heldOutIds.has(series.seriesId));
  const history: History = new Map();
  const baseline = new Map<string, Map<string, number>>();
  let trainingGames = 0;
  for (const series of train) {
    const league = leagueOf(series.event);
    const leaguePicks = baseline.get(league) ?? new Map<string, number>();
    for (const game of historyGames([series])) {
      if (Date.parse(game.startedAt!) >= cutoffTime) continue;
      trainingGames++;
      addHistory(history, game);
      for (const pick of game.actions.filter((action) => action.kind === 'pick')) {
        const key = championKey(pick.champion);
        leaguePicks.set(key, (leaguePicks.get(key) ?? 0) + 1);
      }
    }
    baseline.set(league, leaguePicks);
  }
  if (!trainingGames) throw new Error('The archive has no training games before the chronological cutoff.');
  let picks = 0;
  let comfortHits = 0;
  let leagueHits = 0;
  for (const { series, game } of heldOut) {
    const earlier = series.games.filter((prior) => prior.gameNumber < game.gameNumber)
      .flatMap((prior) => prior.actions.filter((action) => action.kind === 'pick'));
    const locked = new Set(earlier.map((action) => championKey(action.champion)));
    const league = rankTopTen(baseline.get(leagueOf(series.event)) ?? new Map(), locked);
    for (const team of game.teams) {
      const latestGame = series.games.find(({ gameNumber }) => gameNumber === game.gameNumber - 1);
      const players = (latestGame?.actions ?? []).filter((action) => action.kind === 'pick' && action.teamId === team.id);
      const comfort = rankComfort(history, players, locked);
      for (const pick of game.actions.filter((action) => action.kind === 'pick' && action.teamId === team.id)) {
        const key = championKey(pick.champion);
        picks++;
        if (comfort.has(key)) comfortHits++;
        if (league.has(key)) leagueHits++;
      }
    }
  }
  const difference = (comfortHits - leagueHits) / picks;
  return {
    cutoff, trainingGames, candidateGames: eligible.length, heldOutGames: heldOut.length,
    heldOutSeries: new Set(heldOut.map(({ series }) => series.seriesId + ':' + series.session)).size,
    comfort: { hits: comfortHits, picks, recall: comfortHits / picks },
    league: { hits: leagueHits, picks, recall: leagueHits / picks },
    difference, meetsTarget: difference >= 0.1,
  };
}
