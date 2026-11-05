# Goal and Working Loop

## The goal

A fun, interactive game that builds intuition and teamwork, teaching one defensible lesson about push and pull production control, submitted with a standalone deck by Nov 27, 2026, and no later than Dec 7, 2026 at 4 PM. Grading weights the operations lesson and the correctness of the model far above the software.

## Done means

Every exit check in "Stages, exit checks and cut rules" in `docs/design/push_pull_simulator_design.md` has passed, or been cut under that section's slip order, and these all hold:

*   The deployed link and source are ready for the grader.
*   The deck covers all seven required parts, and each of its numbers can be rerun from a named setting.
*   The human checks in the Verification Plan are done.

## The loop

Each pass:

1.  Read this file, `docs/progress.md` and the current stage in the design.
2.  Take the next item whose dependencies are met, on a branch.
3.  Build it, using the relevant skills, with Sonnet or above for code.
4.  Run `npm run build`, `npm run lint`, `npm test` and the probes. Have a fresh Opus agent review it. Fix what the review confirms.
5.  Open a pull request. Merge it into `main` once CI passes and an independent Opus review has no open blockers or major findings. Under Sagar's instruction of 2026-10-31 ("assume approved and continue towards the goal"), the reviews listed below as his are assumed, and each such merge is recorded in `docs/progress.md` as not reviewed by him. Merging never deploys: `vercel.json` turns off automatic deployment.
6.  Record the result and what comes next in `docs/progress.md`.

Stop and ask Sagar when:

*   The next step is on the list below.
*   A check fails twice for the same reason.
*   A result contradicts the design, or a decision he made.

## Graphics gate before hosting

The game is not hosted anywhere until its graphics pass this gate:

1.  Spawn independent UI and UX designer agents on the Fable model, each in a fresh context, seeing the running game with screenshots at desktop and phone widths.
2.  Each judges whether the graphics are polished and state of the art, and whether a queue stays readable, without seeing the others' views.
3.  Fix what they confirm, and repeat until they raise no blockers or major findings.

Sagar still judges the final look. A hosting spike with no game in it (item 22) is not hosting the game. This gate applies before any deployed link shows the game.

## Only Sagar can do these

The loop prepares the material and waits. It does not act for him, and it does not treat silence as approval.

| Step | When |
| --- | --- |
| Hand check the first 8 rounds of each method. Still owed, and not assumed. Hand traces stay out of the deck's correctness list until he has done it | Nov 4 |
| Review the engine and hand traces before their pull requests merge, until item 42 passes. Assumed under his instruction of 2026-10-31: merges follow CI and an independent Opus review, recorded as not reviewed by him | From Nov 10 |
| Review access tests for the server foundation before they merge (items 17 to 21). Assumed under his instruction of 2026-10-31, the same way | By Nov 15 |
| Approve item 3's specs | Nov 4 |
| Create the Vercel and Turso accounts and settings (item 45) | Nov 10 |
| Approve the recorded gate tests before the sweeps run | Before Nov 10 |
| Call go or no go at the gate | Done 2026-10-31, no go |
| Approve `docs/guard_rail_tests.md` before those tests run, and decide the decision game values marked assumed in the design. Under his instruction of 2026-10-31 these may be assumed with the doc's assumed approval line, which says it was not read by him | When ready, it does not hold Stage 3 |
| Name the reference phone, and compare hashes and frame rate on real Safari and that phone | Nov 12 and Nov 21 |
| Judge whether it looks and feels fun | Nov 21 onward |
| Approve each deploy that shows the game, check dashboards, and switch rooms off at 50% of any limit | Daily once functions go live |
| Choose the deck format | Before the deck starts |
| Explaining the lesson without notes, counting a queue on a real phone, opening the link as a new visitor, and two real devices finishing a game | Nov 21 to Nov 24 |
| Give the professor repository access or make it public, and submit | By Nov 27 |

## Limits the loop keeps

No production deploy during a class, no load test without his go ahead, no change to the frozen engine except through a correctness fix, and no public release of the repository or course material.
