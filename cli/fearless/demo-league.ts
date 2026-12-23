/**
 * A fictional demo league for the public demo: invented teams and players, real champion names.
 * Fully deterministic (seeded PRNG, fixed dates), so every run writes the same bytes. No GRID records.
 *
 * Season: a triple round robin of best-of-three series among six teams on patches 16.21-16.23, two
 * best-of-five semifinals and a best-of-five grand final (Harbor Owls vs Granite Foxes) that goes the
 * full five games. Every series is played under hard Fearless. Only the playoff series are listed in
 * `lol/series.csv` with a feed; the regular season provides player history through games and rosters.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { toCsvLine } from './csv.ts';
import { DEMO_CHAMPION_VERSION, DEMO_CHAMPIONS, ROLE_CHAMPIONS, ROLES, type Role } from './demo-champions.ts';
import { championKey } from './rules.ts';
import { STANDARD_ORDER } from './test-fixtures.ts';
import type { ExampleCase } from './workspace-types.ts';

export const DEMO_EVENT = 'Fictional Demo League';
export const DEMO_FINAL_ID = 'DEMO-FINAL';

type Rng = () => number;

interface TeamSpec {
  id: string;
  name: string;
  strength: number;
  /** One player per role (Top, Jungle, Mid, Bot, Support): handle and signature champions. */
  roster: [string, string[]][];
}

const TEAM_SPECS: TeamSpec[] = [
  { id: 'T-OWL', name: 'Harbor Owls', strength: 1.3, roster: [
    ['Tidewall', ["K'Sante", 'Rumble', 'Gnar']],
    ['Gullwing', ['Xin Zhao', 'Vi', 'Skarner']],
    ['Seaglass', ['Azir', 'Taliyah', 'Orianna']],
    ['Driftmark', ["Kai'Sa", 'Varus', 'Xayah']],
    ['Halyard', ['Rell', 'Rakan', 'Nautilus']],
  ] },
  { id: 'T-FOX', name: 'Granite Foxes', strength: 1.25, roster: [
    ['Cobblejaw', ['Aatrox', 'Jax', "K'Sante"]],
    ['Rustbrush', ['Wukong', 'Maokai', 'Vi']],
    ['Quartzeye', ['Sylas', 'Azir', 'Ahri']],
    ['Slatefire', ['Ezreal', "Kai'Sa", 'Jhin']],
    ['Burrowkin', ['Alistar', 'Rell', 'Braum']],
  ] },
  { id: 'T-CMT', name: 'Ironvale Comets', strength: 1.05, roster: [
    ['Meteorn', ['Renekton', 'Jayce', 'Gragas']],
    ['Kuiperbelt', ['Lee Sin', 'Nidalee', 'Viego']],
    ['Perigee', ['LeBlanc', 'Syndra', 'Corki']],
    ['Tailstar', ['Aphelios', 'Zeri', 'Jinx']],
    ['Orbitkeep', ['Thresh', 'Bard', 'Pyke']],
  ] },
  { id: 'T-HRN', name: 'Saltmarsh Herons', strength: 1.0, roster: [
    ['Reedwade', ['Ornn', 'Sion', 'Poppy']],
    ['Bogstride', ['Sejuani', 'Jarvan IV', 'Maokai']],
    ['Mudlark', ['Galio', 'Ryze', 'Hwei']],
    ['Saltquill', ['Ashe', 'Caitlyn', 'Varus']],
    ['Wadebird', ['Braum', 'Renata Glasc', 'Leona']],
  ] },
  { id: 'T-RAM', name: 'Copperline Rams', strength: 0.9, roster: [
    ['Hornbreak', ['Camille', 'Fiora', 'Ambessa']],
    ['Coppergrit', ["Rek'Sai", 'Pantheon', 'Nocturne']],
    ['Ramshackle', ['Yone', 'Akali', 'Yasuo']],
    ['Fleecefire', ['Lucian', 'Kalista', 'Draven']],
    ['Wetherby', ['Nautilus', 'Leona', 'Blitzcrank']],
  ] },
  { id: 'T-LNX', name: 'Midnight Lynx', strength: 0.85, roster: [
    ['Nightpelt', ['Gwen', 'Aurora', 'Kennen']],
    ['Hushclaw', ['Kindred', 'Graves', 'Lillia']],
    ['Tuftear', ['Viktor', 'Cassiopeia', 'Tristana']],
    ['Gloamshot', ['Smolder', 'Sivir', 'Ezreal']],
    ['Duskwhisk', ['Lulu', 'Karma', 'Milio']],
  ] },
];

