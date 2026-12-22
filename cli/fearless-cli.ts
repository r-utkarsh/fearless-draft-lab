/**
 * Fearless plan-survival CLI (Category 2 prototype).
 *
 *   node cli/fearless-cli.ts inspect --series <id> --team <name|id> [--target-game 3] [--blind]
 *   node cli/fearless-cli.ts compare --series <id> --team <name|id> --edit G1:17=Alistar \
 *        --plan "A;Label;Player/role/Champion,Player/role/Champion" --plan "B;..." \
 *        [--target-game 3] [--reference local-data/references/<id>.csv] [--blind]
 *
 * Common options: --data <STL_DATA_DIR> (default: env STL_DATA_DIR), --session <n> (default 1),
 * --champions <Data Dragon champion.json> (default: local-data/champions/<patch>.json, else GRID characters).
 * GRID data is read in place; nothing is written to the project.
 */
import { compareScenarios } from './fearless/analysis.ts';
import { parseArgs, parseEdit, parsePlan, single, UsageError } from './fearless/args.ts';
import { validateChampionInputs } from './fearless/champions.ts';
import { historyLookup, loadAnalysis } from './fearless/load-analysis.ts';
import { formatCompare, formatInspect } from './fearless/report.ts';
import { replaySeries } from './fearless/rules.ts';

const USAGE = `usage:
  node cli/fearless-cli.ts inspect --series <id> --team <name|id> [--target-game 3] [--blind]
  node cli/fearless-cli.ts compare --series <id> --team <name|id> --edit G<n>:<slot>=<Champion>
       --plan "A;Label;Player/role/Champion,Player/role/Champion" --plan "B;Label;..."
       [--target-game 3] [--reference <csv>] [--blind]
options: --data <dir> (or env STL_DATA_DIR), --session <n> (default 1)
  --blind      stop reading the feed at the verified end of the last game before the target; target-game
               feed events, roster rows and reference rows are never used (target sides from metadata are shown)
  --reference  independent pick/ban CSV for one match: game,slot,side,kind,champion,team[,match]
  --champions  Data Dragon champion.json for the series patch (default local-data/champions/<patch>.json;
               fallback: GRID meta/characters.csv, dataset-observed names only)`;

async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  if (args.command === 'help' || args.switches.has('help')) {
    console.log(USAGE);
    return 0;
  }
  if (args.command !== 'inspect' && args.command !== 'compare') throw new UsageError(`unknown command "${args.command}"`);

  const { series, ctx, planHistories, opponentHistories, targetGame, blind, planTeam, opponent, catalog } = await loadAnalysis(args);

  if (args.command === 'inspect') {
    const earlier = series.games.filter((g) => g.gameNumber < targetGame);
    const replay = earlier.every((g) => g.status !== 'unresolved') ? replaySeries(earlier) : undefined;
    console.log(formatInspect(series, ctx, replay?.legal ? replay.lockouts : undefined, [
      { team: planTeam, players: planHistories },
      { team: opponent, players: opponentHistories },
    ]));
    return 0;
  }

  const rawPlans = (args.flags.get('plan') ?? []).map(parsePlan);
  if (rawPlans.length !== 2) throw new UsageError('compare needs exactly two --plan options');
  const editText = single(args, 'edit');
  const checked = validateChampionInputs(catalog, rawPlans, editText ? parseEdit(editText) : undefined);
  if (checked.errors.length > 0) throw new UsageError(`unknown champion name(s):\n  ${checked.errors.join('\n  ')}`);
  ctx.normalizedChampions = checked.normalized;
  const plans = checked.plans;
  const lookup = historyLookup(planHistories);
  for (const plan of plans) {
    for (const slot of plan.slots) {
      if (!lookup(slot.player)) {
        throw new UsageError(`plan ${plan.id}: player "${slot.player}" is not on ${planTeam.name} in this series (${planHistories.map((p) => p.player).join(', ')})`);
      }
    }
  }
  const result = compareScenarios({
    series,
    planTeamId: planTeam.id,
    targetGame,
    plans,
    edit: checked.edit,
    history: lookup,
    opponentHistories,
    blind,
  });
  console.log(formatCompare(series, result, ctx));
  return result.prerequisiteIssues.length > 0 ? 2 : 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    if (e instanceof UsageError) {
      console.error(`error: ${e.message}\n\n${USAGE}`);
    } else {
      console.error(e instanceof Error ? e.stack ?? e.message : e);
    }
    process.exit(1);
  },
);
