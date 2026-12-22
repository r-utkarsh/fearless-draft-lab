# Building Fearless Draft Lab with JetBrains Air

The earliest design, saved as a Junie plan, compared multiple hackathon concepts against the available feeds. The project selected the hard-Fearless draft workflow and narrowed the first implementation to one coaching decision. If a pick changes in an earlier game, which plans are still available? The original planning record and the current browser workflow show how that decision grew into a ledger. [Junie plan](.junie/plans/c9-hackathon-strategy-fearless-ledger.md)

![Excerpt from the actual Junie planning file describing the coaching workflow](docs/showcase/junie-plan.png)

## Draft reconstruction

An early approach grouped actions using the actor's per-game state. Inspection showed that this was team state and did not identify which game the draft belonged to. The implementation instead buffers actions until a game-start event, checks the referenced game, and undoes reversals by event ID. The 20-action rule checks a reconstructed draft after grouping. Fixture tests cover a short draft, a rollback, and a reversal that refers to a different action. [Parser](cli/fearless/parse.ts) · [Parser tests](cli/fearless/parse.test.ts)

## Keeping Game 4 blind

An early design risk was feeding the target game into a pre-draft result. One test inserts a uniquely named champion into the hidden game. The local stream stops at the verified end of the preceding game and the test checks the visible output. Playwright verifies that the Pages demo fetches the recorded draft only after reveal. Codex extended that check to the scouting layer and to the local and mobile upcoming-series paths. [CLI regression test](cli/fearless/cli.e2e.test.ts) · [Chromium smoke tests](cli/browser-smoke.mjs)

## From a typed draft engine to a coaching workflow

Junie's manual-draft scaffold defined the input shape and draft legality rules. Codex wired these into the browser workflow and reused the same core for draft entry, the ledger, and the comparison. The review cases cover a Game 1 plan, a champion repeat rejected in a later game, and keeping the last applied preparation visible while a coach fixes a draft. A separate holdout compares comfort against league popularity. The resulting gap is reported locally with the run parameters and denominators. [Manual draft tests](cli/fearless/manual-series.test.ts) · [Validation method](METHODOLOGY.md)

The working diff shows how field-level validation became part of the shared picker. An invalid champion now has an accessible error message, and a coach can leave individual entries blank while assembling a partial draft. The mobile smoke test exercises both the picker and the last-valid-preparation behavior. [Chromium smoke tests](cli/browser-smoke.mjs)

![Screenshot of the actual shared-picker diff connecting aria-invalid and its field error](docs/showcase/review-diff.png)

## What validation changed

Reviewing repairs showed that an available champion still needed visible denial evidence. Each suggested repair now carries earlier bans with the game, slot, and acting team, plus opponent familiarity with explicit denominators. A regression test also separates zero observed usage from unavailable history. The timed comparison uses paired fictional cases so the same answer key applies to the browser and spreadsheet workflows. A scripted rehearsal checks both sets of answers. Coach timing requires a participant. [Repair tests](cli/fearless/repair-evidence.test.ts) · [Validation method](METHODOLOGY.md)

The reproducible evidence is the planning artifact, the source changes, and the tests. The images show excerpts from the real plan and working diff. The fictional league is used in the public demo so these examples can be reproduced with the repository alone.
