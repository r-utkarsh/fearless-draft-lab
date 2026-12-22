import type { Plan } from './plans.ts';
import { championKey, type PickEdit } from './rules.ts';

/**
 * Trusted champion names for validating coach input (`--plan`, `--edit`).
 *
 * Preferred source: Riot Data Dragon `champion.json` for the series patch, saved locally by
 * `cli/ddragon-champions.ts`. It lists every champion in the client on that patch, whether or not it
 * appears in this series, the player's history or the GRID sample. It cannot tell whether a champion
 * was disabled for the tournament (e.g. a new release under a pro-play hold); that stays unverified.
 *
 * Fallback: GRID `meta/characters.csv` (LoL rows). These are official names, but only of champions
 * that appear somewhere in the dataset, so a real but never-played champion is rejected, and the list
 * is not patch-specific.
 */
export interface ChampionCatalog {
  source: string;
  /** Patch the list describes, when patch-specific. */
  patch?: string;
  kind: 'patch-list' | 'dataset-observed';
  size: number;
  byKey: Map<string, string>;
}

/** Common spelling variants, applied only when the canonical name is in the catalog. */
const COMMON_ALIASES: Record<string, string[]> = {
  'Nunu & Willump': ['Nunu', 'Nunu and Willump'],
  Wukong: ['MonkeyKing', 'Wu Kong'],
  'Renata Glasc': ['Renata'],
  'Jarvan IV': ['Jarvan', 'J4'],
  'Dr. Mundo': ['Mundo'],
  'Aurelion Sol': ['ASol'],
  'Twisted Fate': ['TF'],
  'Miss Fortune': ['MF'],
};

export function buildCatalog(
  entries: { name: string; aliases?: string[] }[],
  meta: { source: string; patch?: string; kind: ChampionCatalog['kind'] },
): ChampionCatalog {
  const byKey = new Map<string, string>();
  for (const e of entries) byKey.set(championKey(e.name), e.name);
  for (const e of entries) {
    for (const a of [...(e.aliases ?? []), ...(COMMON_ALIASES[e.name] ?? [])]) {
      const k = championKey(a);
      if (!byKey.has(k)) byKey.set(k, e.name);
    }
  }
  return { ...meta, size: entries.length, byKey };
}

/** Accepts Riot's `champion.json` (`{version, data: {Id: {id, name}}}`) or the trimmed file written by `ddragon-champions.ts`. */
export function catalogFromDataDragon(json: unknown, source: string): ChampionCatalog {
  const j = json as { version?: string; data?: Record<string, { id?: string; name?: string }>; champions?: { id?: string; name?: string }[] };
  const list = j.champions ?? Object.values(j.data ?? {});
  const entries = list.filter((c) => c.name).map((c) => ({ name: c.name!, aliases: c.id ? [c.id] : [] }));
  if (entries.length === 0) throw new Error(`${source}: no champions found (expected Data Dragon champion.json)`);
  return buildCatalog(entries, { source, patch: j.version, kind: 'patch-list' });
}

export function catalogFromGridCharacters(rows: Record<string, string>[], source: string): ChampionCatalog {
  const names = rows.filter((r) => r.title === 'lol' && r.name?.trim()).map((r) => ({ name: r.name.trim() }));
  return buildCatalog(names, { source, kind: 'dataset-observed' });
}

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

export type ChampionResolution = { ok: true; name: string } | { ok: false; suggestions: string[] };

export function resolveChampion(catalog: ChampionCatalog, input: string): ChampionResolution {
  const key = championKey(input);
  const hit = key ? catalog.byKey.get(key) : undefined;
  if (hit) return { ok: true, name: hit };
  const suggestions = [...new Set(
    [...catalog.byKey.entries()]
      .map(([k, name]) => ({ name, d: distance(key, k) }))
      .filter((x) => x.d <= Math.max(1, Math.floor(key.length / 4)))
      .sort((a, b) => a.d - b.d || a.name.localeCompare(b.name))
      .map((x) => x.name),
  )].slice(0, 3);
  return { ok: false, suggestions };
}

export interface ValidatedInputs {
  plans: Plan[];
  edit?: PickEdit;
  errors: string[];
  /** Inputs normalized to the catalog spelling, e.g. `kaisa -> Kai'Sa`. */
  normalized: string[];
}

/** Validates every plan champion and the edit champion; returns copies using catalog spelling. */
export function validateChampionInputs(catalog: ChampionCatalog, plans: Plan[], edit?: PickEdit): ValidatedInputs {
  const errors: string[] = [];
  const normalized: string[] = [];
  const where = catalog.kind === 'patch-list' ? `the ${catalog.patch ?? '?'} champion list (${catalog.source})` : `the dataset-observed champion list (${catalog.source})`;
  const fix = (input: string, context: string): string => {
    const r = resolveChampion(catalog, input);
    if (!r.ok) {
      errors.push(`${context}: "${input}" is not in ${where}${r.suggestions.length ? `; did you mean ${r.suggestions.join(', ')}?` : ''}`);
      return input;
    }
    if (r.name !== input) normalized.push(`${input} -> ${r.name}`);
    return r.name;
  };
  const outPlans = plans.map((p) => ({ ...p, slots: p.slots.map((s) => ({ ...s, champion: fix(s.champion, `plan ${p.id} (${s.player})`) })) }));
  const outEdit = edit ? { ...edit, champion: fix(edit.champion, `--edit G${edit.gameNumber}:${edit.slot}`) } : undefined;
  return { plans: outPlans, edit: outEdit, errors, normalized: [...new Set(normalized)] };
}
