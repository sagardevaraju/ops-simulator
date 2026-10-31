# Stage 7: Critic Report

**Target:** `docs/design/push_pull_simulator_design.md`, lines 1 to 572, reviewed against the feature specification standard. Line numbers refer to that version.

| Reviewer | Status | Raw result |
| --- | --- | --- |
| `egm-design` | Completed | 0 Blockers, 17 Major, 12 Nit |
| `egm-structural` | Completed | 0 Blockers, 7 Major, 9 Nit |
| `egm-style` | Completed | 0 Blockers, 15 Major, 17 Nit |

**Consolidated:** 0 Blockers, 26 Major, grouped below with duplicates merged. No reviewer ran code, and derivations are by hand unless noted. The design reviewer says the design should not go to the gate unchanged, because findings M1 to M9 change what `docs/gate_report.md` must record before the sweeps run.

## Major: model and lesson

**M1. T0 of 5 does not match the design's own metric boundaries** (design 1; lines 46, 177, 184, 186, 355). Floor cycle time starts at release, and a released job sits in Station 1's inbound pile. Under the slide's step order, a job brought in at Station 1's last step cannot start until the next round. By hand trace with one card, release to ship takes 6 rounds and start to ship 5, so throughput is W/6 up to W of 6, and min(W/5, 1) holds only as an upper bound. Also, T0 from start is 3/p + 2 and the bound rate is p, so the check is wrong for every plant below capacity 1. **Fix:** state T0 from start and from release as functions of capacity and hand off delay, and say whether the check is an equality or a bound.

**M2. "The app must match these figures" cannot be met as written** (design 2; lines 46, 47, 220, 229, 239). The table comes from closed form equations for exponential stations with fractional caps. The engine uses Bernoulli success per round, literal hand off waits and integer state. **Fix:** separate an equation check from a simulation check, and name the regime and tolerance. State rounding: 25.4 comes from 0.9312, while the displayed 0.931 gives about 25.6.

**M3. The decision region may leave little that does not hold by construction** (design 3; lines 166, 168, 197, 207, 221). Push releases only when an order waits, so a rate above the order rate is release on arrival. With orders at plan and capacity 20% either side, overload is mostly arithmetic: output equals capacity, wait is about the same, and floor WIP differs by (orders minus capacity) x horizon. The robustness penalty is a near capacity queueing effect with work always available, so the game's push option may not show it. **Fix:** before the sweeps, classify each expected result as analytic or empirical. Aim the tests at the band near load 1 and at tight caps, and consider a standing backlog that makes the rate matter.

**M4. The problem statement rests on evidence the design discredits elsewhere** (design 4, style 3; lines 32, 455, 456 against 164, 187, 191, 243). `probe/probe3.py` compares CONWIP with release on arrival, computes customer wait by Little's Law on totals, and includes a row at utilization 1. By a sample path argument (not run), earlier release in a tandem line cannot make a job ship later, so "not clearly better in any tested row" is close to a theorem. **Fix:** reword lines 32 and 455 so a by construction outcome is not presented as a test result, and name the probe.

**M5. The floor queue cost can manufacture the winner even with a break even** (design 5; lines 209, 223, 243 to 247, 254). Floor WIP carries a cost and outside backlog carries none, so any floor advantage guarantees a crossover. The course's cost comes from a model with no customer queue, so it does not transfer cleanly. **Fix:** require a stated cost on outside waiting in the same units, test whether X is plausible against a named example, and report X as a condition, not a discovery.

**M6. The cap sizing insight conflicts with the course figures** (design 6; lines 225, 255, 229 to 237). Rate 0.8 x raw loop 5 gives 4 cards, and TH = 4/8 = 0.5, while the table needs 16 cards for 0.8. **Fix:** add a variability allowance, or size from the throughput curve.

**M7. Release rules leave model decisions undefined** (design 7; lines 197 to 202, 264). Fixed rate pacing is unstated, and deterministic and random release give very different WIP near capacity. Kanban rows have no order clause. Everything is make to order with no finished stock metric, which favors push on customer wait, though the course notes say pull can replenish stock. **Fix:** add all three to the gate outputs.

**M8. No queue discipline is stated** (design 8; lines 187, 334, 350, 377). Tokens are treated as identical at line 350, but timestamps feed customer wait. Different move orders could change the wait distribution and the state hash, raising false drift flags. **Fix:** state first in, first out or canonical job assignment in the engine, and exclude player move order from identity.

