/**
 * Invented teams, players and champions for automated tests. No GRID records are used here.
 */
import type { PlayerHistory } from './history.ts';
import { championKey } from './rules.ts';
import type { DraftAction, DraftKind, FeedEvent, GameDraft, GameMeta, MetaTeam, Side } from './types.ts';

export const OWLS: MetaTeam = { id: 'T-OWL', name: 'Harbor Owls' };
export const FOXES: MetaTeam = { id: 'T-FOX', name: 'Granite Foxes' };

/** Standard tournament draft order, used only to build fixtures. The parser never assumes it. */
export const STANDARD_ORDER: [Side, DraftKind][] = [
  ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'],
  ['blue', 'pick'], ['red', 'pick'], ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
  ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'],
  ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
];

const POOL = [
  'Aster', 'Brine', 'Cinder', 'Dusk', 'Ember', 'Fable', 'Gale', 'Hollow', 'Iris', 'Juniper',
  'Kestrel', 'Lumen', 'Marrow', 'Nettle', 'Onyx', 'Pike', 'Quill', 'Rune', 'Sable', 'Thistle',
  'Umber', 'Vesper', 'Wisp', 'Yarrow', 'Zephyr', 'Alder', 'Bramble', 'Cobalt', 'Drift', 'Elm',
  'Flint', 'Garnet', 'Heron', 'Ivy', 'Jasper', 'Kelp', 'Larch', 'Moss', 'Nimbus', 'Opal',
  'Pebble', 'Quartz', 'Reed', 'Slate', 'Tansy', 'Urchin', 'Vale', 'Willow', 'Yew', 'Zinc',
  'Acorn', 'Basalt', 'Clover', 'Dune', 'Fern', 'Gorse', 'Hazel', 'Indigo', 'Lichen', 'Mica',
];

/** Twenty distinct invented champions for game `n` (1-based), disjoint across games 1-3. */
export function championsForGame(n: number): string[] {
  return POOL.slice((n - 1) * 20, n * 20);
}

export interface GameSpec {
  gameId: string;
  gameNumber: number;
  blue: MetaTeam;
  red: MetaTeam;
  /** Champions in slot order (normally 20). */
  champions: string[];
  /** Per-team side label as the feed reports it; defaults to the metadata side. */
  feedSides?: Record<string, string>;
  winner?: MetaTeam;
}

export function gameSpec(gameNumber: number, overrides: Partial<GameSpec> = {}): GameSpec {
  const odd = gameNumber % 2 === 1;
  return {
    gameId: `G-${gameNumber}`,
    gameNumber,
    blue: odd ? OWLS : FOXES,
    red: odd ? FOXES : OWLS,
    champions: championsForGame(gameNumber),
    ...overrides,
  };
}

export interface FeedBuilder {
  events: FeedEvent[];
  seq: () => number;
}

export function newFeed(): FeedBuilder {
  let n = 0;
  return { events: [], seq: () => ++n };
}

export function draftEvent(b: FeedBuilder, spec: GameSpec, slot: number, overrides: Partial<FeedEvent> = {}): FeedEvent {
  const [side, kind] = STANDARD_ORDER[slot - 1];
  const team = side === 'blue' ? spec.blue : spec.red;
  const champion = spec.champions[slot - 1];
  return {
    session: 1,
    envelopeSequence: b.seq(),
    occurredAt: `2030-01-0${spec.gameNumber}T10:${String(slot).padStart(2, '0')}:00Z`,
    eventId: `${spec.gameId}-a${slot}`,
    type: kind === 'pick' ? 'team-picked-character' : 'team-banned-character',
    actorId: team.id,
    actorName: team.name,
    actorSide: spec.feedSides?.[team.id] ?? side,
    targetId: `C-${championKey(champion)}`,
    targetName: champion,
    deltaGameId: spec.gameId,
    draftSequence: slot,
    ...overrides,
  };
}

export function reversalOf(b: FeedBuilder, reversed: FeedEvent, overrides: Partial<FeedEvent> = {}): FeedEvent {
  return {
    ...reversed,
    envelopeSequence: b.seq(),
    eventId: `${reversed.eventId}-rev`,
    type: reversed.type.replace('team-', 'team-!'),
    revertedEventId: reversed.eventId,
    ...overrides,
  };
}

export function boundaryEvent(b: FeedBuilder, type: string, spec: GameSpec, actor?: MetaTeam): FeedEvent {
  return {
    session: 1,
    envelopeSequence: b.seq(),
    occurredAt: `2030-01-0${spec.gameNumber}T11:00:00Z`,
    eventId: `${spec.gameId}-${type}`,
    type,
    actorId: actor?.id ?? 'SERIES',
    targetId: spec.gameId,
    deltaGameId: spec.gameId,
  };
}

/** Appends a full game: its draft (before the game start, as in GRID), start, winner and end. */
export function appendGame(b: FeedBuilder, spec: GameSpec, options: { skipSlots?: number[] } = {}): void {
  for (let slot = 1; slot <= spec.champions.length; slot++) {
    if (options.skipSlots?.includes(slot)) continue;
    b.events.push(draftEvent(b, spec, slot));
  }
  appendStartAndEnd(b, spec);
}

export function appendStartAndEnd(b: FeedBuilder, spec: GameSpec): void {
  b.events.push(boundaryEvent(b, 'series-started-game', spec));
  b.events.push(boundaryEvent(b, 'team-won-game', spec, spec.winner ?? spec.blue));
  b.events.push(boundaryEvent(b, 'series-ended-game', spec));
}

export function metaFor(spec: GameSpec, overrides: Partial<GameMeta> = {}): GameMeta {
  return {
    seriesId: 'S-1',
    gameId: spec.gameId,
    gameNumber: spec.gameNumber,
    patch: '99.1',
    startedAt: `2030-01-0${spec.gameNumber}T11:00:00Z`,
    finished: true,
    sessionValid: true,
    session: 1,
    winnerTeamId: (spec.winner ?? spec.blue).id,
    teams: [
      { ...spec.blue, side: 'blue' },
      { ...spec.red, side: 'red' },
    ],
    ...overrides,
  };
}

/** A validated GameDraft built directly (for rules and plan tests). */
export function draft(spec: GameSpec, players: Record<string, string> = {}): GameDraft {
  const actions: DraftAction[] = spec.champions.map((champion, i) => {
    const [side, kind] = STANDARD_ORDER[i];
    const team = side === 'blue' ? spec.blue : spec.red;
    return {
      slot: i + 1,
      kind,
      teamId: team.id,
      teamName: team.name,
      champion,
      metaSide: side,
      feedSide: side,
      player: kind === 'pick' ? players[champion] : undefined,
    };
  });
  return {
    gameNumber: spec.gameNumber,
    gameId: spec.gameId,
    teams: [{ ...spec.blue, side: 'blue' }, { ...spec.red, side: 'red' }],
    actions,
    status: 'ok',
    sideCheck: 'agree',
    issues: [],
  };
}

export function history(player: string, teamId: string, games: number, counts: Record<string, number>): PlayerHistory {
  return {
    playerId: `P-${player}`,
    player,
    teamId,
    games,
    champions: new Map(Object.entries(counts).map(([champion, count]) => [championKey(champion), { champion, count }])),
  };
}
