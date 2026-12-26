# Fearless Draft Lab

A local browser workspace for League of Legends hard Fearless draft planning. Pick a series, change one earlier pick, and compare your plans for a later game.

## Try the fictional sample

[Open the hosted fictional demo](https://utkarshrast0gi.me/fearless-draft-lab/). It uses the same analysis in the browser and loads the recorded draft when you reveal it. The published build uses generated fictional records.

Use Node.js 24. The sample generates a temporary fictional league with a five-game final and uses the same browser workspace and analysis as the GRID workflow.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run demo
```

Open http://127.0.0.1:4174/ and choose **Load Game 4 example**. Filter the remaining pools by role or history patch. Open **Ban pressure** to shortlist a ban and see which comfort options it removes from both teams. Select **Compare plans** to apply the pick swap, then switch between **Original draft** and **After edit** to check shortlist conflicts. **Reveal recorded draft** loads the fictional Game 4 replay.

## Run the workspace

Use Node.js 24 and the local GRID starter dataset.

```powershell
npm.cmd install
$env:STL_DATA_DIR = 'C:\path\to\stl-hackathon-2026-grid-starter'
npm.cmd run dev
```

Open the localhost URL Vite prints. Set the dataset path to your own copy. The environment variable is optional if the dataset lives beside the repository as `stl-hackathon-2026-grid-starter`.

1. Search by team, event, date, or series ID. Choose a series, planning team, and target game.
2. Enter two to six plans with two or three distinct player, role, and champion assignments each. Optionally select an earlier pick and enter its replacement to try an alternative scenario.
3. Select **Compare plans**. The blind result shows original and edited availability, lockout sources, and repair evidence from earlier games and pre-series player history. An illegal edit identifies the first conflict.
4. Select **Reveal recorded draft** when you want to see the historical picks and bans replayed under the edited lockouts. If the replay hits a conflict, later slots are reference only.

For a local preset, provide an example in `local-data/example.json` with a `label`, `selection`, `edit`, and `plans`. The local example and GRID files stay outside the fictional Pages build.

The workspace reuses the CLI analysis. Player roles are coach-stated, and prior usage counts describe familiarity. When GRID omits bans from an otherwise verified draft, the ledger can still show the pick lockouts. Add a verified CSV in `local-data/references/` to resolve missing bans where the records agree. Unverified bans can limit pick edits and recorded outcomes. The app serves results locally from your dataset and keeps the source files outside the built frontend. [Reference CSV instructions](cli/README.md)

Run `npm.cmd run ingest` once with the local dataset configured to enable **Game 3+ shift** and historical **Evidence**. The importer writes the ignored `local-data/drafts.json`. Run `npm.cmd run validate:recall` for the held-out comparison and `npm.cmd run validate:references` when local reference CSVs are available. The fictional Pages demo includes its own generated league history.

## Plan an upcoming series

Choose **Plan upcoming series**, then select the planning team, opponent, and series format. A history cutoff uses games before midnight UTC on the selected date. The hosted demo supplies fictional regular-season history. The local app reads team history from your configured dataset.

Check plans for Game 1 immediately or add an earlier draft with both teams’ picks and bans. For each earlier game, choose the team that picked first; under First Selection that can be the red-side team. **Update preparation** validates the entries and recalculates the next game. You can compare plans against the entered draft or try an earlier pick swap. Drafts and plans stay in the open tab.

Role choices are saved in the browser for each team and player. They carry over between recorded and upcoming series. Changes in upcoming series are saved when you select **Update preparation**.

In the ledger, **Earlier drafts** shows the source slots and phase of earlier bans. **Pick cost and denial** shows how much historical champion use a pick would remove from each team in later games. **Print prep sheet** includes the selected ledger scenario, history patch, target-game ban shortlist, and any draft response note. Shortlists and notes stay in the open series. [Product brief](docs/PRODUCT.md)

## Check the project

```powershell
npm.cmd run test:cli
npm.cmd run lint
npm.cmd run build
npm.cmd run build:pages
npx.cmd playwright install chromium
npm.cmd run test:browser
```

The browser checks use fictional data and exercise both the local server and the built Pages demo. The GitHub Actions workflow runs checks on pull requests and pushes to `master`. It also supports publishing the fictional artifact and checking the live site after deployment. See [release setup](TOOLING.md#github-pages).

See [methodology](METHODOLOGY.md) for the analysis rules, [tooling](TOOLING.md) for the build and release workflow, and [CLI usage](cli/README.md) for command-line examples.

## License

Project code is available under the [MIT License](LICENSE). Supply your own GRID dataset for the local workspace.