**M9. Hand off delay is undefined, and the turn order question has no decision point** (design 9; lines 106, 177, 200, 201, 225, 264, 355). Nothing states its values, which value equals the literal rules, or which value the game, baselines, experiments and deck use. Hand play is deterministic and the decision game random, with no stated bridge. **Fix:** define the setting and add it to the gate outputs.

**M10. The no go branch contradicts itself** (design 10, structural 4, style 4; also Stage 6 finding 1; lines 44, 155, 171, 260, 264). Line 171 stops interface work, line 260 keeps the decision game, and line 264 requires a final claim that a no go does not produce. **Fix:** define the mapping path's outputs, its success test, and what releases interface work.

**M11. The score does not reward the decision** (design 11; lines 32, 52, 78, 209). A player who picks a poor setting and predicts its poor result can outscore a good decision. **Fix:** keep no ranking, show a private verdict against the objective beside the prediction score, and state whether the reveal shows one path or replications.

**M12. The gate checklist and markers do not match** (structural 7; lines 106, 108, 155, 183, 202, 210, 264). The two CONWIP baseline caps, the two open questions at lines 106 and 108, and the markers on warm up and MRP are inconsistent. **Fix:** make one checklist and mark items consistently.

**M13. "Push that replans" has no consistent place, and the method count is wrong** (structural 5, style 8; also Stage 6 finding 9; lines 20, 74, 95, 195 to 202, 279, 351). Line 20 already lists five methods. It has no row in the release table, and release on arrival has no place in the definition of a method. **Fix:** one method inventory, stating what each is.

## Major: requirements and clarity

**M14. Risks and Mitigations section is missing** (design 12, structural 1; standard lines 20 to 24 and 35). Risks are scattered across lines 100, 315, 397 to 405, 417 to 421, 522 and 547 to 550. **Fix:** add one table with failure mode, security, scalability, lesson and schedule risks, each with mitigation and owner acceptance.

**M15. No evaluated alternative for the simulation model, or for Vercel and Turso** (design 13, structural 2; lines 82, 268 to 330, 301, 311, 442 to 540). The standard prohibits a single path for a major decision. **Fix:** compare one engine with literal turns against a separate batch model and against queueing equations, and name at least one other host and database. The owner has decided on free hosting and one Vercel link, so this records the comparison without reopening that decision.

**M16. Some rejection reasons record a decision, not a reason** (structural 3, style 14; lines 306, 468, 490, 496, 540, 547). Line 540 gives "Sagar chose". Line 490 rejects Phaser on look though queue readability is the art's acceptance test. **Fix:** state the deciding criterion. Only Sagar can supply these.

**M17. "Solo makes no server calls" has an unstated exception** (structural 6, style 1, design nit 20; lines 22, 57, 272, 313, 550 against 361, 388, 528). A scenario code starts a solo game and is a server lookup. **Fix:** state that solo needs the server only to look up or save a server code.

**M18. The server's role is overstated** (style 2; line 272 against 311, 409, 414). It also holds chat, codes and scenarios, and `saved_results` stores outcomes. **Fix:** reword.

**M19. Free limit numbers do not fit together, and there is no usage estimate** (design 14; lines 82, 402, 405, 550). 4 sessions a month at just under 25% each can reach nearly 100%, but rooms switch off at 50%. The reviewer estimates 12 to 20 polls a second for 40 students, or 134k to 216k calls in 3 hours, and 292k to 486k at the 30 group cap (unmeasured). Polls never write, so a stored counter cannot see poll volume. **Fix:** set caps to match, add the estimate, and say what the load test extrapolates.

**M20. The admin overview's data path is unexplained** (design 15; also earlier M11; lines 137, 272, 374, 377, 400, 401). The server runs no engine and a poll never writes. Either the summary call returns logs for replay, or clients post summaries inside action records. **Fix:** choose one.

**M21. Public routes have no abuse limits, and authority is unclear** (design 16; also Stage 6 finding 7; lines 70, 315, 367, 388, 391, 395). No line says who may save a scenario. Join and lookup routes have no rate limit. The creator key is Sagar's alone, so it is unclear how Prof. Watson starts a session. **Fix:** add limits and an admin path.

