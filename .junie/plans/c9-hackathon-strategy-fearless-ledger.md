---

sessionId: session-261216-135258-1qwt
---

# Evidence & Rules

### What I checked this session (read-only)
Evidence labels: **Verified** = confirmed against the source or the full dataset. **Sampled (n)** = local check on a sample. **Inferred** = my reasoning. **Unknown** = not checked or not observable.

| Claim | Label | Source |
|---|---|---|
| Deadline is **Jan 12, 2027, 11:00 AM PT** (= Jan 13, 00:30 IST). Today is Dec 16, 2026, so **~27 calendar days** remain. | Verified | [Rules §1](https://cloud9.devpost.com/rules) |
| Stage One is pass/fail on theme fit and use of a JetBrains tool. Stage Two scores **5 equally weighted criteria**, with ties broken in the order Tech → Design → Impact → Idea → Presentation. Evaluation "may utilize… automated AI-driven analysis", but the method is not disclosed. | Verified | Rules §6 |
| The bonus is judged on how clearly and completely the entry shows use of JetBrains IDEs, Junie or Air. A project can win 1 category prize plus 1 bonus. | Verified | Rules §6, §8 |
| Required: working link (website) or a judge-accessible build, a public repo with an OSS license at root, a public YouTube video under 3 min, a methodology write-up, and a tooling explanation. Committing `.idea`, `.junie` and `.air` is **encouraged**. | Verified | [Overview](https://cloud9.devpost.com/), [Submission specifics](https://cloud9.devpost.com/details/submission-specifics) |
| 392 registered participants. There is **no category-level split**, so any crowding estimate is a hypothesis. | Verified (total only) | Overview |
| **GRID license**: the Data, or "any part or derivative", may not be made available to third parties (§3a). Outputs may be shown **to judges and organizers and in Hackathon demos** (§4b). Only small excerpts may go in the submission. Projects should load the Data from the starter repo rather than bundle it. AI tools are allowed if training and retention are opted out (§4c). Unclear terms require a **written clarification request** (Rules §11.6). | Verified | `$STL_DATA_DIR/LICENSE.md` |
| Forum "rulings" (hosted demos, AI-built entries, "Think Like a Coach") could not be opened, so they are **not** treated as rulings. | Verified | `cloud9_rulings_and_2025.md` §Submission guidance |
| Workspace is Vite 8.4 + React 19.3 + TS 6.0 (`package.json`). Tailwind is **not installed**. | Verified | `package.json` |
| `.gitignore` blocks `*.zst`, `*.jsonl`, `val/`, `lol/`, `meta/`, `.env*` and the 4 notes files. **Gap:** `!.idea/**` re-includes `workspace.xml` (local paths, personal settings). `.air/**` must be reviewed before any public push. | Verified | `.gitignore` L26–45 |

### Local data checks
The detailed source audit is stored with the ignored validation records. The relevant implementation findings were to use game-boundary events, handle reversals, and verify side labels against game metadata.

# Categories & Nine Concepts

### Phase 1 — Category comparison (provisional, then revised)
| | Cat 1 VALORANT/GC | Cat 2 LoL | Cat 3 Mini Game |
|---|---|---|---|
| Strongest unmet need | Turning hours of VOD scrubbing into "what is their default setup and how often" | Game 3–5 Fearless prep: what is **left** in the opponent's pool after G1–G2 | Fast booth fun that also tests a real gamer skill |
| First-place bar | Spatial insight with counts ("14/22 rounds") and anti-strat, more polished than Spector's heatmaps and replay | Answers the judges' literal question ("How does draft shift in G3/4/5?") better than Draft Assistant's ML recommender | Complete loop, <3 min, offline, clean reset, Junie's Arcade-level polish or better |
| Stack fit | High (TS canvas, Python clustering) | **Very high** (tabular data, React, algorithms) | High (React/canvas) |
| Hardest solo constraint | Coordinate-to-map calibration plus map art that is not Riot assets. Cast position ≠ landing location. | Thin samples per opponent | Game feel and playtesting need humans. A demo can't show the impact. |
| Demo ceiling | Highest (visual maps) | High (series-state animation) | Medium |
| Density evidence | Hypothesis: likely the most crowded, since two blueprints are offered and 2025 analytics winners were VALORANT-heavy (StratOS, Spector) | Hypothesis: moderate. Fearless is new and an organizer focus. | Hypothesis: moderate. Low entry bar, many aim trainers. |
| Provisional rank | 1 (ceiling) | 2 | 3 |
| **Revised rank** (after red-team) | **2** | **1** (expected outcome) | 3 |

### Phase 2 — Nine candidates
**A1. Setup Fingerprint** (Cat 1)
- **Hook:** pick an opponent and a map, and within 15 s the map shows their top 3 recurring Sentinel setups as clusters labelled "Setup A: 14/22 defense rounds".
- **Decision improved:** where to send the first utility or entry on attack. Baseline: manual VOD tagging.
- **Signature interaction:** groups co-occurring placeable casts in a round into a *setup*, beyond per-ability heat.
  - Every cluster links to its rounds.
  - Each setup carries an anti-strat card ("first contact dies within 6 m of trip B in 9/14 rounds").
- **Technical core:**
  - `val-ability-supplements/*` fields: cast position, aim, velocity, `quality`, `slot`, `ability`, `grid_event_id`.
  - Joined to `val/*` `player-used-ability` events.
  - Positions from kill events (`actor/target.state.game.position`) to derive map bounds.
  - Round boundaries come from round events, which still need checking.
- **Smallest complete version:** 3 maps, Sentinel placeables, defense side.
- **Effort:** 120–150 h.
- **Biggest uncertainty:** map calibration and round-phase detection.

**A2. Operator Clock** (Cat 1)
- **Hook:** a timeline scrubber plus map shows where an opponent's AWPer-equivalent holds in seconds 0–20 vs 20–40.
- **Decision improved:** entry timing.
- **Technical core:** kill and damage events with weapon field and position.
- **Biggest uncertainty:** possession is only seen when the player gets kills or damage, so it is biased.
- **Effort:** 110–140 h.
- **Note:** close copy of the featured blueprint.

**A3. Readability Mirror** (Cat 1, self-scout)
- **Hook:** Cloud9's own defense defaults scored by predictability, with "an opponent watching 5 VODs would learn X".
- **Technical core:** same pipeline as A1 plus a measure of how varied or repetitive the setups are (entropy).
- **Biggest uncertainty:** Cloud9 VALORANT coverage (Unknown) and small n.
- **Effort:** 130–160 h.

**B1. Fearless Ledger** (Cat 2)
- **Hook:** pick an opponent, then play out "G1: they used X, Y, Z…", and the remaining comfort pool per role visibly shrinks. A G3 ban panel shows how much remaining comfort each ban removes, with n.
- **Decision improved:** Game 3–5 bans and picks under Fearless. Baseline: spreadsheet of opponent champion pools.
- **Signature interaction:** series-state simulation of pool depletion. Draft Assistant (2025) recommended per-draft picks and ignored series state. Spector listed pick/ban habits.
- **Technical core:**
  - `lol/*` events `team-picked-character` / `team-banned-character`: `actor.id`, `actor.state.side`, `target.state.name`, and `…!` reversals.
  - `meta/games.csv`: `finished`, `session_valid`, `game_number`, `team1_side`, winner.
  - `lol/series.csv`: event, file.
- **Smallest complete version:** one opponent view, a simulated G1–G2 series, the G3 ban panel and an evidence drawer.
- **Effort:** 100–130 h.
- **Biggest uncertainty:** sample depth per opponent.

**B2. Draft Branch Board** (Cat 2)
- **Hook:** the coach drags out a prep tree ("if they first-pick X → we answer Y"), and each branch is annotated with how often the opponent did it in that slot.
- **Technical core:** the reconstructed 20-slot order.
- **Biggest uncertainty:** this is mostly an organizer, so the impact depends on UX.
- **Effort:** 100–130 h.

**B3. Live Win% Draft Predictor** (Cat 2)
- **Hook:** a win-percentage bar updates per pick.
- **Technical core:** model on the available games.
- **Biggest uncertainty:** the predictions would rest on correlation in a small sample (overfitting), and it duplicates the 2025 winner.

**C1. Flick Ladder** (Cat 3)
- **Hook:** targets shrink as the player climbs, and the result card plots their speed-vs-accuracy curve.
- **Loop:** 90 s, mouse only, score = hits × precision, plus an offline local leaderboard.
- **Effort:** 70–100 h.
- **Biggest uncertainty:** novelty (Junie's Arcade had Reflex Arena).

**C2. Rotate!** (Cat 3)
- **Hook:** a stylized original minimap pings sounds and kills, and the player has 2 s to click where to rotate.
- **Teaches:** game sense.
- **Loop:** 12 rounds in about 2 min, mouse only, score = correct calls × speed.
- **Effort:** 80–110 h.
- **Biggest uncertainty:** whether strangers get it with no tutorial.

**C3. Fearless Duel** (Cat 3)
- **Hook:** two fans draft from an original hero pool that shrinks each round.
- **Biggest uncertainty:** game balance, length over 3 min, and IP drift toward Riot content.

# Red Team & Scores

### Red-team (strongest objection per concept)
- **A1 Setup Fingerprint:**
  - *Coach:* cast position isn't where the trip sits. Off-wall trips can be meters off.
  - *Data scientist:* setups cluster by patch, comp and score state, so mixing them misleads.
  - *Engineer:* the map transform and map art are needed for every map. Spector reported calibration pain.
  - *Mitigations:* draw original outlines derived from position density, add an uncertainty ring, and filter by patch.
- **A2 Operator Clock:** possession is inferred only from kills and damage, which undercounts passive holds. It closely copies the featured blueprint. **Eliminated:** low novelty, evidence Unknown.
- **A3 Readability Mirror:** Cloud9 VALORANT coverage is Unknown, and small n makes an "entropy" number look precise when it isn't. **Eliminated:** data can't be confirmed cheaply. It survives as a stretch feature of A1.
- **B1 Fearless Ledger:**
  - *Coach:* "Thin samples make for weak scouting evidence."
  - *Data scientist:* "remaining comfort" isn't a prediction, and must not be presented as a win-rate effect.
  - *Engineer:* side disagreements and reversal events cause silent errors if they aren't validated.
  - *Mitigations:* show n in every cell, add a league baseline, include role and patch filters, and use the wording "tendency, not cause".
- **B2 Draft Branch Board:** the judge may see a nice organizer with little insight, and building the tree UI eats hours. It is kept as a sub-feature of B1, the ban panel.
- **B3 Win% Predictor:** **eliminated.** Causal claims from correlation, small n, and the 2025 winner already did ML drafting.
- **C1 Flick Ladder:** **eliminated.** It is the most common idea and the Idea score is capped.
- **C2 Rotate!:** strongest of Category 3, but Impact is hard to show credibly, and without real playtests the "learn in 10 s" claim is unverified.
- **C3 Fearless Duel:** **eliminated.** Balance risk, rounds over 3 min, and IP drift.

### Scores (my assessments, 1–10, assuming each ships at the stated scope)
| Concept | Tech | Design | Impact | Idea | Pres | **Total** | Solo feasibility | Bonus | Evidence confidence |
|---|---|---|---|---|---|---|---|---|---|
| **A1 Setup Fingerprint** | 9 | 9 | 8 | 6 | 8 | **40** | 5 | 8 | Med-High — Sampled supplement join |
| **B1 Fearless Ledger** | 8 | 8 | 8 | 8 | 8 | **40** | 8 | 8 | High for structure — Verified meta, Sampled 70 games |
| B2 Draft Branch Board | 7 | 8 | 7 | 7 | 7 | 36 | 8 | 7 | Same as B1 |
| A3 Readability Mirror | 7 | 7 | 8 | 7 | 6 | 35 | 5 | 6 | Unknown (Cloud9 VALORANT coverage) |
| C2 Rotate! | 6 | 8 | 6 | 8 | 7 | 35 | 8 | 6 | Needs playtests |
| A2 Operator Clock | 7 | 7 | 7 | 5 | 7 | 33 | 6 | 6 | Unknown (possession) |
| C3 Fearless Duel | 6 | 7 | 5 | 7 | 6 | 31 | 5 | 6 | n/a |
| C1 Flick Ladder | 6 | 7 | 6 | 4 | 7 | 30 | 9 | 5 | n/a |
| B3 Win% Predictor | 7 | 6 | 5 | 4 | 6 | 28 | 7 | 6 | Low |

The A1–B1 tie on ceiling breaks to **A1** on Tech. So on ceiling A1 edges ahead, while on expected outcome (feasibility 8 vs 5, verified structure, likely less crowded field, Idea 8 vs 6) **B1 leads**. Score differences in brief:
- A1's Tech and Design come from spatial work.
- B1's Idea comes from series state, which no 2025 winner shipped.

### Finalists
**B1 Fearless Ledger (recommended)**
- **Workflow to prove:** choose opponent → enter or simulate G1–G2 picks → see the remaining pool per role, with n → pick G3 bans → export a one-page prep sheet. *Baseline:* the same opponent's raw pick/ban list, as in Spector or a spreadsheet. The demo times both.
- **Acceptance tests:**
  - Draft reconstruction matches **30 hand-checked games 30/30** for slot, side and champion.
  - Out-of-sample check, train on earlier series and test on the latest 20% of G3+ games: share of the opponent's actual G3+ picks that appear in their top-10 "remaining comfort" list (recall@10) ≥ the league pick-rate baseline + 10 points. It is reported as a sanity check, not a promise of predictions.
- **Riskiest assumption:** enough clean, correctly-sided G3+ drafts exist for relevant opponents.
  - **Day 1 test (≤4 h):** run the full ingest.
  - **Pass:** ≥95% of clean G3+ games yield 20 valid slots after reversal and side reconciliation, **and** ≥6 LTA North/LCS-relevant teams have ≥8 G3+ series.
  - **Fallback:** pool at league level, with Cloud9 opponents highlighted.
  - **Switch to A1** if under 85% of games are usable or under 4 relevant teams have ≥8 series.
- **Would reverse ranking:** organizers confirm Category 2 is crowded with Fearless tools, or A1's Day 1 calibration passes in under 2 h.

**A1 Setup Fingerprint (runner-up)**
- **Workflow to prove:** opponent + map → setup clusters with "x/y rounds" → drill down to rounds → anti-strat card. *Baseline:* a per-ability heatmap (blueprint style).
- **Acceptance test:** for 40 manually checked rounds, setup assignment agrees ≥85% and round-phase assignment ≥95%. Cluster stability is checked with a held-out match.
- **Day 1 test (≤4 h):**
  - On 3 maps, derive map bounds from kill positions.
  - Confirm ≥80% of Sentinel placeable casts are `quality: ok` and fall inside the bounds during buy or early round.
  - Fallback: observed cast-position heatmap with uncertainty rings and no landing estimate.
- **Would raise it to #1:** calibration is trivial, and the B1 Day 1 test fails.

# Blueprint: Fearless Ledger

### 1. Defining workflow
The coach selects an opponent (e.g., an LTA North rival) and a series format (Bo5), then works through it as follows:
1. **Pool view:** per-role champion pools from recent games, with n and the last-played patch.
2. **Series simulator:** G1 and G2 picks are entered or replayed from history. Used champions grey out for *both* teams (Fearless).
3. **G3+ shift panel:** opponent picks in G3+ vs G1–2, split into "comfort reused" vs "new" and "blind/early vs late slot", each with n and a league baseline.
4. **Ban impact:** for each candidate ban, the share of the opponent's *remaining* observed comfort it removes. This is not a win-rate effect.
5. **Prep sheet** export (print/PDF).

| Feature | Input | Method | Visible evidence | Failure state |
|---|---|---|---|---|
| Pool view | draft events + meta | count by team/role/patch | "7 games, last patch 15.x" | n<3 → greyed "insufficient" |
| Simulator | user input | set subtraction | strike-through chips | unknown champion → free-text warn |
| G3+ shift | slot order + `game_number` | conditional frequencies | n per cell + league baseline | n<5 → baseline only |
| Ban impact | remaining pool | share of observed picks removed | "removes 4/11 remaining picks" | ties shown, no ranking claim |
| Evidence drawer | game list | link to series id/date | each counted game | excluded games listed with reason |

**Scope tiers:**
- **Minimum:** pool view, simulator, evidence drawer.
- **Signature:** G3+ shift and ban impact.
- **Optional:** prep-sheet PDF, B2-style branch notes, macro context (first-objective timing).

**How each criterion earns points:**
- Tech: validated ingest plus series-state engine.
- Design: one coherent screen flow.
- Impact: answers the judges' literal Fearless question.
- Idea: series-state framing.
- Presentation: before/after timing demo.

### 2. Data and implementation
- **Offline ingest** in Node 24 (`zlib.createZstdDecompress`, already proven locally) reads `$STL_DATA_DIR` and never copies raw files.
  - Keep only games where `finished && session_valid`, grouped by `series_id + session`.
  - Undo `…!` reversals with a stack pop.
  - Split the stream into 20-event drafts and validate the slot pattern.
  - Reconcile side against `team1_side`, mirroring the labels when the pattern is inverted.
  - Key teams by `actor.id` and keep names as aliases.
  - Treat champion names as open strings.
- **Output:** compact `drafts.json` (game, series, date, patch if available, team ids, 20 slots, winner) in a **git-ignored** `local-data/`.
- **Validation report:** counts excluded, mirrored and reversed. It is shown in the app footer.
- **Stack:** existing Vite + React + TS, plus Tailwind. No backend is needed because the data is static JSON. A Python notebook is optional, for validation only.

### 3. Public demo and judge access
- License §3a forbids making derivatives available to third parties. §4b covers judges, organizers and Hackathon demos. A public site and a public YouTube video count as **Unknown** until clarified.
- **Day 1:** file a written clarification with the organizers (Discord or email) about publishing aggregate outputs on a public URL and in the video.
- **Default plan:**
  - The public Vercel site runs on a clearly labelled **synthetic fixture league** produced by a seeded generator. No GRID-derived numbers ship.
  - **Local mode:** judges run `npm run ingest -- --data $STL_DATA_DIR` with their own authorized copy.
- **Release gate:**
  - A script scans `dist/`, the repo tree and the git history for real team names, series ids and `local-data` paths.
  - Check bundle size and inspect network responses.
  - Review screenshots and video frames manually.
- **Repo hygiene:**
  - Add `.idea/workspace.xml` and `.idea/shelf/` to `.gitignore`.
  - Commit only reviewed `.air` and `.idea` config.
  - Add an MIT `LICENSE`.

### 4. 160-hour plan (Dec 16 → Jan 12)
| Window | Hours | Workstreams | Exit criterion |
|---|---|---|---|
| Wk 1 Dec 16–22 | 40 | Day 1 gate (4), ingest + validation (14), data model + tendency engine (12), thin UI path (8), showcase log (2) | Gate passed. Opponent → pool view works on real data. |
| Wk 2 Dec 23–29 (holidays) | 38 | simulator (10), G3+ shift (10), ban impact (8), evidence drawer (6), acceptance tests (4) | Complete core workflow |
| Wk 3 Dec 30–Jan 7 | 46 | design polish (16), synthetic generator (8), Vercel deploy + release gate (8), held-out validation (6), fresh-clone test (4), prep sheet (4) | Public demo live, tests green |
| Buffer Jan 8–12 | 36 | video (12), write-ups (8), AI_SHOWCASE (6), final audit + fresh-env rerun (6), submit by Jan 11 IST evening (4) | Submitted ≥24 h early |

**Scope-cut trigger:** if the simulator isn't working by **Dec 29**:
- Drop ban impact, the prep sheet and macro context.
- The minimum demo is pool view, simulator and G3+ shift with evidence.

### 5. Submission and bonus
**Video (<3:00):**
- 0:00–0:15 hook: "Game 4. 8 champions gone. What's left for them?"
- 0:15–1:50 the workflow, timed against the spreadsheet baseline.
- 1:50–2:20 evidence and validation numbers.
- 2:20–2:45 JetBrains proof: Air plan → diff review in IntelliJ → test run.
- Close.

**Bonus `AI_SHOWCASE.md` decisions (log from Day 1):**
1. *Draft reconstruction:* Air/Claude's first proposal grouped events by `actor.state.game.id`, which is actually per-team state. I hit exactly this today. Record:
   - the proposal
   - the IntelliJ debugger and JSON inspection that exposed it
   - the fix (20-slot chunks, reversal stack, side reconciliation)
   - the 30/30 hand-check test
2. *Public-data boundary:* the synthetic-fixture design plus the release-gate script, with its scan output as the measurement.

**Capture as you go:** screenshots of Air proposals and diffs, what you accepted or changed, test output, and timings. Use a short daily log entry. Write-ups to produce: README run steps, Methodology (data filters, n thresholds, "tendency not cause"), and Tooling Explanation.

# Backup & Decision

### Backup: A1 Setup Fingerprint (if B1 Day 1 test fails)
- **Pipeline:**
  - Ingest `val/` round events plus `player-used-ability`.
  - Join supplements on `grid_event_id`, keeping `quality == ok`.
  - Derive per-map bounds from kill positions and draw original outlines from the position density, so no Riot map art is needed.
- **Clustering:** cluster placeable casts per round into setups (DBSCAN on cast positions, then grouping by co-occurrence). An uncertainty ring marks that cast position ≠ landing location.
- **Effort:** 120–150 h, which is tight. Cut to 3 maps and defense only.
- Same publishing, release-gate and bonus plan.

### Decision table
| | **B1 Fearless Ledger** | A1 Setup Fingerprint |
|---|---|---|
| Decisive advantage | Directly answers the judges' Fearless question. No calibration risk. Verified structure. | Highest visual ceiling, wins the tie-break on Tech |
| Biggest unresolved risk | Thin samples per opponent | Map calibration and round phase; likely crowded category |
| Day 1 result that triggers a switch | <85% usable G3+ drafts **or** <4 relevant teams with ≥8 series | Calibration fails on 2 of 3 maps → stay on B1 |
| Effort | 100–130 h | 120–150 h |

**Recommendation:** lock **B1 Fearless Ledger**. My confidence is moderate, mainly because category crowding is a hypothesis, not data. **Which one should I lock?** I won't start implementation until you choose.

**Locked by user:** Category 2 (B1). Validated by the four-hour Fearless test below.

# Fearless Plan-Survival Validation

The original local case checked that one valid earlier pick swap could change a plan’s availability. It also showed why a pre-draft result needs to stay separate from the recorded game and why bans, opponent familiarity, and player assignment all need explicit evidence. The original case records are stored with the ignored validation files. The fictional Game 4 example now demonstrates the workflow publicly.

# Delivery Steps

### * Step 1: Day 1 viability gate and validated LoL draft ingest
Running the full ingest proves or disproves the sample-depth assumption, and it outputs a validated local draft model.
- Node 24 ingest script reads `$STL_DATA_DIR` (`meta/games.csv`, `lol/series.csv`, `lol/*.jsonl.zst`) and copies nothing into the repo
- Filter `finished && session_valid`; group by series+session; undo `…!` reversals; delimit drafts by `series-started-game`/`series-ended-game` boundaries (validate 20 actions each); reconcile mirrored sides with `team1_side`
- Golden test: compare archived drafts with independent reference rows
- Write `local-data/drafts.json` (git-ignored) plus a validation report (usable, excluded and mirrored counts)
- Hand-check 30 games; apply the pass/switch thresholds
- Fix `.gitignore` (`.idea/workspace.xml`, `.idea/shelf/`, `local-data/`); file the written license clarification; start the `AI_SHOWCASE.md` log
- Milestone (Dec 16, per user): per-series TypeScript CLI prototype (parser, Fearless rules, plan-survival comparator, synthetic tests) plus a pre-registered second-series validation; full dataset ingest deferred

###   Step 2: Tendency engine and Fearless series-state logic
Pure TS modules compute pools, G3+ shifts and ban impact with n on every number.
- Per-team/role/patch pool counts with an `n` threshold
- Fearless series simulator (picks lock for both teams; bans do not), with single-action edits and legality replay
- Plan-survival comparator: 2–3 coach-defined plans (champion+role), status per scenario, prior-history counts and denial-risk flags
- G3+ vs G1–2 conditional frequencies with a league baseline
- Ban impact computed as the share of remaining observed comfort, not win rate
- Unit tests plus the out-of-sample recall@10 check against the league baseline

###   Step 3: Coach workflow UI
One coherent screen runs opponent → pool → simulate G1–G2 → G3+ panel → bans → evidence.
- Add Tailwind to the existing Vite + React + TS app
- Pool view, simulator chips, G3+ shift panel, ban-impact list, evidence drawer with excluded-game reasons
- Insufficient-data and validation-footer states
- Optional prep-sheet export if the scope-cut trigger has not fired by Dec 29

###   Step 4: Public synthetic demo and release gate
Hosted Vercel demo on a labelled synthetic fixture league plus a documented local GRID mode.
- Seeded synthetic draft generator matching the `drafts.json` schema
- `npm run ingest -- --data <path>` local-mode instructions
- Release-gate script scans `dist/`, the repo and git history for GRID-derived identifiers; manual review of screenshots
- Fresh-clone build and run test

###   Step 5: Submission package and AI showcase
All Devpost artifacts submitted at least 24 h before Jan 12, 11:00 AM PT.
- YouTube video under 3 minutes (hook, timed workflow vs baseline, evidence, JetBrains proof)
- README, MIT LICENSE, Methodology write-up, Tooling Explanation
- `AI_SHOWCASE.md` with the two documented decisions (draft reconstruction, public-data boundary) and their tests
- Commit reviewed `.air` / `.idea` config only