# Stage 8: Intermediate Zoom Out Report

**Target:** `docs/design/push_pull_simulator_design.md`, all 955 lines. Line numbers refer to that version.

**Reviewer:** `egm-zoom-out`, completed.

## Verdict: focus kept, passes with conditions

0 Blockers, 12 Majors and 11 Nits. Stages 1 and 2 can start. Settle Majors 1, 2 and 3 before item 5 is written. Settle Majors 2, 5 and 6 in item 3, due Nov 4.

* **Focus:** kept. The operations section comes before the software, and the go test, the analytic or empirical rule and the mapping path serve the graded lesson. The gate checklist, method table, client summaries, session cap and hand off definition made the design clearer.
* **Needless complexity:** in four places. The gate checklist asks for things the gate cannot answer, the floor queue cost has outgrown its value, the stepper is a second hand play path, and push that replans is carried in seven places with no experiment using it.
* **New contradictions:** yes, and these matter more than the added scope. The fixes did not reach the plan items or the module contract. The most serious is that the hand off setting cannot be built under the contract as written.
* **Scope creep:** little new product scope. The growth is in the number of decisions.

## Major

### 1. Almost nothing in the candidate claim can count as evidence

**Lines:** 176, 178, 180, 234 to 236.

Line 176 rules out two parts of the claim, and line 178 says only empirical results count. The other two parts are weak too. With orders at or above capacity, release on arrival also ships at capacity, so "output follows true capacity" may be arithmetic. "You pay if the cap is too low" follows in direction, and only its size is empirical. A no go could therefore come from the wording and not the model (reasoning, not simulated).

**Recommendation:** reword the candidate as a question of size before the sweeps. For example: near 100% load with misjudged capacity, how many cards above the tightest workable cap recover most of the output, and how much floor WIP saving remains? Arithmetic facts may still be taught but do not count as evidence.

### 2. The "None" hand off setting cannot be built under the contract as written

**Lines:** 369 to 375, 388. Item 25, line 833.

Modules never see the setting, but `stationTurn` finishes and starts a job in one call. A hand trace of `one_card` in `probe/slide_rules.py` using the order 1, 2, 3 still ships about once every 2 rounds, because cards now wait in place of jobs. Rerunning a turn could finish a job twice. The engine cannot remove both waits unless a turn is split into phases it can sequence. Item 25 also still says "1 card with hand off settings". Trace by hand, no code run.

**Recommendation:** define "None" exactly in items 3 and 5. The likely form is a round where all stations finish and move first, then all stations start, which makes finish and start separate contract entries. Check on paper with 2 card, and correct item 25.

### 3. Rate precision breaks the simulation check on the row that matters most

**Lines:** 247 to 252, 256, 360. Item 8, line 744.

The check needs a low success chance, and rates are stored in parts per 1,000. At a success chance of 0.05, the +20% push rate of 0.04656 rounds to 47 parts, which is 0.94 of capacity against 0.9312. WIP becomes about 78 against about 68, and profit about 15.7 against 25.4. Arithmetic by the reviewer, no code run.

**Recommendation:** use finer integer units, such as parts per million, before any hash or version is fixed.

### 4. Still no check on the random values

**Lines:** 354, 358. Items 9, 40 and 42.

Earlier finding M12, still open. No hash is named, and no test confirms that success rates match capacity or that values are uncorrelated. The fixes rely on the hash more heavily.

**Recommendation:** name a published integer hash and add frequency and correlation checks to item 40.

### 5. The path from hand play to the decision game is still undefined

**Lines:** 17, 29, 70, 128, 140, 210, 220, 388, 395, 860.

Comprehension findings 3 and 4 were left open. Users hand play four methods, but only CONWIP is in the decision menu, and fixed rate push has no hand play. Nothing states the capacity used in hand play or whether its breakdowns are random or scripted. The decision game may use a different hand off value, so a player who learned W/6 may meet different physics. Discovery is a graded criterion, and this link is where it happens.

**Recommendation:** add one solo and one group walkthrough, naming the method, plant, seed and hand off value at each step and how results reach each player. Make CONWIP the required hand play step and the others optional. Add a sentence or a watched run that introduces push.

### 6. "Check round" may have nothing to check

**Lines:** 65, 134, 382. Items 3 and 30.

Earlier finding M4, still open. Line 382 accepts a turn only when it reaches the correct end state, so the board should never be wrong, yet CUJ 2 starts from a board that looks wrong. There is no action vocabulary.

**Recommendation:** add both to item 3. The choice decides whether the first stated problem is actually solved.

### 7. The mapping path is a likely outcome, but no item builds it

**Lines:** 181, 278, 669. Items 13 and 23.

"A map of many plants" has no screen, item or time budget. At 30 seconds per cell, a live map would stall a reveal. Line 669 says no work starts "before a go", while lines 165 and 181 also allow the mapping record.

**Recommendation:** add the map to item 23, shown from a static file generated from the frozen engine, with a button to rerun any one cell. Align line 669 with line 181.

