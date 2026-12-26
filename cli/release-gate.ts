/**
 * Release gate: stops GRID-derived content (licensed for the hackathon only) from being committed or published.
 *
 *   node cli/release-gate.ts [--dist dist-pages] [--data <GRID data dir>] [--history]
 *
 * Structural checks cover tracked and unignored source files and every file in --dist. They check for
 * raw feeds, GRID metadata, local-data files, environment files and known local reports.
 * In --dist, every `sample/*.json` series id must be fictional, the test-fixture marker must not appear, and text
 * files must not contain absolute build-machine paths.
 *
 * Deny list (only when the GRID data dir exists: --data, env STL_DATA_DIR, or ../stl-hackathon-2026-grid-starter):
 * series ids from lol/series.csv, team names from meta/games.csv (case-insensitive) and player names from
 * meta/rosters.csv (case-sensitive), each on word boundaries, searched in tracked text files and --dist. The list is
 * kept in memory only; just the matches are printed.
 *
 * Exit code: 0 no findings, 1 findings, 2 usage or environment error.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from './fearless/csv.ts';
import { isFictionalSeries } from './fearless/workspace-types.ts';

const USAGE = `usage: node cli/release-gate.ts [--dist <build dir>] [--data <GRID data dir>] [--history]
  --dist  also check a build output directory (e.g. dist-pages)
  --data  GRID data dir for the deny list (default: env STL_DATA_DIR, else ../stl-hackathon-2026-grid-starter;
          skipped with a note when absent)
  --history  check reachable local Git history for restricted files and exact GRID series IDs`;

/** Test-fixture champion that only exists in the invented datasets' hidden games (cli/fearless/sample-dataset.ts). */
const FIXTURE_MARKER = /leakmarker/gi;
/** Absolute build-machine paths (Windows user or temp folders, Unix temp or home folders) in published files. */
const LOCAL_PATH = /[A-Za-z]:\\\\?(?:Users|Windows)\\\\?|(?<![\w.])\/(?:tmp|home|Users|var\/folders)\/|AppData|fearless-pages-/g;
const DATA_FILES = ['lol/series.csv', 'meta/games.csv', 'meta/rosters.csv'];
const DATA_DIRECTORIES = new Set(['stl-hackathon-2026-grid-starter', 'raw_data', 'meta', 'lol', 'val', 'val-ability-supplements']);
const DATA_METADATA = new Set(['series.csv', 'games.csv', 'rosters.csv', 'characters.csv', 'players.csv', 'teams.csv', 'tournaments.csv']);
const MIN_NAME_LENGTH = 3;
const SKIPPED_FILES = new Set(['package-lock.json']);
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.zst', '.gz', '.zip', '.pdf', '.wasm', '.mp3', '.mp4', '.webm',
]);

export interface Finding {
  /** Repository-relative path with forward slashes. */
  path: string;
  line?: number;
  kind: string;
  text: string;
}

export interface DenyList {
  seriesIds: Set<string>;
  teams: Set<string>;
  players: Set<string>;
}

export interface ScanOptions {
  /** Repository root; tracked paths and reported paths are relative to it. */
  root: string;
  /** Tracked paths relative to root, forward slashes (as printed by `git ls-files`). */
  tracked: string[];
  /** Build output directory, absolute or relative to root. */
  distDir?: string;
  deny?: DenyList;
}

export interface ScanResult {
  findings: Finding[];
  /** Tracked files whose content was searched (text files present on disk). */
  trackedScanned: number;
  distFiles: number;
}

class GateError extends Error {}

export function formatFinding(f: Finding): string {
  return `${f.path}${f.line === undefined ? '' : `:${f.line}`}  ${f.kind}  ${f.text}`;
}

