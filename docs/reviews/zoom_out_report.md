# Stage 5: Initial Zoom Out Report

**Target:** `docs/design/push_pull_simulator_design.md`, full file, as of the review on 2026-10-31. Line numbers refer to that version.

**Reviewer:** `egm-zoom-out`, completed. Reported as written, with no findings removed.

**Verdict: does not pass yet.** Context sufficiency passes, because the objective and the reason for it are clear. Stages 1 and 2 (rules, specs, gate) can start now, with the Nov 4 plant spec marked provisional as M3 says. Do not start Stage 3 until B1 and B2 are fixed.

The core architecture is sound and simple: the browser simulates, the server is an action log, and one transport has a local fake. The main problem is emphasis. The software is specified in depth, while the graded part is mostly deferred or missing.

## Blockers

### B1. The lesson, the decision round and the experiments have no design section

**Where:** the whole Technical Plan, lines 154 to 324. Compare lines 105, 250 and 513 and items 13, 15 and 39.

**What is wrong:** Three.js gets ten requirement bullets, and hosting, codes and deletion get about 50 lines. No section defines the operations model.

* The metrics appear only as a list in item 10, with no boundaries stated.
* The decision menu of push with a rate or CONWIP with a cap appears only in the brief (line 28), and the baselines are not defined.
* The experiments the app ships are not listed. Item 6 lists throwaway gate sweeps only.
* "Managerial insights" appears only as a deck heading at line 683.
* The second review asked for the claim to name its course law and say what is new. The design's lesson wording does neither, and the robustness law appears only in Alternative B.
* `CLAUDE.md` sends agents to this design, so the missing content is what they will not build toward.

**Why it matters:** experiments, insights and discovery are named grading criteria. The gate should fill in this content, but the design should fix its shape now.

**Recommendation:** add an "Operations model and lesson" section before the Technical Plan, with metric definitions and the release rule per method, the decision menu and the baselines, a short list of shipped experiments with the question each answers and the insight it may yield, the course law it builds on (Week 06 slide 49) and what is new, and what the decision game becomes if the gate moves the project to "map where each system wins". Mark unsettled items as gate outputs, and state that Stage 3 cannot begin until they are filled in.

### B2. The plan dropped the exit checks and cut order

**Where:** lines 476 to 683, also lines 87, 348 and 437.

**What is wrong:** the brief (lines 333 to 352) has an exit check per stage, a slip order, and rules that the solo track and the deck never wait on multiplayer. The design carries none of these. Other gaps:

* Stage 5 (items 27 to 34) holds the board, models, hand play, guidance, builder, admin boards, three methods and the usage guard, all in the 3 days after Nov 18.
* The second review estimated 54 to 121 hours for an earlier version of this stage. Its figure is an estimate, not rechecked. Its question about weekly hours has no answer in the design or the brief.
* The deck sits in Stage 6 beside chat and the load test.
* The frozen engine tag at line 437 has no date, although 2 card and MRP arrive only three days before the deck is due.
* Alternative C calls itself the fallback at line 348, but nothing triggers it.

**Why it matters:** Sagar's review time is the real bottleneck, and the server track competes for it between Nov 10 and 15, when engine correctness needs it most.

**Recommendation:** none of this removes a decided feature. Copy the brief's exit checks and slip order into the design. Date the engine freeze. Start the deck at the gate. Start server feature work once the oracle checks pass, or make that check a hard stop for server work if the tracks stay parallel.

## Major

### M1. The evidence against the original lesson is stated more firmly than its test allows

**Where:** lines 32 and 341.

`probe/probe3.py` releases each push order at once (lines 2 and 25), so push has no release rate that can be wrong. Every row has orders at or below capacity (line 44). Customer wait comes from Little's Law on totals (line 48), even where the queue grows, and the brief's Objection 9 calls that unreliable. So the course's robustness law (WIP error against release rate error) and the rate decision users will make have not been tested. The brief's caveat that this is one unchecked probe on one balanced line is missing from the design.

**Recommendation:** label line 32 as provisional and restore the caveat. At the gate, test the course law directly, include orders above capacity, and use measured job times.

### M2. The cost of a floor queue can decide the winner by assumption

**Where:** lines 106, 503 and 513.

The gate "must add at least one mechanism" because push otherwise wins customer wait. A holding cost chosen after seeing that result can make pull win by construction, and the professor is likely to notice.

**Recommendation:** report a break even instead of one setting, for example "pull wins once floor WIP costs more than X". Show the result with and without the mechanism, and justify the mechanism from a slide or a named example.

