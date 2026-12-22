/**
 * Saves Riot Data Dragon's champion list for one patch to a git-ignored local file, used by the
 * Fearless CLI to validate `--plan` and `--edit` champion names.
 *
 *   node cli/ddragon-champions.ts --patch 15.11 [--out local-data/champions/15.11.json]
 *
 * Data Dragon is Riot's public static client data, not GRID data. Only ids and names are kept.
 */
import fs from 'node:fs';
import path from 'node:path';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const patch = arg('patch');
  if (!patch || !/^\d+\.\d+$/.test(patch)) {
    console.error('usage: node cli/ddragon-champions.ts --patch <major.minor> [--out <file.json>]');
    process.exit(1);
  }
  const out = arg('out') ?? path.join('local-data', 'champions', `${patch}.json`);
  const versions = (await getJson('https://ddragon.leagueoflegends.com/api/versions.json')) as string[];
  const version = versions.find((v) => v.startsWith(`${patch}.`));
  if (!version) throw new Error(`Data Dragon has no version for patch ${patch}`);
  const body = (await getJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)) as {
    data: Record<string, { id: string; name: string }>;
  };
  const champions = Object.values(body.data).map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify({ source: 'Riot Data Dragon', version, champions }, null, 1)}\n`);
  console.log(`wrote ${champions.length} champions for Data Dragon ${version} to ${out}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