### 8. The gate checklist asks for things a Python sweep cannot answer

**Lines:** 294 to 296, 654, 737.

The reveal time budget depends on browser speed in an engine that does not exist until Nov 15. Hand play against the stepper is a question about users. The 22.32 figure is already settled: 5 / (1 minus 0.776) = 22.32. These add delay to the date that holds back all later work.

**Recommendation:** split the checklist into lesson outputs, which hold Stage 3, and build settings, due by Nov 15. Replace the 22.32 item with one explanatory line.

### 9. The floor queue cost is larger than its value

**Lines:** 200, 223, 238, 258 to 265, 292.

It now needs two invented costs, a named example, a break even and results with and without it. By Little's Law, floor WIP plus backlog equals all open orders. When a cap costs little output, it mainly moves jobs between two cost rates, so pull wins once the floor rate exceeds the outside rate by a small margin. That makes X mostly arithmetic, which fails the design's own test (reasoning, not measured).

**Recommendation:** have the game's objective use a floor WIP limit and a customer wait target, which line 223 already allows. Keep the cost only in E4, reported as a ratio of the two rates in one chart, and remove the game's dependence on it from the checklist.

### 10. The solo track depends on an item in the multiplayer track

**Lines:** 394, 657, 666, 667, 870, 153, 454.

`src/ui/start.ts`, the only start screen, is in item 32 on the multiplayer track, which cannot start until the oracle checks pass and is due after the Nov 18 solo exit check. The local comparison screen that CUJ 5 needs has no item.

**Recommendation:** move `start.ts` to the solo track and add code lookup later. State that item 23 includes typed decisions.

### 11. A one player group cannot commit

**Lines:** 69, 135, 412. Item 26.

One player is an allowed group, but item 26 requires a second member to confirm. CUJ 2 omits the 20 second timeout at line 412, and nothing says who judges that timer on a server that only logs. Comprehension finding 8 and earlier M9 are still open.

**Recommendation:** let a group of one commit and rewind alone. Replace the timer with any member rewinding before a commit, with a visible notice.

### 12. Two optional paths carry more text than they earn

**Stepper:** lines 118, 296, 678, 680, 737, 860. **Push that replans:** lines 81, 216, 384, 679, 875, 943. **CUJ 6:** lines 155 to 159, 934.

Item 30 builds the stepper by Nov 20 alongside hand play, so this fallback saves no work when hand play runs late. None of E1 to E6 uses push that replans, yet line 943 makes it the unconditional plug in test. Earlier M10 is still open for CUJ 6.

**Recommendation:** drop the stepper or decide it now. Move push that replans to Future Improvements and keep it only as a gate sweep. Make 1 card the plug in test. Replace CUJ 6 with a contract test.

## Nits

* **Load test (lines 439, 440, 892, 942):** line 440 runs it against production, while item 36 and line 942 use the development database. Name the deployment. Whether non production calls use the same allowance is unverified.
* **Validator (lines 407, 759):** the server still uses a validator with a seeded dry run. The server should check shape and limits, and the browser runs the dry run.
* **Baselines (lines 221, 224):** with orders at plan, push at the plan rate and release on arrival can be nearly the same line. Have the gate confirm they differ, or merge them.
* **Seeds (lines 226, 354, 362):** "many seeds" conflicts with the replication index. A new seed also derives a new hidden capacity, so the interval could mix capacity with luck. Use replications at the revealed capacity.
* **Credentials (lines 425, 865):** the "owner key" is one more credential, missing from the codes table. Let the instructor code cover save and delete.
* **One night extension (lines 448, 806, 929):** this adds cron logic to protect a session at 3 AM, in a product capped at 90 minutes. Expiry could be the later of the next 3 AM and start plus 2 hours. Nightly clearing itself stays.
* **Estimate (line 437):** 12 calls a second for 90 minutes is 64,800, not 67,000. The low end could be 8 calls a second.
* **Session cap (lines 90, 436):** the 30 group cap allows 90 players, while the 25% budget covers 40. Add a player cap.
* **Freeze (lines 657, 670, 679):** say that method modules count as the frozen engine, since deck numbers depend on them.
* **Equation check (line 256):** a pass shows only that the arithmetic is right. Label it that way on the test tab.
* **Leftovers:** line 875's "2 hours" sits against the owner's no hours position. Item 4 says "Create" for `.gitignore`, which exists. Item 27 does not give the prototype's path.

## Checked by the reviewer

**Read directly:** the full design, the standard, the persona, all five earlier reports, the assignment, the references index, `docs/rule_table.md` and `probe/slide_rules.py`. **By hand only:** the robustness rows at +0% and +20%, both optima, the rounding in Major 3 and the trace in Major 2. **Unverified:** all probe results and simulated behavior, all Vercel and Turso behavior, the original `.pptx` and `.xlsx` files, the textbook, the prototype and A/B link, `probe/probe3.py` and the other probes, and slide citations in this pass.