### M3. The plant and the hand off delay are fixed before the gate decides them

**Where:** lines 108, 208, 212, 241 and 609, and item 3.

Line 108 leaves the split of capacity and variability to the gate. Line 212 already defines a station's success, and the key at line 208 has no job field, yet the second review lists job indexed draws as one option. `docs/plant_spec.md` is due Nov 4, before the gate. The hand off delay also has no clear owner: line 241 makes it a batch setting, item 25 puts it in the 1 card module, and line 220 has the engine own the round order.

**Recommendation:** mark the plant spec as provisional until the gate. Make the hand off delay an engine setting that modules never see.

### M4. The main hand play interaction contradicts itself

**Where:** lines 58, 96, 126 and 236, and item 30.

Line 236 accepts a turn only when it reaches the correct end state. Then the board cannot be wrong, so "Check round" and rewind have nothing to find. If wrong states can stand, the engine must represent illegal states. Line 236 treats job tokens as identical, but slide 27 says to pretend every penny is unique, and the engine keeps per job timestamps, so move order can change measured job times. The contract has no action vocabulary, although `runRound` and the replay log depend on one.

**Recommendation:** choose one model in `docs/module_contract.md`. The reviewer prefers free moves within physical limits, with wrong states allowed until "Check round". Define the action type, have the engine pick which job moves in a fixed order, and state what the end state comparison covers.

### M5. "Every shipped method runs in batch" means little for MRP

**Where:** lines 95 and 97, `docs/rule_table.md` line 42, and `probe/slide_rules.py` line 138.

MRP releases for 8 rounds and then stops. A 5,000 round batch ships the 25 scheduled jobs plus the starting jobs, then nothing, so a comparison would show a meaningless near zero rate.

**Recommendation:** make MRP a labeled hand play exhibit and exempt it from batch comparisons. Let fixed rate push carry batch results.

### M6. The half speed of kanban could teach the wrong lesson

**Where:** lines 46, 107, 241 and 700, and `docs/rule_table.md` lines 48 to 58.

Under the literal rules, 1 card and 2 card give 0.5 per round and CONWIP gives 1.0. A lone grader playing both may conclude that CONWIP doubles output, and the design leaves the explanation open. The test tab's min(W/T0, 1) with W of 7 predicts 1.0, so 0.5 will look like a failure unless the tab calls it an upper bound. That formula also uses a rate of 1 per round, so it is the bottleneck rate only at capacity 1.

**Recommendation:** make an on screen explanation a requirement once the delay setting has measured the effect. State the bottleneck rate the best case check uses at other capacities, and present the check as a bound.

### M7. The validator breaks the rule that the server runs no engine

**Where:** item 11 (line 535), against lines 224, 260 and 408, and the diagram at lines 160 to 188.

One validator is used on the server, and it includes a seeded dry run. It may also need the validators in method modules. Either way the server must load engine or module code, which Alternative L rejected to save CPU.

**Recommendation:** split it. The server checks shape and limits with no module import, and the dry run warning stays in the browser.

### M8. The protection against a whole app pause is weak, and one route breaks the no calls rule

**Where:** lines 57, 199, 201, 247, 288 and 291, and items 34 and 44.

One link means a limit reached by rooms can take down the graded parts, and line 201 says so. But the guard is a person reading dashboards, weekly until Nov 23, and the second review estimates a guessing script at 864,000 calls a day, so a weekly check would miss it. The review's limit on failed lookups is not in the design. Item 34 has screens learn the switch state from a function, and if the Start screen calls it on load, solo use makes a function call, which breaks lines 57 and 199. A refused call probably still counts as an invocation (unverified).

**Recommendation:** add a failed lookup limit. Read rooms status only when a code needs the server, or from a static file. Check dashboards daily as soon as the functions are live. After submission, keep rooms switched off unless a class is booked.

### M9. Room coordination rules are more complex than the need

**Where:** lines 126, 264 and 265.

A rewind vote with a 20 second timer and idle station takeover add time based logic to a log meant to replay exactly, and the design does not say who writes the outcome record. Neither rule serves the lesson. Rewind is already a reversible record and is blocked after a commit, so a vote protects little.

**Recommendation:** let any member rewind before a commit, with a visible notice, and drop the timer. Keep the admin's reassign control and make automatic takeover the first thing to slip. Keep synced hand play in the slip order from the brief, so rooms can carry the decision round first.

### M10. Extensibility is partly speculative

**Where:** lines 74 and 148 to 150, the `supports` flags and generic fallback at lines 223 to 225, line 237 and item 33.

