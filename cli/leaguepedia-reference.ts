/**
 * Writes an independent pick/ban reference CSV for one match of a team from Leaguepedia's public
 * Cargo tables (PicksAndBansS7 joined to ScoreboardGames). Output goes to a git-ignored path.
 * Champions are not printed, so a pre-registered target game can stay unseen until the comparison.
 *
 *   node cli/leaguepedia-reference.ts --date YYYY-MM-DD --team <team> --out local-data/references/<series-id>.csv [--match <MatchId>]
 *
 * Games are grouped by Leaguepedia's MatchId. If the date and team return more than one match, the
 * script lists them (ids, teams, game numbers) and exits until --match chooses one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { referenceCsv, selectMatch, SLOT_FIELDS, type CargoGame } from './fearless/leaguepedia.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const date = arg('date');
  const team = arg('team');
  const out = arg('out');
  const matchId = arg('match');
  if (!date || !team || !out || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error('usage: node cli/leaguepedia-reference.ts --date YYYY-MM-DD --team <name fragment> --out <file.csv> [--match <MatchId>]');
    process.exit(1);
  }
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const fields = [...SLOT_FIELDS.map(([f]) => `PB.${f}`), 'PB.Team1', 'PB.Team2', 'SG.Team1=Blue', 'SG.Team2=Red', 'PB.GameId', 'PB.MatchId', 'SG.DateTime_UTC=DT', 'SG.N_GameInMatch=GN', 'SG.OverviewPage=OP'];
  const safeTeam = team.replace(/["\\]/g, '');
  const where = `SG.DateTime_UTC >= "${date}" AND SG.DateTime_UTC < "${next}" AND (PB.Team1 LIKE "%${safeTeam}%" OR PB.Team2 LIKE "%${safeTeam}%")`;
  const url = new URL('https://lol.fandom.com/api.php');
  url.search = new URLSearchParams({
    action: 'cargoquery',
    format: 'json',
    limit: '50',
    tables: 'PicksAndBansS7=PB,ScoreboardGames=SG',
    join_on: 'PB.GameId=SG.GameId',
    fields: fields.join(','),
    where,
  }).toString();
  const res = await fetch(url, { headers: { 'User-Agent': 'fearless-ledger-prototype/0.1 (hackathon research)' } });
  if (!res.ok) throw new Error(`Leaguepedia returned HTTP ${res.status}`);
  const body = (await res.json()) as { cargoquery?: { title: CargoGame }[]; error?: unknown };
  if (!body.cargoquery) throw new Error(`Leaguepedia error: ${JSON.stringify(body.error)}`);
  const { match, games } = selectMatch(body.cargoquery.map((r) => r.title), matchId);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, referenceCsv(match, games));
  console.log(`wrote match ${match.matchId} (${match.teams}; G${match.games.join(', G')}) from ${match.overviewPage} to ${out}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
