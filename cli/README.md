# Fearless plan-survival CLI (Category 2 prototype)

Answers one coaching question for a single series: **if one pick in Game 1 or Game 2 changes, which Game 3 plans
still work, what breaks them, and what could be rehearsed instead?**

No dependencies beyond the repo's existing dev tooling: Node 24 runs the TypeScript files directly, and tests use `node:test`.

## Data

Set `STL_DATA_DIR` or pass `--data <dir>` to read the starter data in place. The derived archive, independent pick/ban
references, and validation reports live in git-ignored `local-data/`. Automated tests use generated fixtures.

```powershell
$env:STL_DATA_DIR = 'C:\path\to\stl-hackathon-2026-grid-starter'
npm.cmd run ingest
npm.cmd run validate:recall
npm.cmd run validate:references
```

## Commands

Champion lists (Riot Data Dragon, public static data, saved to `local-data/champions/<patch>.json`):

```powershell
node cli/ddragon-champions.ts --patch 15.11
node cli/ddragon-champions.ts --patch 15.16
```

Run the fictional Game 4 example from the CLI:

```powershell
node --input-type=module -e "import { writeDemoLeague } from './cli/fearless/demo-league.ts'; writeDemoLeague('local-data/fictional-cli')"
npm.cmd run fearless -- compare --data local-data/fictional-cli --series DEMO-FINAL --team "Harbor Owls" `
  --target-game 4 --edit "G1:7=Fiora" `
  --plan "A;Side-lane pressure;Tidewall/top/Fiora,Gullwing/jungle/Vi" `
  --plan "B;Front-to-back engage;Tidewall/top/K'Sante,Halyard/support/Rakan" --blind