A future developer journey and an empty diff goal serve no grading criterion. The build order also puts push that replans ahead of 2 card and MRP, which are required and test the contract harder.

**Recommendation:** keep the plain contract, because four required methods justify it. Drop CUJ 6 and restate the goal as "1 card, 2 card and MRP needed no engine changes". Build push that replans last, and only if a chosen experiment needs it in the app.

### M11. Admin and reveal data flow has gaps

**Where:** lines 138, 158, 266, 286, 434 and 599.

The overview shows round, WIP and shipped count, but the server runs no engine and stores nothing computed. Either the admin's browser replays up to 30 group logs every 5 seconds, or clients report summaries, and the design picks neither. The budget of 30 seconds per cell would put a reveal for 14 groups at about 7 minutes, plus baselines, if the reveal uses full cells (the reviewer's arithmetic, unmeasured). The second review's 27 cell grid at 13.5 minutes (an estimate) also hurts a grader recreating deck numbers.

**Recommendation:** store a small client reported summary with each action, treated as display only and checked by the state hash. At reveal, show the shared seed run immediately and load intervals afterward. Add a reveal time budget to the gate spec, and let each deck number name one cell that a grader can rerun.

### M12. The checks on the random values and on independence are thin

**Where:** lines 208 and 469, and items 5, 9, 40 and 42.

No hash is named, and no test confirms that success rates match capacity or that values are uncorrelated across station, round and replication. A weak hash would quietly distort every result. Line 503 calls the Python model separate, but if it comes from the same agents and spec, line 469 says it is weak evidence.

**Recommendation:** use a published integer hash and add frequency and correlation checks to the test tab. Treat Python agreement as a regression check. Use the professor's workbooks listed in `references/README.md` as the independent source.

## Nits

* **Line 461:** "Vite with a single file plugin" conflicts with lines 56 and 192. Line 393 also has stale "single file delivery" wording.
* **Lines 74 and 719:** one says an empty diff outside the module and fixtures, the other allows one line in `src/methods/index.ts`. Align them.
* **Lines 214, 432 and 716, and item 10:** "all engine arithmetic uses integers" cannot hold for metrics and intervals in `src/core`, and a lint check cannot easily detect float sums. Limit the rule to state that feeds the replay hash, and keep metrics out of that hash.
* **Lines 82, 288 and 291:** 25% per class times 4 sessions a month reaches 100%, while rooms switch off at 50%. Set the session cap to match.
* **Lines 291, 668 and 718:** `npm run test:load` is easy for an agent to rerun despite "one planned load test". Agent preview deployments may also use the same allowance (unverified). Put a manual guard on the script, and note that a 10 minute test is being extrapolated to a 90 minute class.
* **Items 5 and 42:** a "throwaway" Python model becomes a test dependency. Remove the word and say how the comparison runs.
* **Item 15:** `src/ui/charts.ts` implies custom charting. Use a small library unless size rules it out.
* **Items 1, 5, 27 and 41:** name `probe/slide_rules.py` as the starting point for the hand checked fixtures and `probe/probe3.py` for the gate model. `prototype/README.md` says the prototypes do not run as they stand, so item 27 should include restoring the build.
* **`docs/rule_table.md` line 44:** the plain text has "control release rate, observe WIP level" on Week 04 slide 52, not slide 51. The brief's "slide 53" for "When does Push = Pull?" is slide 54 in the text. Name the deck and correct these.
* **Line 17 against lines 93 and 690:** the plant is defined as three stations, while batch runs and tests use other lengths.
* **Lines 144 and 305:** "safe on this device" needs a stated local save rule.
* **Lines 288 and 437:** the switch mechanism is undefined. If it is an environment setting it may need a redeploy (unverified), which conflicts with no deploys during class.
* **Line 87 against line 437:** "can keep improving" needs the rule that post submission changes never touch the frozen engine tag.
* **Item 38 and line 307:** add a test that a clean clone builds and runs solo with no environment settings and no git ignored `references/`, since this is the only fallback.
* **Lines 317, 621 and 626:** prop lists and smoke and sparks are below design altitude. Move them to the board brief.
* **Open Questions:** add the second review's unanswered question of whether a real 40 student class is planned before grading.
* **Line 370:** the A/B test link points to a hosted artifact. Cite the file in `prototype/` as well.

## Not checked by the reviewer

All Vercel and Turso behavior, all hour, CPU and run time figures, probe results (no code could be run), the `.pptx` and workbook originals (text versions only, and only the slide ranges read), the textbook, the prototype HTML files and the hosted artifact.