/** Path rules shared by tracked files and build output. `relPath` uses forward slashes. */
export function pathFindings(relPath: string, reportPath = relPath): Finding[] {
  const segments = relPath.toLowerCase().split('/');
  const name = segments[segments.length - 1];
  const dirs = segments.slice(0, -1);
  const findings: Finding[] = [];
  const add = (kind: string, text: string) => findings.push({ path: reportPath, kind, text });
  if (dirs.includes('local-data')) add('local-data', 'local-data/');
  if (/\.(zst|jsonl)$/i.test(name) || /^events_.*\.json/i.test(name)) add('raw-data-file', name);
  if (/^(drafts|recall-at-10|reference-audit)\.json$/i.test(name)) add('local-report', name);
  const dataDir = dirs.find((d) => DATA_DIRECTORIES.has(d));
  if (dataDir) add('data-dir', `${dataDir}/`);
  if (DATA_METADATA.has(name)) add('data-metadata', name);
  if (/^\.env/i.test(name)) add('env-file', name);
  return findings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectSeriesIds(value: unknown, ids: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectSeriesIds(item, ids);
  } else if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      if ((key === 'seriesId' || key === 'series_id') && (typeof item === 'string' || typeof item === 'number')) ids.push(String(item));
      else collectSeriesIds(item, ids);
    }
  }
}

/** `sample/*.json` in the build output: the file-name prefix, catalog ids and every `seriesId` must be fictional. */
export function sampleFindings(distRel: string, reportPath: string, text: string): Finding[] {
  const match = /^sample\/([^/]+)\.json$/.exec(distRel);
  if (!match) return [];
  const stem = match[1];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [{ path: reportPath, kind: 'bad-sample', text: 'not valid JSON' }];
  }
  const ids: string[] = [];
  if (stem === 'series') {
    if (!Array.isArray(data)) return [{ path: reportPath, kind: 'bad-sample', text: 'series catalog is not an array' }];
    for (const entry of data) {
      if (isRecord(entry) && (typeof entry.id === 'string' || typeof entry.id === 'number')) ids.push(String(entry.id));
      else return [{ path: reportPath, kind: 'bad-sample', text: 'series catalog entry without an id' }];
    }
  } else if (stem.includes('_') && !/^team_[A-Za-z0-9-]+$/.test(stem)) {
    ids.push(stem.slice(0, stem.indexOf('_')));
  }
  collectSeriesIds(data, ids);
  const locate = lineLocator(text);
  return [...new Set(ids)]
    .filter((id) => !isFictionalSeries(id))
    .map((id) => {
      const index = text.indexOf(JSON.stringify(id));
      return { path: reportPath, line: index >= 0 ? locate(index) : undefined, kind: 'non-fictional-series', text: id };
    });
}

