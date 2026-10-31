# Stage 5: Zoom Out Re-audit Report

**Target:** `docs/design/push_pull_simulator_design.md`, with the blocker fixes applied. Line numbers refer to that version.

**Reviewer:** `egm-zoom-out`, completed. This is the one re-audit allowed for this stage.

## Verdict: passes, with conditions

There are no blockers, old or new. B1 is resolved. B2 is resolved apart from one narrow leftover, reported as N6. Stages 1 and 2 can start. Fix N1, N2 and N3 before items 5 and 6 are written, because they decide what the gate actually tests. N4, N5 and N6 are cheap edits to the plan text.

## Earlier blockers

**B1: resolved.** Lines 153 to 244 supply metric boundaries, a release rule per method, the decision menu and baselines, six experiments, the course laws and what is new, the fallback if the claim fails, and gate outputs with the Stage 3 hold. The reviewer checked Week 06 slides 47 and 49 and Week 04 slides 52 and 54 against the plain text.

**B2: resolved except for the review bottleneck.** Exit checks and slip order are at lines 561 to 589, the engine freeze at line 568, the deck start at lines 564 and 813, and the Alternative C trigger at lines 442 and 586. The hard stop at line 576 exempts items 17 to 21, which are the whole server track for Nov 10 to 15 (see N6).

## Major (new)

### N1. Experiment E2 and the push rule do not test the robustness law the design cites

**Where:** lines 192, 202, 205, 215 and 244, and items 5, 6 and 42.