/** Teams and their players (handle and fixed role). */
export const DEMO_TEAMS = TEAM_SPECS.map(({ id, name, roster }) => ({
  id, name, players: roster.map(([handle], i) => ({ id: `P-${handle}`, handle, role: ROLES[i] })),
}));

/** Player handle -> role. */
export const DEMO_ROLES: Record<string, Role> = Object.fromEntries(DEMO_TEAMS.flatMap((team) => team.players.map((p) => [p.handle, p.role])));

/** In the Game 4 example, the edit locks Fiora and frees K'Sante. */
export const DEMO_EXAMPLE: ExampleCase = {
  label: 'Load Game 4 example',
  selection: { seriesId: DEMO_FINAL_ID, session: 1, teamId: 'T-OWL', targetGame: 4 },
  edit: { gameNumber: 1, slot: 7, champion: 'Fiora' },
  plans: [
    { id: 'A', label: 'Side-lane pressure', slots: [{ player: 'Tidewall', role: 'Top', champion: 'Fiora' }, { player: 'Gullwing', role: 'Jungle', champion: 'Vi' }] },
    { id: 'B', label: 'Front-to-back engage', slots: [{ player: 'Tidewall', role: 'Top', champion: "K'Sante" }, { player: 'Halyard', role: 'Support', champion: 'Rakan' }] },
  ],
};

interface Player {
  id: string;
  handle: string;
  role: Role;
  /** Comfort pool: champion and weight. */
  pool: [string, number][];
}

interface Team {
  id: string;
  name: string;
  strength: number;
  players: Player[];
}

interface Game {
  id: string;
  number: number;
  patch: string;
  start: number;
  end: number;
  blue: Team;
  red: Team;
  winner: Team;
  /** Champions in STANDARD_ORDER slot order. */
  champions: string[];
  /** The player of each pick slot (undefined for bans). */
  pickers: (Player | undefined)[];
}