function lineLocator(text: string): (index: number) => number {
  let starts: number[] | undefined;
  return (index) => {
    if (!starts) {
      starts = [0];
      for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    }
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

interface Matcher {
  kind: string;
  regex: RegExp;
}

function escapeRegExp(value: string): string {
  // Only syntax characters: identity escapes such as `\-` are invalid with the `u` flag.
  return value.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

/** Word-boundary matchers that also work for names starting or ending with punctuation or digits. */
export function denyMatchers(deny: DenyList): Matcher[] {
  const edge = '[\\p{L}\\p{N}_]';
  const build = (kind: string, values: Set<string>, flags: string): Matcher[] => {
    if (values.size === 0) return [];
    const alternatives = [...values].sort((a, b) => b.length - a.length || a.localeCompare(b)).map(escapeRegExp);
    return [{ kind, regex: new RegExp(`(?<!${edge})(?:${alternatives.join('|')})(?!${edge})`, flags) }];
  };
  return [
    ...build('grid-series-id', deny.seriesIds, 'gu'),
    ...build('grid-team', deny.teams, 'giu'),
    ...build('grid-player', deny.players, 'gu'),
  ];
}

function textFindings(reportPath: string, text: string, matchers: Matcher[], withLines = true): Finding[] {
  const findings: Finding[] = [];
  const locate = lineLocator(text);
  for (const { kind, regex } of matchers) {
    regex.lastIndex = 0;
    for (let m = regex.exec(text); m; m = regex.exec(text)) {
      findings.push({ path: reportPath, line: withLines ? locate(m.index) : undefined, kind, text: m[0] });
    }
  }
  return findings;
}

function isBinary(file: string, data: Buffer): boolean {
  return BINARY_EXTENSIONS.has(path.extname(file).toLowerCase()) || data.subarray(0, 8000).includes(0);
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((rel) => statSync(path.join(dir, rel)).isFile())
    .map(toPosix)
    .sort();
}

function readIfFile(file: string): Buffer | undefined {
  try {
    return statSync(file).isFile() ? readFileSync(file) : undefined;
  } catch {
    return undefined; // tracked but deleted in the working tree
  }
}

function uniqueSorted(findings: Finding[]): Finding[] {
  const seen = new Map<string, Finding>();
  for (const f of findings) seen.set(`${f.path}\0${f.line ?? 0}\0${f.kind}\0${f.text}`, f);
  return [...seen.values()].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : (a.line ?? 0) - (b.line ?? 0) || a.kind.localeCompare(b.kind) || a.text.localeCompare(b.text));
}

export function scan(options: ScanOptions): ScanResult {
  const root = path.resolve(options.root);
  const matchers = options.deny ? denyMatchers(options.deny) : [];
  const findings: Finding[] = [];
  let trackedScanned = 0;

  for (const rel of options.tracked) {
    findings.push(...pathFindings(rel));
    if (matchers.length === 0 || SKIPPED_FILES.has(path.posix.basename(rel))) continue;
    const data = readIfFile(path.join(root, rel));
    if (!data || isBinary(rel, data)) continue;
    trackedScanned++;
    findings.push(...textFindings(rel, data.toString('utf8'), matchers));
  }

  let distFiles = 0;
  if (options.distDir !== undefined) {
    const dist = path.resolve(root, options.distDir);
    if (!existsSync(dist) || !statSync(dist).isDirectory()) throw new GateError(`dist directory not found: ${dist}`);
    for (const rel of listFiles(dist)) {
      distFiles++;
      const reportPath = toPosix(path.relative(root, path.join(dist, rel)));
      const data = readFileSync(path.join(dist, rel));
      const binary = isBinary(rel, data);
      findings.push(...pathFindings(rel, reportPath));
      findings.push(...textFindings(reportPath, data.toString('latin1'), [{ kind: 'fixture-marker', regex: FIXTURE_MARKER }], !binary));
      if (binary) continue;
      const text = data.toString('utf8');
      findings.push(...sampleFindings(rel, reportPath, text));
      findings.push(...textFindings(reportPath, text, [{ kind: 'local-path', regex: LOCAL_PATH }]));
      findings.push(...textFindings(reportPath, text, matchers));
    }
  }

  return { findings: uniqueSorted(findings), trackedScanned, distFiles };
}

function addName(target: Set<string>, value: string | undefined, minLength: number): void {
  const name = value?.trim();
  if (name && name.length >= minLength) target.add(name);
}

/** Reads the GRID deny list into memory. Missing CSVs are reported in `notes`; nothing is written anywhere. */
export function loadDenyList(dataDir: string): { deny: DenyList; notes: string[] } {
  const notes: string[] = [];
  const rows = (rel: string): Record<string, string>[] => {
    const file = path.join(dataDir, rel);
    if (!existsSync(file)) {
      notes.push(`${rel} not found in the data dir; that part of the deny list is skipped`);
      return [];
    }
    return parseCsv(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  };
  const deny: DenyList = { seriesIds: new Set(), teams: new Set(), players: new Set() };
  for (const row of rows('lol/series.csv')) addName(deny.seriesIds, row.series_id, 1);
  for (const row of rows('meta/games.csv')) {
    addName(deny.teams, row.team1_name, MIN_NAME_LENGTH);
    addName(deny.teams, row.team2_name, MIN_NAME_LENGTH);
  }
  for (const row of rows('meta/rosters.csv')) addName(deny.players, row.player_name, MIN_NAME_LENGTH);
  return { deny, notes };
}

export function resolveDataDir(flag: string | undefined, env: Record<string, string | undefined>, root: string): { dir: string; source: string } {
  if (flag) return { dir: path.resolve(flag), source: '--data' };
  if (env.STL_DATA_DIR) return { dir: path.resolve(env.STL_DATA_DIR), source: 'STL_DATA_DIR' };
  return { dir: path.resolve(root, '..', 'stl-hackathon-2026-grid-starter'), source: 'default' };
}

function hasGridData(dir: string): boolean {
  return existsSync(dir) && statSync(dir).isDirectory() && DATA_FILES.some((rel) => existsSync(path.join(dir, rel)));
}

function git(args: string[], cwd: string): string {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new GateError(`git ${args.join(' ')} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function scanHistory(root: string, deny?: DenyList): Finding[] {
  const findings: Finding[] = [];
  const seriesIds = denyMatchers({ seriesIds: deny?.seriesIds ?? new Set(), teams: new Set(), players: new Set() });
  const seen = new Set<string>();
  for (const commit of git(['rev-list', '--all'], root).trim().split(/\r?\n/).filter(Boolean)) {
    for (const item of git(['ls-tree', '-r', '-z', commit], root).split('\0').filter(Boolean)) {
      const tab = item.indexOf('\t');
      const rel = item.slice(tab + 1);
      const [, type, oid] = item.slice(0, tab).split(' ');
      if (type !== 'blob' || seen.has(oid + ':' + rel)) continue;
      seen.add(oid + ':' + rel);
      const label = 'history ' + commit.slice(0, 10) + ':' + rel;
      findings.push(...pathFindings(rel, label));
      if (seriesIds.length && !BINARY_EXTENSIONS.has(path.posix.extname(rel).toLowerCase()) && !SKIPPED_FILES.has(path.posix.basename(rel))) {
        findings.push(...textFindings(label, git(['cat-file', 'blob', oid], root), seriesIds));
      }
    }
  }
  return uniqueSorted(findings);
}

function parseCliArgs(argv: string[]): { dist?: string; data?: string; help: boolean; history: boolean } {
  const out: { dist?: string; data?: string; help: boolean; history: boolean } = { help: false, history: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
      continue;
    }
    if (arg === '--history') {
      out.history = true;
      continue;
    }
    const [flag, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    if (flag !== '--dist' && flag !== '--data') throw new GateError(`unknown argument "${arg}"`);
    const value = inline ?? argv[++i];
    if (!value || (inline === undefined && value.startsWith('--'))) throw new GateError(`${flag} needs a value`);
    if (flag === '--dist') out.dist = value;
    else out.data = value;
  }
  return out;
}

export function main(argv: string[], env: Record<string, string | undefined> = process.env, cwd = process.cwd()): number {
  try {
    const args = parseCliArgs(argv);
    if (args.help) {
      console.log(USAGE);
      return 0;
    }
    const root = path.resolve(git(['rev-parse', '--show-toplevel'], cwd).trim());
    const tracked = [...new Set(git(['ls-files', '--cached', '--others', '--exclude-standard', '-z'], root).split('\0').filter(Boolean))];

    const data = resolveDataDir(args.data, env, root);
    let deny: DenyList | undefined;
    let denyNote: string;
    if (hasGridData(data.dir)) {
      const loaded = loadDenyList(data.dir);
      deny = loaded.deny;
      for (const note of loaded.notes) console.log(`note: ${note}`);
      denyNote = `deny list: ${deny.seriesIds.size} series ids, ${deny.teams.size} team names, ${deny.players.size} player names`;
    } else if (data.source === '--data') {
      throw new GateError(`--data ${data.dir} has none of ${DATA_FILES.join(', ')}`);
    } else {
      console.log(`note: no GRID data dir at ${data.dir} (${data.source}); data-derived deny list skipped, structural checks only`);
      denyNote = 'deny list: skipped';
    }

    const result = scan({ root, tracked, distDir: args.dist === undefined ? undefined : path.resolve(cwd, args.dist), deny });
    if (args.history) result.findings.push(...scanHistory(root, deny));
    for (const finding of result.findings) console.log(formatFinding(finding));
    const files = new Set(result.findings.map((f) => f.path)).size;
    const checked = `${tracked.length} source paths (${result.trackedScanned} searched)${args.dist === undefined ? '' : `, ${result.distFiles} dist files`}; ${denyNote}`;
    console.log(result.findings.length > 0
      ? `release-gate: FAIL - ${result.findings.length} finding(s) in ${files} file(s); ${checked}`
      : `release-gate: OK - no findings; ${checked}`);
    return result.findings.length > 0 ? 1 : 0;
  } catch (e) {
    if (e instanceof GateError) {
      console.error(`release-gate: error: ${e.message}\n\n${USAGE}`);
      return 2;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
