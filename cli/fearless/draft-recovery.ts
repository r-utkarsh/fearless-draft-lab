import { SLOT_FIELDS } from './leaguepedia.ts';
import type { ReferenceAction } from './reference.ts';
import { championKey } from './rules.ts';
import type { DraftAction, DraftKind, FeedDraftAction, FeedGame, GameDraft, GameMeta, RosterRow } from './types.ts';

export interface DraftRecoveryReference {
  actions: ReferenceAction[];
  champions: ReadonlyMap<string, string>;
}

const recoveryIssueCodes = new Set(['grid-start-snapshot-bans', 'ban-reference-disagrees', 'independent-reference-bans', 'empty-bans', 'unrecorded-bans']);

export function draftRecoveryNotes(game: GameDraft): string[] | undefined {
  const notes = game.issues.filter(({ code }) => recoveryIssueCodes.has(code)).map(({ message }) => message);
  return notes.length ? notes : undefined;
}

interface DraftSlot {
  slot: number;
  kind: DraftKind;
  teamId: string;
}

const sameAction = (a: FeedDraftAction, b: FeedDraftAction) =>
  a.kind === b.kind && a.teamId === b.teamId && a.championId === b.championId && championKey(a.champion) === championKey(b.champion);

function alignSlots(draft: FeedDraftAction[], expected: DraftSlot[]): DraftSlot[] | undefined {
  const matches: DraftSlot[][] = [];
  const visit = (index: number, position: number, assigned: DraftSlot[]) => {
    if (matches.length > 1 || expected.length - position < draft.length - index) return;
    if (position === expected.length) {
      if (index === draft.length) matches.push(assigned);
      return;
    }
    const action = draft[index], slot = expected[position];
    if (action?.kind === slot.kind && action.teamId === slot.teamId) visit(index + 1, position + 1, [...assigned, slot]);
    if (slot.kind === 'ban') visit(index, position + 1, assigned);
  };
  visit(0, 0, []);
  return matches.length === 1 ? matches[0] : undefined;
}

export function recoverShortDraft(game: FeedGame, meta: GameMeta, roster: RosterRow[]) {
  const { draft, startedDraft: snapshot } = game;
  if (!snapshot || draft.length >= SLOT_FIELDS.length || snapshot.length > SLOT_FIELDS.length) return;
  if (snapshot.some((action, i) => action.draftSequence !== i + 1)) return;
  // Every observed event must agree with the snapshot at its own sequence. Fill only missing bans.
  const observed = new Map(draft.map((action) => [action.draftSequence, action]));
  if (observed.size !== draft.length || draft.some((action, i) => {
    const sequence = action.draftSequence;
    return sequence === undefined || sequence < 1 || sequence > snapshot.length ||
      (i > 0 && sequence <= draft[i - 1].draftSequence!) || !sameAction(action, snapshot[sequence - 1]);
  })) return;
  const recovered = snapshot.filter((action) => !observed.has(action.draftSequence));
  if (recovered.some((action) => action.kind !== 'ban')) return;
  const actions = snapshot.map((action) => observed.get(action.draftSequence) ?? action);
  const picks = draft.filter((action) => action.kind === 'pick');
  const rosterKeys = new Set(roster.map((row) => `${row.teamId}:${championKey(row.champion)}`));
  if (picks.length !== 10 || roster.length !== 10 || rosterKeys.size !== 10 || new Set(roster.map((row) => row.playerId)).size !== 10 ||
    !picks.every((action) => rosterKeys.has(`${action.teamId}:${championKey(action.champion)}`))) return;
  if (new Set(actions.map((action) => championKey(action.champion))).size !== actions.length) return;
  // Draft priority can belong to either map side. The first observed pick identifies the first drafter.
  const first = picks[0].teamId;
  const second = meta.teams.find((team) => team.id !== first)?.id;
  if (!second || !meta.teams.some((team) => team.id === first)) return;
  const expected = SLOT_FIELDS.map(([, order, kind], i): DraftSlot => ({ slot: i + 1, teamId: order === 'blue' ? first : second, kind }));
  const aligned = alignSlots(actions, expected);
  if (!aligned) return;
  const used = new Set(aligned.map(({ slot }) => slot));
  return {
    actions, slots: aligned.map(({ slot }) => slot),
    missingBans: expected.filter(({ slot }) => !used.has(slot)).map(({ slot, teamId }) => ({ slot, teamId, confirmedEmpty: false })),
  };
}

/** A complete independent record may resolve missing bans, once all overlapping actions agree by slot. */
export function resolveMissingBans(game: GameDraft, reference: DraftRecoveryReference): void {
  if (!game.missingBans?.length || game.status === 'unresolved' || game.sideCheck !== 'agree') return;
  const rows = reference.actions.filter(({ gameNumber }) => gameNumber === game.gameNumber);
  if (rows.length !== SLOT_FIELDS.length) return;
  const bySlot = new Map(rows.map((row) => [row.slot, row]));
  const agrees = (action: DraftAction, row: ReferenceAction | undefined) =>
    row?.side === action.metaSide && row?.kind === action.kind && championKey(row.champion) === championKey(action.champion);
  if (!game.actions.every((action) => agrees(action, bySlot.get(action.slot)))) {
    game.banOrderDisputed = game.actions.every((action) =>
      action.kind === 'pick' ? agrees(action, bySlot.get(action.slot)) : rows.some((row) => agrees(action, row)));
    const message = game.banOrderDisputed
      ? 'The independent draft record agrees on observed champions, but disagrees on ban order. Ban phases are uncertain.'
      : 'The independent draft record disagrees with observed GRID actions. No bans were recovered from it.';
    game.issues.push({ severity: 'warning', code: 'ban-reference-disagrees', message, gameId: game.gameId, gameNumber: game.gameNumber });
    return;
  }
  const known = new Set(game.actions.map(({ champion }) => championKey(champion)));
  const additions: DraftAction[] = [];
  const empty = new Set<number>();
  for (const { slot, teamId } of game.missingBans) {
    const team = game.teams.find(({ id }) => id === teamId);
    const row = bySlot.get(slot);
    if (!team || row?.kind !== 'ban' || row.side !== team.side) return;
    const key = championKey(row.champion);
    if (key === 'none') empty.add(slot);
    else {
      const champion = reference.champions.get(key);
      if (!champion || known.has(key)) return;
      known.add(key);
      additions.push({ slot, kind: 'ban', teamId, teamName: team.name, champion, metaSide: team.side, source: 'independent-reference' });
    }
  }
  game.actions = [...game.actions, ...additions].sort((a, b) => a.slot - b.slot);
  game.missingBans = game.missingBans.filter(({ slot }) => empty.has(slot)).map((gap) => ({ ...gap, confirmedEmpty: true }));
}
