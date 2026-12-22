import type { Plan } from './plans.ts';
import type { PickEdit } from './rules.ts';

export class UsageError extends Error {}

export interface ParsedArgs {
  command: string;
  flags: Map<string, string[]>;
  switches: Set<string>;
}

const SWITCHES = new Set(['blind', 'help']);

export function parseArgs(argv: string[]): ParsedArgs {
  const [command = 'help', ...rest] = argv;
  const flags = new Map<string, string[]>();
  const switches = new Set<string>();
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (!token.startsWith('--')) throw new UsageError(`unexpected argument "${token}"`);
    const name = token.slice(2);
    if (SWITCHES.has(name)) {
      switches.add(name);
      continue;
    }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`--${name} needs a value`);
    flags.set(name, [...(flags.get(name) ?? []), value]);
    i++;
  }
  return { command, flags, switches };
}

export function single(args: ParsedArgs, name: string, required: true): string;
export function single(args: ParsedArgs, name: string, required?: false): string | undefined;
export function single(args: ParsedArgs, name: string, required = false): string | undefined {
  const values = args.flags.get(name);
  if (!values || values.length === 0) {
    if (required) throw new UsageError(`--${name} is required`);
    return undefined;
  }
  if (values.length > 1) throw new UsageError(`--${name} may be given only once`);
  return values[0];
}

/** `G1:17=Alistar` → replace the pick at slot 17 of Game 1 with Alistar. */
export function parseEdit(text: string): PickEdit {
  const m = /^G(\d+):(\d+)=(.+)$/i.exec(text.trim());
  if (!m) throw new UsageError(`--edit must look like G1:17=Alistar (got "${text}")`);
  return { gameNumber: Number(m[1]), slot: Number(m[2]), champion: m[3].trim() };
}

/** `A;Front-line engage;Halyard/support/Alistar,Tidewall/top/Gnar` */
export function parsePlan(text: string): Plan {
  const parts = text.split(';');
  if (parts.length !== 3) throw new UsageError(`--plan must look like "A;Label;Player/role/Champion,Player/role/Champion" (got "${text}")`);
  const [id, label, slotText] = parts.map((p) => p.trim());
  const slots = slotText.split(',').map((s) => {
    const fields = s.split('/').map((f) => f.trim());
    if (fields.length !== 3 || fields.some((f) => f === '')) throw new UsageError(`plan ${id}: slot "${s}" must be Player/role/Champion`);
    return { player: fields[0], role: fields[1], champion: fields[2] };
  });
  if (!id || slots.length < 2 || slots.length > 3) throw new UsageError(`plan ${id || '?'}: needs an id and two or three champion-role assignments`);
  return { id, label, slots };
}