interface Series {
  id: string;
  stage: string;
  teams: [Team, Team];
  bestOf: number;
  games: Game[];
  /** Listed in lol/series.csv with a feed file. */
  listed: boolean;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CATALOG_NAMES = DEMO_CHAMPIONS.map((c) => c.name);

function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weighted<T>(rng: Rng, items: [T, number][]): T {
  const total = items.reduce((sum, [, w]) => sum + w, 0);
  let r = rng() * total;
  for (const [item, w] of items) {
    r -= w;
    if (r < 0) return item;
  }
  return items[items.length - 1][0];
}

const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

/** Signature picks with high weight, then role-appropriate comfort picks (meta picks more likely). */
function buildPool(rng: Rng, role: Role, signatures: string[]): [string, number][] {
  const table = ROLE_CHAMPIONS[role];
  const pool: [string, number][] = signatures.map((c, i) => [c, [12, 9, 7][i] + Math.floor(rng() * 3)]);
  const size = 9 + Math.floor(rng() * 5);
  while (pool.length < size) {
    const options = table.filter((c) => !pool.some(([p]) => p === c)).map((c): [string, number] => [c, table.indexOf(c) < 16 ? 3 : 1]);
    const champion = weighted(rng, options);
    const rank = pool.length - signatures.length;
    pool.push([champion, rank < 4 ? 3 + Math.floor(rng() * 3) : 1 + Math.floor(rng() * 2)]);
  }
  return pool;
}

type Free = (champion: string) => boolean;

/** Bans mostly target the opponent's best available comfort picks (remaining roles only), with noise. */
function chooseBan(rng: Rng, opponents: Player[], free: Free): string {
  if (rng() < 0.12) {
    const role = opponents[Math.floor(rng() * opponents.length)].role;
    const meta = ROLE_CHAMPIONS[role].slice(0, 15).filter(free);
    if (meta.length) return meta[Math.floor(rng() * meta.length)];
  }
  const scores = new Map<string, number>();
  for (const player of opponents) {
    for (const [champion, w] of player.pool) {
      if (free(champion)) scores.set(champion, Math.max(scores.get(champion) ?? 0, w * w));
    }
  }
  if (scores.size) return weighted(rng, [...scores]);
  const fallback = opponents.flatMap((p) => ROLE_CHAMPIONS[p.role]).filter(free);
  return (fallback.length ? fallback : CATALOG_NAMES.filter(free))[Math.floor(rng() * (fallback.length || CATALOG_NAMES.filter(free).length))];
}

/** The remaining player with the strongest available comfort pick locks in, weighted by comfort. */
function choosePick(rng: Rng, players: Player[], free: Free): [Player, string] {
  const options = players.map((player) => {
    const available = player.pool.filter(([c]) => free(c));
    const best = available.reduce((max, [, w]) => Math.max(max, w), 0);
    return { player, available, score: (best + 1) * (0.5 + rng()) };
  });
  const { player, available } = options.reduce((best, o) => (o.score > best.score ? o : best));
  if (available.length) return [player, weighted(rng, available.map(([c, w]): [string, number] => [c, w ** 1.5]))];
  const table = ROLE_CHAMPIONS[player.role];
  const roleOptions = table.filter(free).map((c): [string, number] => [c, table.indexOf(c) < 16 ? 3 : 1]);
  if (roleOptions.length) return [player, weighted(rng, roleOptions)];
  const any = CATALOG_NAMES.filter(free);
  return [player, any[Math.floor(rng() * any.length)]];
}

/** One 20-action draft under hard Fearless: nothing picked earlier in the series, nothing twice in the game. */
function simulateDraft(rng: Rng, blue: Team, red: Team, locked: Set<string>) {
  const used = new Set<string>();
  const free: Free = (c) => !locked.has(championKey(c)) && !used.has(championKey(c));
  const remaining = new Map<string, Player[]>([[blue.id, [...blue.players]], [red.id, [...red.players]]]);
  const champions: string[] = [];
  const pickers: (Player | undefined)[] = [];
  for (const [side, kind] of STANDARD_ORDER) {
    const team = side === 'blue' ? blue : red;
    const opponent = side === 'blue' ? red : blue;
    let champion: string;
    let picker: Player | undefined;
    if (kind === 'ban') {
      champion = chooseBan(rng, remaining.get(opponent.id)!, free);
    } else {
      [picker, champion] = choosePick(rng, remaining.get(team.id)!, free);
      remaining.set(team.id, remaining.get(team.id)!.filter((p) => p !== picker));
    }
    used.add(championKey(champion));
    champions.push(champion);
    pickers.push(picker);
  }
  return { champions, pickers };
}

function playSeries(rng: Rng, spec: {
  id: string; stage: string; teams: [Team, Team]; bestOf: number; start: number; patch: string; winners?: string[]; listed?: boolean;
}): Series {
  const [a, b] = spec.teams;
  const need = Math.ceil(spec.bestOf / 2);
  const score = new Map([[a.id, 0], [b.id, 0]]);
  const locked = new Set<string>();
  const games: Game[] = [];
  let blue = a;
  let start = spec.start;
  while (Math.max(...score.values()) < need) {
    const number = games.length + 1;
    const red = blue === a ? b : a;
    const { champions, pickers } = simulateDraft(rng, blue, red, locked);
    const roll = rng();
    const fixed = spec.winners?.[number - 1];
    const winner = fixed ? (fixed === a.id ? a : b) : roll < blue.strength / (blue.strength + red.strength) + 0.03 ? blue : red;
    const end = start + (26 + Math.floor(rng() * 13)) * MINUTE;
    games.push({ id: `${spec.id}-G${number}`, number, patch: spec.patch, start, end, blue, red, winner, champions, pickers });
    score.set(winner.id, score.get(winner.id)! + 1);
    champions.forEach((c, i) => { if (STANDARD_ORDER[i][1] === 'pick') locked.add(championKey(c)); });
    const loser = winner === a ? b : a;
    blue = rng() < 0.75 ? loser : winner;
    start = end + 20 * MINUTE;
  }
  return { id: spec.id, stage: spec.stage, teams: spec.teams, bestOf: spec.bestOf, games, listed: spec.listed ?? false };
}

function buildLeague(): Series[] {
  const rng = mulberry32(0x5eed2026);
  const teams: Team[] = TEAM_SPECS.map((spec) => ({
    id: spec.id, name: spec.name, strength: spec.strength,
    players: spec.roster.map(([handle, signatures], i) => ({ id: `P-${handle}`, handle, role: ROLES[i], pool: buildPool(rng, ROLES[i], signatures) })),
  }));
  const byId = new Map(teams.map((t) => [t.id, t]));
  const all: Series[] = [];
  const record = new Map(teams.map((t) => [t.id, { series: 0, games: 0 }]));

  // Triple round robin (circle method): 15 rounds of 3 best-of-three series, Saturdays and Sundays.
  for (let round = 0; round < 15; round++) {
    const r = round % 5;
    const others = teams.slice(1);
    const order = [teams[0], ...others.slice(r), ...others.slice(0, r)];
    const day = Date.UTC(2026, 8, 5) + (Math.floor(round / 2) * 7 + (round % 2)) * DAY;
    const patch = round < 6 ? '16.21' : round < 12 ? '16.22' : '16.23';
    for (let m = 0; m < 3; m++) {
      const pair: [Team, Team] = (Math.floor(round / 5) + r + m) % 2 ? [order[5 - m], order[m]] : [order[m], order[5 - m]];
      const series = playSeries(rng, {
        id: `DEMO-RS${String(round + 1).padStart(2, '0')}-${m + 1}`, stage: `Regular Season Round ${round + 1}`,
        teams: pair, bestOf: 3, start: day + (14 + 3 * m) * 60 * MINUTE, patch,
      });
      all.push(series);
      for (const team of pair) {
        const wins = series.games.filter((g) => g.winner === team).length;
        const entry = record.get(team.id)!;
        entry.games += wins - (series.games.length - wins);
        if (wins === 2) entry.series++;
      }
    }
  }

  const owls = byId.get('T-OWL')!;
  const foxes = byId.get('T-FOX')!;
  const [third, fourth] = teams.filter((t) => t !== owls && t !== foxes).sort((x, y) =>
    record.get(y.id)!.series - record.get(x.id)!.series || record.get(y.id)!.games - record.get(x.id)!.games || x.name.localeCompare(y.name, 'en'));
  all.push(playSeries(rng, {
    id: 'DEMO-SF1', stage: 'Semifinal', teams: [owls, fourth], bestOf: 5, start: Date.UTC(2026, 10, 14, 15), patch: '16.23',
    winners: [owls.id, fourth.id, owls.id, owls.id], listed: true,
  }));
  all.push(playSeries(rng, {
    id: 'DEMO-SF2', stage: 'Semifinal', teams: [foxes, third], bestOf: 5, start: Date.UTC(2026, 10, 15, 15), patch: '16.23',
    winners: [foxes.id, third.id, third.id, foxes.id, foxes.id], listed: true,
  }));
  all.push(playSeries(rng, {
    id: DEMO_FINAL_ID, stage: 'Grand Final', teams: [owls, foxes], bestOf: 5, start: Date.UTC(2026, 10, 29, 15), patch: '16.23',
    winners: [foxes.id, owls.id, foxes.id, owls.id, owls.id], listed: true,
  }));
  return all;
}

function feed(series: Series): Buffer {
  const lines: string[] = [];
  let seq = 0;
  const push = (ms: number, event: object) => lines.push(JSON.stringify({ occurredAt: iso(ms), sequenceNumber: ++seq, events: [event] }));
  push(series.games[0].start - 30 * MINUTE, { id: `${series.id}-feed-start`, type: 'grid-started-feed' });
  // GRID announces the series format when the series starts.
  push(series.games[0].start - 25 * MINUTE, {
    id: `${series.id}-series-start`, type: 'tournament-started-series', target: { id: series.id },
    seriesState: { id: series.id, format: `best-of-${series.bestOf}` },
  });
  for (const g of series.games) {
    g.champions.forEach((c, i) => {
      const [side, kind] = STANDARD_ORDER[i];
      const team = side === 'blue' ? g.blue : g.red;
      push(g.start - 12 * MINUTE + i * 30_000, {
        id: `${g.id}-a${i + 1}`,
        type: kind === 'pick' ? 'team-picked-character' : 'team-banned-character',
        actor: { id: team.id, state: { name: team.name, side } },
        target: { id: `C-${championKey(c)}`, state: { name: c } },
        seriesStateDelta: { games: [{ id: g.id, draftActions: [{ sequenceNumber: i + 1 }] }] },
      });
    });
    const boundary = (ms: number, type: string, actorId = 'SERIES') => push(ms, {
      id: `${g.id}-${type}`, type, actor: { id: actorId }, target: { id: g.id }, seriesStateDelta: { games: [{ id: g.id }] },
    });
    boundary(g.start, 'series-started-game');
    boundary(g.end, 'team-won-game', g.winner.id);
    boundary(g.end, 'series-ended-game');
  }
  return zlib.zstdCompressSync(Buffer.from(`${lines.join('\n')}\n`));
}

/** Writes the demo league as a GRID-shaped data directory (plus a Data Dragon style `champions.json`). */
export function writeDemoLeague(root: string, options: { includeRegularSeason?: boolean } = {}): void {
  const league = buildLeague();
  fs.mkdirSync(path.join(root, 'lol'), { recursive: true });
  fs.mkdirSync(path.join(root, 'meta'), { recursive: true });
  const csv = (rows: (string | number)[][]) => `${rows.map(toCsvLine).join('\n')}\n`;
  const listed = league.filter((s) => s.listed || options.includeRegularSeason);

  fs.writeFileSync(path.join(root, 'lol', 'series.csv'), csv([
    ['series_id', 'event', 'stage', 'scheduled_start', 'teams', 'file'],
    ...listed.map((s) => [s.id, DEMO_EVENT, s.stage, iso(s.games[0].start), `${s.teams[0].name} vs ${s.teams[1].name}`, `lol/events_${s.id}.jsonl.zst`]),
  ]));
  for (const s of listed) fs.writeFileSync(path.join(root, 'lol', `events_${s.id}.jsonl.zst`), feed(s));

  const side = (g: Game, team: Team) => (g.blue === team ? 'blue' : 'red');
  fs.writeFileSync(path.join(root, 'meta', 'games.csv'), csv([
    ['title', 'series_id', 'game_id', 'game_number', 'patch', 'started_at', 'finished', 'session_valid', 'session', 'winner_team_id', 'team1_id', 'team1_name', 'team1_side', 'team2_id', 'team2_name', 'team2_side'],
    ...league.flatMap((s) => s.games.map((g) => {
      const [t1, t2] = s.teams;
      return ['lol', s.id, g.id, g.number, g.patch, iso(g.start), 'true', 'true', 1, g.winner.id, t1.id, t1.name, side(g, t1), t2.id, t2.name, side(g, t2)];
    })),
  ]));

  const picks = new Map<string, number>();
  const rosterRows: (string | number)[][] = [['title', 'series_id', 'game_id', 'game_number', 'team_id', 'team_name', 'player_id', 'player_name', 'character_name', 'session']];
  for (const s of league) {
    for (const g of s.games) {
      for (const team of s.teams) {
        for (const player of team.players) {
          const champion = g.champions[g.pickers.indexOf(player)];
          picks.set(champion, (picks.get(champion) ?? 0) + 1);
          rosterRows.push(['lol', s.id, g.id, g.number, team.id, team.name, player.id, player.handle, champion, 1]);
        }
      }
    }
  }
  fs.writeFileSync(path.join(root, 'meta', 'rosters.csv'), csv(rosterRows));
  fs.writeFileSync(path.join(root, 'meta', 'characters.csv'), csv([
    ['title', 'character_id', 'name', 'games_played'],
    ...DEMO_CHAMPIONS.map((c) => ['lol', `C-${championKey(c.name)}`, c.name, picks.get(c.name) ?? 0]),
  ]));
  fs.writeFileSync(path.join(root, 'champions.json'), `${JSON.stringify({ version: DEMO_CHAMPION_VERSION, champions: DEMO_CHAMPIONS }, null, 1)}\n`);
}
