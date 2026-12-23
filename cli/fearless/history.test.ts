import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlayerHistories } from './history.ts';
import { buildLedger } from './ledger.ts';
import { FOXES, OWLS } from './test-fixtures.ts';
import type { GameMeta, RosterRow } from './types.ts';

test('roster rows without a champion name count neither as a game nor as a champion', () => {
  const games: GameMeta[] = [1, 2, 3, 4].map((day) => ({
    gameId: 'G' + day, gameNumber: 1, seriesId: 'S' + day, session: 1, patch: '99.1', startedAt: `2026-01-0${day}T00:00:00Z`,
    finished: true, sessionValid: true, winnerTeamId: FOXES.id, teams: [OWLS, FOXES],
  }));
  const row = (gameId: string, champion: string): RosterRow => ({
    gameId, seriesId: 'S' + gameId.slice(1), gameNumber: 1, session: 1, teamId: FOXES.id, teamName: FOXES.name,
    playerId: 'P-Kade', playerName: 'Kade', champion,
  });
  const rows = [row('G1', 'Juniper'), row('G2', ''), row('G2', 'Juniper'), row('G3', '  '), row('G4', 'Juniper')];
  const histories = buildPlayerHistories(rows, games, { before: '2026-01-05T00:00:00Z', players: [{ playerId: 'P-Kade', player: 'Kade', teamId: FOXES.id }] });
  const kade = histories.get('P-Kade')!;
  assert.equal(kade.games, 3, 'G3 has no recorded champion; the blank G2 row does not hide the named one');
  assert.deepEqual([...kade.champions.values()].map(({ champion, count }) => [champion, count]), [['Juniper', 3]]);
  assert.equal(kade.patches?.get('99.1')?.games, 3);

  const ledger = buildLedger({ games: [], targetGame: 1, planTeam: OWLS, opponent: FOXES, planHistories: [], opponentHistories: [kade] });
  assert.deepEqual(ledger.banTargets.map(({ champion }) => champion), ['Juniper']);
  assert.ok(ledger.pools[1].players[0].comfort.every(({ champion }) => champion.trim()), 'no blank champion reaches the ledger');
});