**M22. Source delivery is not specified** (design 17; lines 87, 101, 421, against assignment lines 54 to 57). Source code is a required deliverable and the only fallback after a pause. **Fix:** define the route, leaving out the git ignored `references/`.

**M23. Core terms are undefined or overloaded** (style 5, 6, 7, 13; also Stage 6 findings 5, 6, 14). Gate, Stage, room, group, session, system against method, and "the mechanism". **Fix:** extend the glossary and use one word for each.

**M24. Goals have no pass criterion** (style 9, 10, 11; lines 78, 430, 502, 548). "Modern, fun game", the readability acceptance test and "mid range phone" cannot be tested. **Fix:** give a device, viewport and threshold, or label the look as a preference.

**M25. The named subset of hand play methods is not named** (style 12, design nit 21; also Stage 6 finding 17; line 97). **Fix:** list them.

**M26. A rejection uses a dropped criterion** (style 15, structural nit 12, design nit 26; lines 507, 575). "Single file delivery" and the single file plugin are stale. **Fix:** remove both.

## Nits

**Writing**

* Line 315: "required, not optional" repeats itself.
* Lines 15, 16, 28, 92: the coin disclaimer repeats, and line 92 says "pennies".
* Near duplicates: 143 and 419, 83 and 413 to 414, 82 and 550, 57 and 313, 69 and 546, 177 and 355.
* Absolutes: "rewind any round" (58), "cleared every night" (83), "needs" agreement (125, 378), "one player controls all three" (62).
* Figurative wording: lines 30, 32, 87, 164, 197, 221, 329, 449.
* Unquantified comparatives: lines 32, 164, 239, 349, 431.
* Subjective assertions: lines 30, 229, 450, 478, 506, 507.
* Line 239: one worked example illustrates a law, it does not reproduce it. Line 260 is aphorism.
* Terminology drift: machine and station, queue and pile and stack, crates, golden traces and hand traces, fixed rate push and push. "Abstract factory" (17) collides with a software pattern. "Deck" and "test" carry several meanings.
* Undefined references: "the review", "all six first reviewers", "agents", "oracle checks", "withdrawn as mostly arithmetic". Week 2 against Class 02.
* Line 264 packs a checklist into one sentence. "s" and "seconds" vary. Line 516 says 2 to 3 seconds of delay though line 400 polls every 5 seconds off turn.

**Structure and format**

* Lines 555 and 565: Additional Resources and Future Improvements are H3s under Non Functional Requirements.
* Lines 13 and 42 to 85: bold labels act as headings.
* Line 34: the solution summary sits in The Problem.
* Lines 183, 188, 189, 231: blank table cells and two columns named Profit.
* Lines 450 and 260 overstate the assignment: "dramatically better" is one of five options, and the pull question is an example.
* Citations: `references/` paths do not resolve in a fresh clone. Line 484 is the only evidence for the A/B test, though `prototype/ab_test_phaser_threejs.html` exists. `docs/rule_table.md` line 44 cites slide 51, and Week 04 has that text on slide 52.

**Technical**

* Lines 74 and 149 against 874: two definitions of the empty diff.
* Line 188: "utilization" is order load here, while the workbook computes it per station.
* Lines 125, 378, 379: nothing says who judges timeouts on a server that only logs, or what a one player room does.
* Lines 411, 413, 415: no expiry value for saved data. An active session can pass 3 AM before the cron extends it. Daylight saving time ends Nov 1, 2026, so a fixed UTC schedule shifts by an hour.
* Lines 83, 109: "at once" while backup retention is open. Word it as live data.
* Lines 380, 548: reveal could stall at 30 seconds per cell.
* Lines 143, 421, 551: CUJ 5 cannot run if the limit hit is Vercel's, except in loaded pages. No migration path for older plant versions.

## Checked by the reviewers

All ten profit figures and both optima recompute by hand. The workbook's Robustness tab matches the inputs and optimal values, with blank profit equations. Week 06 slides 47 and 49, Week 04 slides 52 and 54, and Class 02 slides 26 to 28, 30, 31, 33, 34, 36 and 37 match their citations through the text versions. Code fences and internal references resolve.

## Not checked

Probe results, hosting limits, pause scope, cron timing, Turso behavior, the A/B link and its sizes, the engine survey, and the original `.pptx` and `.xlsx` files. The structural reviewer read the document only partly past line 573.
