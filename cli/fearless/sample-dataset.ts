import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { toCsvLine } from './csv.ts';
import { championKey } from './rules.ts';
import { championsForGame, FOXES, OWLS, STANDARD_ORDER } from './test-fixtures.ts';

export const MARKER = 'Leakmarker';
const OWL_PLAYERS = ['Wren', 'Tor', 'Mira', 'Ash', 'Bay'];
const FOX_PLAYERS = ['Kade', 'Lux', 'Moe', 'Nia', 'Oz'];
const EXTRA = ['Saffron', 'Tundra', 'Quince'];

interface Game { n: number; id: string; blue: typeof OWLS; red: typeof OWLS; champions: string[] }

// Earlier series S-0 (before the S-1 cutoff), the source of prior history. Wren's prior champions become
// repair candidates: Aster (G1 slot 1 Owls ban), Brine (G1 slot 2 Foxes ban) and Pebble, which is
// banned only in Game 3 (slot 1) and must therefore never appear as an earlier ban.
const PRIOR = [
  { id: 'H-1', players: { Wren: 'Aster', Kade: 'Brine', Lux: 'Opal' } },
  { id: 'H-2', players: { Wren: 'Brine', Kade: 'Brine', Lux: 'Opal' } },
  { id: 'H-3', players: { Wren: 'Pebble', Kade: 'Zinc', Lux: 'Opal' } },
];

const games: Game[] = [1, 2, 3].map((n) => {
  const champions = championsForGame(n);
  if (n === 3) champions[6] = MARKER;
  return { n, id: `G-${n}`, blue: n % 2 ? OWLS : FOXES, red: n % 2 ? FOXES : OWLS, champions };
});

