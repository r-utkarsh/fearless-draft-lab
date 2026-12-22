# Methodology

## Draft reconstruction

The local app reconstructs drafts from game boundaries and event order. Reversals remove the action they reference. Team IDs determine who picked or banned a champion and which completed-game picks lock it for both teams. Feed and metadata side labels are checked independently. A mismatch limits side-dependent conclusions, and an unresolved earlier draft blocks preparation for later games.

Map side and draft order are kept separate. Under First Selection, used in pro play from 2026, the team with priority chooses either a map side or the first pick, so the blue-side team can draft second. Slot order comes from the recorded actions. Before a draft, the app shows the target game's map side from match metadata and does not infer who picks first. In upcoming-series mode, the coach chooses which team picks first in each game.

In blind mode, the local loader stops at the verified end of the game before the target. The fictional Pages build loads a separate pre-draft file and fetches the recorded draft on reveal. Upcoming-series mode validates coach-entered actions in standard draft order. Partial drafts produce lockouts only for the entered picks.

## How the ledger scores options

- Player pools count distinct finished, session-valid games before the cutoff. The default comfort threshold is two prior games on a champion. A recorded-series cutoff is the start of the series. For an upcoming series, the chosen date starts at midnight UTC. The history patch filter recalculates usage counts and denominators from that patch. The role filter narrows the pool display. Lockouts use the earlier drafts for the current scenario.
- Ban pressure counts earlier games where the opponent banned each champion. Slots 1–6 are first phase, including when a coach enters only some of the earlier bans. Candidate bans rank open comfort options by the share of prior usage they remove. The shortlist counts affected player–champion options against each team's open total. A champion locked by an earlier pick contributes zero to shortlist impact.
- Pick cost and denial value add each team's individual player shares for the champion. A share of 8/40 for one player and 2/20 for another contributes 30 percentage points to that team's score. Scores of 15% or more are labelled high use. A pick spends future availability for both teams under hard Fearless. Bans apply to the current game.
- Plan availability checks every assignment against earlier lockouts for the original draft or an optional pick swap. A target-game shortlist flags an otherwise available plan when it contains a selected champion. This assumes those bans have been made by the time the plan is attempted. A single-pick swap is legal only if the earlier drafts can still be replayed. Repair suggestions draw on the assigned player's full pre-series history and carry earlier-ban evidence where available.

## Validation and interpretation

The local importer streams the indexed LoL feeds into `local-data/drafts.json`. It retains invalid and incomplete game rows with their diagnostics. For the shift panel, each included game must have a finished, resolved 20-slot draft, verified sides, and a legal hard-Fearless prefix through that game. These rules define the analyzed cohort. They do not establish which tournament rulebook governed each match.

The Games 1–2 and Game 3+ groups use strictly older series in the selected competition family. The opposing team's rates and the league baseline share the same inclusion rules. The baseline pools both sides, so its sample counts team games. Comfort means two or more prior uses by the named player before that historical series. One prior use and unknown history have separate rows. The first draft phase includes picks through slot 12. Phase-specific rows use only picks in their own phase as the denominator. Opponent groups with fewer than five games display their sample size and withhold the rate.

The held-out test uses approximately the last 20% of the eligible Game 3+ games by series start, keeping cutoff ties and entire series together. Training uses games strictly before that cutoff. For each held-out team, the comfort list ranks the previous game's players' prior champion shares. The baseline ranks training pick counts in the same competition family. Both remove champions picked by either team in earlier games of that series. Recall@10 is the share of recorded picks in each list, including teams with thin history. Reproduce the local report with `npm run validate:recall` after ingesting the authorized dataset. The test measures recall and does not establish coaching impact.

The random-edit check keeps the original plans fixed. It gives equal probability to each legal earlier pick and replacement pair, where the same player used the replacement at least twice before the series. Every legal pair is evaluated, so the reported rate is the exact expectation of a uniform draw under these rules. Cases are weighted equally. A matched version limits replacements to the original target player. The recorded draft is used to score outcomes after the earlier-edit choices are established.

The deterministic fictional Game 4 example checks that a single legal edit can flip two plans, that the ledger matches the edited lockouts, and that the recorded draft loads only after reveal. The CLI can also compare draft actions against an independently prepared reference in the local workspace. The reference match count measures agreement on slot, action kind, champion, and the acting team's map side. Reference files built with `cli/leaguepedia-reference.ts` take map sides from Leaguepedia's scoreboard records, because its pick-and-ban table lists teams in draft order.

Recorded replay evaluates one specific response sequence. If an earlier edit already locks a recorded ban target, the replay sets the ban aside. A pick conflict ends the evaluable sequence, and later actions remain visible for reference.

Counts describe player familiarity within the available sample. Draft availability is conditional on entered picks, prior drafts and hard-Fearless rules. Assessing win probability or coaching impact would require separate evaluation.