```

Use `--reference` with an independently checked CSV named after the local series ID. The reference audit discovers these files in `local-data/`. Start with `--blind` when testing a plan before seeing the target game.

To run the random-edit comparison, pass a local JSON array to `npm.cmd run validate:random-edits -- <cases.json>`. Each case has `seriesId`, `planningTeam`, and two frozen `plans` using the browser plan shape. Use `targetedEdit` with `gameNumber`, `slot`, and `champion` to include a case in the matched comparison. The command uses the local archive and writes its report under `local-data/validation/`.

Checks:

```powershell
npm run test:cli        # synthetic node:test suites
npm run typecheck:cli   # tsc -p tsconfig.cli.json (also part of tsc -b)
```

`npm run fearless -- help` prints usage. `--edit G<n>:<slot>=<Champion>` replaces the pick at draft slot `<slot>` (1-20 in
recorded order). `--plan "ID;Label;Player/role/Champion,..."` takes two or three assignments. `--target-game` defaults to 3.

`leaguepedia-reference.ts` groups games by Leaguepedia `MatchId`. If the date and team return more than one match, it lists
the matches (ids, teams, game numbers; no champions) and exits until `--match <MatchId>` picks one. The CSV carries a `match`
column, and `--reference` rejects files that mix matches or repeat a game/slot row. The `side` column is each acting team's
map side from `ScoreboardGames`; `PicksAndBansS7` lists teams in draft order, which differs from map side under First Selection.

### Champion names

`--plan` and `--edit` champions must be in a trusted list; case, punctuation and common variants are accepted (`kaisa`,
`MonkeyKing` -> Wukong, `Nunu` -> Nunu & Willump) and printed in canonical spelling. Source, in order:

1. `--champions <file>` or `local-data/champions/<series patch>.json` (Data Dragon). Verifies that the champion existed in the
   client on that patch, even if nobody in the series or the GRID sample played it. It does **not** verify tournament
   availability (e.g. a new champion held out of pro play, or an emergency disable).
2. Fallback: GRID `meta/characters.csv`. Official names, but only champions that appear somewhere in the dataset and not
   patch-specific, so a real but never-played champion is rejected. The report says which source was used.

### What `--blind` guarantees

The feed is read only up to the `series-ended-game` of Game N-1, located by the game id in `meta/games.csv`; the target
draft (which arrives before its `series-started-game`) and everything after it are never decoded. If that boundary is not in
the feed, the CLI stops with an error. Metadata and roster rows for Game N+ are dropped before parsing, evaluation and
reporting. Reference rows whose `game` is an integer >= N are dropped inside the reference parser before any row check, so a
duplicate or malformed hidden row cannot fail the run, appear in a message or reach the comparison. Visible rows get the full
checks (side, kind, slot, champion, one match id, no duplicate game/slot). A row whose `game` value is not a positive integer
is still rejected, since it cannot be shown to be hidden; the message repeats only that value. Without `--blind` the whole
file is validated. Intentionally shown: the target game's sides from metadata (known before a draft), labelled
`metadata only; target feed not read`. These are map sides. Draft order is not inferred from them, because under First
Selection (2026) the blue-side team can pick second. Player histories use only games that started before the series.

## What it does

- **Parse** (`fearless/parse.ts`): drafts are buffered until the next `series-started-game` and must carry that game's id in
  `seriesStateDelta`. Reversals are undone only through `revertedEventId`. A finished draft with all ten picks verified against
  the roster can recover omitted bans from a matching GRID game-start snapshot, or retain gaps if the remaining actions have a
  unique slot order. An independent local reference can fill or confirm an empty ban slot when the records agree. Use `None`
  as the champion for a confirmed empty slot in the reference CSV. Unknown bans can limit earlier pick edits and recorded
  outcomes. An unresolved earlier game blocks preparation. Feed sides and metadata sides are kept separately and mismatches
  are flagged. Games 1..N-1 must be valid and in the same session.
  When feed and metadata sides disagree in a game, side-dependent conclusions are withheld: drafts show `side?`, the
  reference comparison scores only kind and champion for that game (and reports which source its sides agree with), and the
  target-side note is INCONCLUSIVE. Lockouts and who banned or picked what are keyed by team id and still apply. In such a
  game every draft row shows `side?` and the validation line names no blue/red team. Without `--blind`, `inspect` and
  `compare` use the same target-side check: `Game N sides: INCONCLUSIVE` on a conflict (no assignment printed),
  `metadata and feed agree` when both sources match, and `metadata only; not checked against the feed` otherwise.
- **Rules** (`fearless/rules.ts`): hard Fearless. Picks in completed games lock the champion for both teams, and ordinary bans
  apply to their own game. A champion cannot be picked or banned twice in a game, and a ban of an already locked champion is
  treated as illegal (an assumption that no replayed real draft contradicted). An edit replaces exactly one pick and stops at
  the first conflicting slot.
- **Plans** (`fearless/plans.ts`): the plans get two separate evaluations. (1) Availability after the Game 1-2 lockouts,
  naming the locking pick. (2) Replay against the recorded Game 3 draft, crediting each ban or pick to the team that made it.
  After the first conflict under edited lockouts, later actions are reference evidence only. Earlier bans and prior opponent
  usage are reported separately as possible-denial evidence. Repairs are the same player's prior champions, including any
  champion the edit freed. Player assignment is a separate result: a plan champion picked by the plan team but played by
  another teammate (per rosters) is `NOT AS PLANNED`/MISMATCH, never "not denied"; if rosters do not name the player the
  assignment is UNKNOWN while team-level availability is still reported.
- **Repair warnings**: repair order stays the player's prior count (freed champions appended) and is not changed by
  warnings. Each repair shows warnings for its replacement champion: earlier bans in Games 1..N-1 (game, slot, team, marked
  own team or opponent) and the opponent players' prior games with denominators, listing `0 observed` (has history, no games
  on it) apart from `no prior history (unknown)`. An earlier ban does not lock a champion, and usage is familiarity, not pick
  likelihood. Confirmed denials appear only under "against stated response". In `--blind` the warnings use only earlier
  games and pre-series history.
- Player-champion counts come from `meta/rosters.csv` (finished, valid games before the series). Rows marked `inactive`
  (substitutes who did not play) are ignored, and a row without a champion name does not count as a game. Roles are coach-stated,
  because rosters carry no role column, so role fit is reported as unknown. Nothing is a win prediction.