export function writeDataset(root: string, options: { leakProbe?: boolean } = {}) {
  fs.mkdirSync(path.join(root, 'lol'), { recursive: true });
  fs.mkdirSync(path.join(root, 'meta'), { recursive: true });
  const csv = (rows: (string | number)[][]) => `${rows.map(toCsvLine).join('\n')}\n`;
  fs.writeFileSync(path.join(root, 'lol', 'series.csv'), csv([
    ['series_id', 'event', 'stage', 'scheduled_start', 'teams', 'file'],
    ['S-1', 'Invented Cup', 'Final', '2030-01-01T10:00:00Z', `${OWLS.name} vs ${FOXES.name}`, 'lol/events_S-1.jsonl.zst'],
  ]));
  fs.writeFileSync(path.join(root, 'meta', 'games.csv'), csv([
    ['title', 'series_id', 'game_id', 'game_number', 'patch', 'started_at', 'finished', 'session_valid', 'session', 'winner_team_id', 'team1_id', 'team1_name', 'team1_side', 'team2_id', 'team2_name', 'team2_side'],
    ...games.map((g) => ['lol', 'S-1', g.id, g.n, '99.1', `2030-01-0${g.n}T11:00:00Z`, 'true', 'true', 1, g.blue.id, OWLS.id, OWLS.name, g.blue === OWLS ? 'blue' : 'red', FOXES.id, FOXES.name, g.blue === FOXES ? 'blue' : 'red']),
    ...PRIOR.map((p, i) => ['lol', 'S-0', p.id, i + 1, '99.1', `2029-12-0${i + 1}T11:00:00Z`, 'true', 'true', 1, OWLS.id, OWLS.id, OWLS.name, 'blue', FOXES.id, FOXES.name, 'red']),
  ]));
  const rosterRows: (string | number)[][] = [['title', 'series_id', 'game_id', 'game_number', 'team_id', 'team_name', 'player_id', 'player_name', 'character_name', 'session']];
  for (const g of games) {
    for (const team of [OWLS, FOXES]) {
      const names = team === OWLS ? OWL_PLAYERS : FOX_PLAYERS;
      const picks = g.champions.filter((_, i) => STANDARD_ORDER[i][1] === 'pick' && (STANDARD_ORDER[i][0] === 'blue') === (g.blue === team));
      picks.forEach((c, i) => rosterRows.push(['lol', 'S-1', g.id, g.n, team.id, team.name, `P-${names[i]}`, names[i], c, 1]));
    }
  }
  PRIOR.forEach((p, i) => {
    for (const [name, champion] of Object.entries(p.players)) {
      const team = OWL_PLAYERS.includes(name) ? OWLS : FOXES;
      rosterRows.push(['lol', 'S-0', p.id, i + 1, team.id, team.name, `P-${name}`, name, champion, 1]);
    }
  });
  fs.writeFileSync(path.join(root, 'meta', 'rosters.csv'), csv(rosterRows));
  const allChampions = [...new Set([...games.flatMap((g) => g.champions), ...EXTRA])];
  fs.writeFileSync(path.join(root, 'meta', 'characters.csv'), csv([
    ['title', 'character_id', 'name', 'games_played'],
    ...allChampions.map((c) => ['lol', `C-${championKey(c)}`, c, 1]),
  ]));

  const envelopes: string[] = [];
  let seq = 0;
  const push = (event: object) => envelopes.push(JSON.stringify({ occurredAt: `2030-01-01T00:00:${String(seq % 60).padStart(2, '0')}Z`, sequenceNumber: ++seq, events: [event] }));
  push({ id: 'feed-start', type: 'grid-started-feed' });
  for (const g of games) {
    g.champions.forEach((c, i) => {
      const [side, kind] = STANDARD_ORDER[i];
      const team = side === 'blue' ? g.blue : g.red;
      const actorId = options.leakProbe && g.n === 3 && i === 1 ? 'T-GHOST' : team.id;
      push({
        id: `${g.id}-a${i + 1}`,
        type: kind === 'pick' ? 'team-picked-character' : 'team-banned-character',
        actor: { id: actorId, state: { name: team.name, side } },
        target: { id: `C-${championKey(c)}`, state: { name: c } },
        seriesStateDelta: { games: [{ id: g.id, draftActions: [{ sequenceNumber: i + 1 }] }] },
      });
    });
    const boundary = (type: string, actorId = 'SERIES') => push({ id: `${g.id}-${type}`, type, actor: { id: actorId }, target: { id: g.id }, seriesStateDelta: { games: [{ id: g.id }] } });
    boundary('series-started-game');
    boundary('team-won-game', g.blue.id);
    boundary('series-ended-game');
  }
  if (options.leakProbe) push({
    id: 'stray-a1',
    type: 'team-banned-character',
    actor: { id: OWLS.id, state: { name: OWLS.name, side: 'blue' } },
    target: { id: `C-${championKey(MARKER)}x`, state: { name: `${MARKER}Stray` } },
    seriesStateDelta: { games: [{ id: 'G-4', draftActions: [{ sequenceNumber: 1 }] }] },
  });
  fs.writeFileSync(path.join(root, 'lol', 'events_S-1.jsonl.zst'), zlib.zstdCompressSync(Buffer.from(`${envelopes.join('\n')}\n`)));

  const refRows: (string | number)[][] = [['game', 'slot', 'side', 'kind', 'champion', 'team', 'match']];
  for (const g of games) {
    g.champions.forEach((c, i) => {
      const [side, kind] = STANDARD_ORDER[i];
      refRows.push([g.n, i + 1, side, kind, c, (side === 'blue' ? g.blue : g.red).name, 'Invented Cup_Final_1']);
    });
  }
  fs.writeFileSync(path.join(root, 'reference.csv'), csv(refRows));
  if (!options.leakProbe) return;
  // Bad reference files: a duplicated Game 3 row, an invalid Game 3 row (bad side, other match id),
  // and a duplicated Game 2 row (visible in blind mode).
  const g3Row = refRows.find((r) => r[0] === 3 && r[1] === 7)!;
  fs.writeFileSync(path.join(root, 'ref-dup-g3.csv'), csv([...refRows, g3Row]));
  fs.writeFileSync(path.join(root, 'ref-bad-g3.csv'), csv([...refRows.filter((r) => r !== g3Row), [3, 7, 'purple', 'pick', MARKER, OWLS.name, 'Other Cup_1']]));
  fs.writeFileSync(path.join(root, 'ref-dup-g2.csv'), csv([...refRows, refRows.find((r) => r[0] === 2 && r[1] === 5)!]));
}