* The course's Robustness tab varies the control itself, by 20% either way around tuned values (WIP 16 and rate 0.776). It uses five stations and has no outside order queue. E2 instead varies capacity, on a line whose release is limited by waiting orders.
* Line 192 releases "if an order is waiting". With orders at 0.60 and true capacity at 0.66, any rate at or above 0.60 releases 0.60, the same as release on arrival (reviewer's arithmetic, unmeasured). So "a rate above capacity floods the floor" happens only when the order rate also exceeds true capacity.
* The order rate and order variability are not in the gate outputs at line 244, or in what the user is told at line 202. They largely decide who wins. The tab uses arrival variability of 1, while `probe/probe3.py` uses steady orders.
* The baselines at line 205 include no push at the plan rate, which is the obvious naive manager and the only baseline with a rate that can be wrong.

**Recommendation:** add order rate and pattern to lines 244 and 202. Split E2: first reproduce the course's test on the course's terms, then show capacity error with orders present. Add push at the plan rate as a baseline. Name the Robustness tab as an oracle in item 42. Consider the tab's holding cost of 1 and profit of 100 as a course sourced objective and floor queue cost. The reviewer reads profit as 100 times TH less WIP, but the equation cells are blank in this copy, so that is unverified.

### N2. The gate and the paper test check paperwork, not the lesson

**Where:** lines 155, 166, 240, 564, 565 and 577.

* "A WIP cap does not create capacity" and "moves the queue off the floor" hold by how the model is built, so the candidate claim can hardly fail.
* Line 240 says what happens if the claim fails, but nothing defines failure.
* The exit check at line 564 passes once the outputs are filled in, even if the claim is weak. "No go" has no stated consequence.
* The only early test of discovery comes on Nov 12, after the Nov 10 freeze. Its exit check is "Reactions recorded", so a failed round changes nothing.
* The Nov 13 rule implies interface work may start before the sweeps finish, which line 155 forbids.

**Recommendation:** before the sweeps run, write down what result supports the claim: named comparison, metric, setting and interval. Define no go as no Stage 3 interface work, followed by a move to the map of where each system wins. If classmates cannot state the tradeoff, change the round before item 23. Restate Nov 13 as the last day of a gate extension.

### N3. The gate items do not produce what the gate must supply

**Where:** line 244 against items 5, 6 and 7.

Item 7 omits the warm up, which kanban methods join comparisons, whether MRP does, the final experiment list, the reveal time budget and the break even. Item 5 lists no kanban rules, yet the gate must decide on kanban in comparisons and E6 needs a loop model. Item 5 asks for "at least one cost", while lines 225 to 227 require a break even and results with and without the mechanism.

**Recommendation:** make line 244 the checklist for item 7, and start item 5's kanban rules from `probe/slide_rules.py`.

### N4. The engine freeze has no path for fixing a correctness bug

**Where:** lines 568 and 571.

"Changes never touch the frozen engine tag" gives no way to fix a model error found on Nov 24 or later. Correctness is the second graded criterion, so this is the wrong way round. It also conflicts in spirit with slip rule 4 at line 586, where hand play arrives after the freeze.

**Recommendation:** allow a correctness fix only through a new tag and version, followed by regenerating every deck number. Replay and action handling must be complete in the frozen engine, whichever first stage ships.

### N5. The slip order cuts graded and promised items before art, and contains a conflict

**Where:** lines 583 to 589, also lines 58 and 108.

The first solo cut weakens "Check round", which answers the first stated problem. Art appears only in the multiplayer list, though the Three.js board and models (items 27 and 28) are on the solo track with no slip step. "Never cut" includes rewind, yet rule 4 ships with no hand play. The stepper is a slip target with one day to build and no item or spec.

**Recommendation:** make the first solo slip the effects and prop detail, keeping Three.js as decided, with hand play running on the table view (item 29) if the board is late. Rewind is never cut unless Alternative C is triggered. Add a stepper item if the gate keeps that branch.

### N6. Review contention for Nov 10 to 15 remains, and exit checks mix the two tracks

**Where:** lines 566 to 569, 575 and 576.

The hard stop exempts items 17 to 21, so the server foundation still competes for Sagar's review while the engine is first being checked. Each exit check is one cell covering both tracks, so a failed "Direct API refusals" check on Nov 15 appears to fail the stage, which undercuts "the solo track never waits on multiplayer".

**Recommendation:** split the exit checks by track. Until item 42 passes, Sagar reviews engine and traces first, and items 17 to 21 get his review only for access tests.

## Nits (new)

* **Lines 46, 172 and 830 (makes M6 worse):** T0 of 5 rounds holds only at capacity 1. Reading the probe's turn order, the reviewer gets 3/p + 2, about 6.2 rounds at 0.72 (unmeasured). State T0 as a function of capacity.
* **Lines 45, 192, 193 and 194:** "if an order is waiting" is not an exercise rule. A text search of Class 02 found no order or demand wording from slide 26 onward, and release on arrival cites only a probe. Mark these as inferred.
* **Line 164:** cite Week 06 slide 48, "What happens if you include time waiting to be released?", as the primary source for the boundary.
* **Line 204 against lines 78 and 729:** scoring covers prediction only, and nothing says the reveal shows whether the objective was met. State that it does.
* **Line 205:** CONWIP with 7 and 12 cards is not tied to a line length or capacity. State the plant they apply to.
* **Line 240:** the "map of many plants" has no item or time budget behind it.

## Earlier findings still open

* **Open:** M3, M4, M6, M7, M8, M9, M10, M12. None rises to a blocker. Settle M4 in item 3 by Nov 4 and M3 before item 5, since both feed the contract and the gate.
* **Partly addressed:** M1 (caveat restored at line 164, but lines 32 and 435 stay firm), M5 (MRP open at line 197, but line 97 unchanged), M11 (reveal budget added, overview data flow still undefined).
* **Closed:** M2, by lines 223 to 227.
* **Earlier nits:** all remain open except the one about post submission changes, which line 571 now covers (see N4).

## Not checked by the reviewer

All Vercel and Turso behavior, all probe results (no code was run), the `.pptx` and workbook originals, the textbook, the prototype files, the hosted A/B artifact and the second review's hour estimates. The Class 02 exercise slides were read only by text search, plus the rule table.
