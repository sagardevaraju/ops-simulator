Status: resolved. All 22 proposed fixes and 3 nits applied. Sagar's answers: M16 reasons recorded, M20 client summaries in action records, M21 instructor code now with login modes as a Future Improvement, M22 private GitHub repository.

# Goldfish Annotated Review Report

**Target:** `docs/design/push_pull_simulator_design.md` (lines 1 to 572, with matching edits later in the file where a fix requires them)

**Source of findings:** `docs/reviews/critic_report.md`, numbered M1 to M26 there, where each description and rationale is given in full.

**Summary:** 22 PROPOSE FIX, 4 ESCALATE, 0 CONTEST, nits DECLINED except three. All findings are Medium severity (Major). The author wrote this document, and no finding had checkable evidence against it, so none is contested.

**Not covered here:** Stage 6 findings 3, 4 and 8 (hand play to decision game walkthrough, whether hand play is random, one player rooms) were left open when the review proceeded. M9 and M13 touch them only partly. They can be added on request.

## Escalated: these need Sagar's answer

### [M16] [`egm-structural`, `egm-style`] Rejection reasons record a decision, not a reason

* ***AI Suggestion:*** ESCALATE
* ***Justification:*** The critique is valid, but the reasons are Sagar's and are in no file. Writing them for him would invent them.
* **Needed from Sagar:** the deciding criterion for each.
  * Line 540, one Vercel link with no second host: what makes this worth the risk?
  * Line 490, Three.js over Phaser 4: is it the 3D look alone, given that Phaser's queue was easier to count?
  * Line 547: is "not applicable" based on anything beyond his own judgment?
* ***Proposed Edit:*** add his words to each line.

### [M20] [`egm-design`] The admin overview's data path is unexplained

* ***AI Suggestion:*** ESCALATE
* ***Justification:*** Valid, and two designs are defensible, so the owner chooses.
  * **Option A, clients post a small summary inside each action record:** the admin gets one light call and the server still computes nothing. A client could send a wrong summary, so it is display only and the state hash exposes drift. Fails if a group's summaries are misread as verified results.
  * **Option B, the admin's browser replays every group's log:** results are always computed by the engine. It costs more rows read and heavier calls, and the admin's device replays up to 30 logs. Fails on a weak admin device or when call size eats the free limits.
* ***Proposed Edit:*** record the chosen option in "Group play on the server".

### [M21] [`egm-design`] Who can become an admin and save scenarios

* ***AI Suggestion:*** ESCALATE
* ***Justification:*** Valid in part, and the path is a decision. The rate limit half is a fix below.
* **Needed from Sagar:** how does someone else, such as Prof. Watson, start a session? He could share the creator key with the professor, issue a separate key per admin, or run demo sessions only and leave real use to someone deploying their own copy.
* ***Proposed Edit:*** add the chosen path to "Codes and access". Always add: saving a scenario needs the creator key. Failed code lookups, joins and chat posts have rate limits.

### [M22] [`egm-design`] Source delivery is not specified

* ***AI Suggestion:*** ESCALATE
* ***Justification:*** Valid. The assignment requires source code, and building it is the only fallback after a pause. Where it goes is Sagar's choice: a public GitHub repository, a private one shared with the professor, or an archive sent with the submission. A public repository needs the course material to stay out, which `.gitignore` already does.
* ***Proposed Edit:*** add the route to Goals under Delivery and to `docs/run_instructions.md`.

## Proposed fixes: model and lesson

### [M1] [`egm-design`] T0 of 5 does not match the metric boundaries

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Confirmed by running the literal slide 34 steps with 1 to 8 cards: output is W/6 up to 6 cards, then 1.0. The earlier W/5 came from a probe with a different step order.
* ***Proposed Edit:*** in "Units and the line", replace the T0 sentence with: "With three stations under the literal turn order at capacity 1, a job takes 5 rounds from start to ship and 6 from release to ship, since a released job waits a round in Station 1's pile. Measured under literal CONWIP, output is W/6 up to 6 cards and then 1.0 per round. At capacity p below 1, raw time from start is 3/p + 2 (derived by hand, not yet measured). The test tab treats best case throughput as an upper bound on output, using the bottleneck rate p, and states which T0 it uses." Line 46 and item 42 change to match. `docs/rule_table.md` gains the W/6 result.

### [M2] [`egm-design`] "The app must match these figures"

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** The engine and the closed form equations are different models.
* ***Proposed Edit:*** replace "the app must match these figures" with: "The test tab has two checks. The equation check evaluates the course's equations and must match this table exactly. The simulation check runs the engine in a stated regime close to the equations (low success chance per round, no hand off wait, whole cards) and must agree within a tolerance set at the gate." Add a note that profits use unrounded rates, and name the columns "CONWIP profit" and "Push profit".

### [M3] [`egm-design`] The decision region may hold by construction

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** A valid risk to the go or no go. Whether it holds is a test result, so the gate should settle it.
* ***Proposed Edit:*** add to "How the claim can fail": "Before the sweeps, each expected result is classified as analytic (follows from arithmetic) or empirical (needs simulation). Only empirical results count. The recorded tests aim at loads near 100% and at tight caps, where queueing effects appear, and consider a standing backlog that makes the release rate matter." Add to the decision game: "Orders at or above plan is a starting point, which the gate may replace with this region." Add to E2b's evidence: "Above capacity, the result may be mostly arithmetic."

### [M4] [`egm-design`, `egm-style`] The problem statement overstates the evidence

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Line 243 already concedes the point.
* ***Proposed Edit:*** line 32 becomes: "The obvious version of the lesson is not supported as stated. In `probe/probe3.py`, one unchecked probe on one balanced line, CONWIP never beat releasing every order on arrival on customer wait. That result may follow from the model, since releasing earlier cannot make a job ship later when no cost is attached to floor WIP. It does show that a cap does not create capacity, and that it moves the queue off the floor. A cap that is too tight also produced a growing queue in that probe." Alternative B changes to match.

### [M5] [`egm-design`] The floor queue cost can manufacture the winner

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** A break even alone is still guaranteed to exist.
* ***Proposed Edit:*** in "The cost of a floor queue", add: "Outside waiting also carries a stated cost in the same units, since a crossover is otherwise guaranteed. The break even is checked against a named example for plausibility, and is reported as a condition, not as a discovery. The course's holding cost comes from a model with no customer queue, so using it here is an assumption the report must state." Replace the mechanism wording with a named term: "floor queue cost".

### [M6] [`egm-design`] The cap sizing insight conflicts with the course

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Hand arithmetic shows it, and the same table needs 16 cards.
* ***Proposed Edit:*** E6's insight and the managerial insight become: "Cards must cover rate times loop time at the very least, and real variability needs more. In the course's model, 0.8 per round needs 16 cards, not the 4 that raw loop time suggests. Size a cap from its throughput curve." Add a warning that the rate times loop formula holds only for deterministic traces.

### [M7] [`egm-design`] Release rules leave model decisions undefined

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** All three affect who wins.
* ***Proposed Edit:*** add to the gate checklist: "pacing of fixed rate release (even or random), the order rule for kanban, and whether finished stock is modeled. If it is not, say so as a condition of the claim, since leaving out stock favors push on customer wait." Add to Non Goals if stock stays out: "Make to stock. All jobs are made to order."

### [M8] [`egm-design`] No queue discipline

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Mechanical, and only one answer fits replay.
* ***Proposed Edit:*** in "Engine and method modules", add: "Queues are first in, first out, and the engine decides which job moves. Player move order is not part of a job's identity or the state hash, so it cannot change a result or raise a drift flag."

### [M9] [`egm-design`] Hand off delay is undefined

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** It can decide kanban comparisons.
* ***Proposed Edit:*** replace "Hand off delay" text with: "The hand off wait is an engine setting with two values. Literal is the wait the slide order creates, and is always used in hand play. None lets a job or card move on within the round, which removes the wait. Modules never see it. Experiment E6 reports both. The gate decides which value the decision game, baselines and other experiments use, and the on screen text explains the half speed once its cause is measured." Add it to the gate checklist.

### [M10] [`egm-design`, `egm-structural`, `egm-style`] The no go branch contradicts itself

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** This also resolves Stage 6's blocker.
* ***Proposed Edit:*** "No go" becomes: "The recorded single claim is dropped and the project takes the mapping path. A no go does not stop the project. The report records the mapping path's own outputs: the plants and metrics in the map, what would count as a clear region for each method, and at least one managerial insight it supports. Interface work starts once those are recorded, with the decision game, hand play and multiplayer unchanged. No interface work starts while neither a go nor this record exists." Line 44 gains "or, if none survives, a map of where each method wins". Line 155 and the checklist change to match. The Nov 13 rule stays.

### [M11] [`egm-design`] The score does not reward the decision

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** It undercuts discovery, and stays within the no ranking rule.
* ***Proposed Edit:*** line 78 and the decision game gain: "The reveal privately shows whether the decision met the objective, beside the prediction score. There is no ranking between groups. The reveal shows the shared seed result and an interval over many seeds, so one path cannot teach luck."

### [M12] [`egm-structural`] The gate checklist and markers do not match

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Mechanical.
* ***Proposed Edit:*** turn line 264 into a bulleted checklist, adding the two CONWIP baseline caps, the T0 and hand off choices, and the setting behind the 22.32 figure, pairing noise and first activity from item 7. Mark each as gate output where it appears. The Open Questions point to this list.

### [M13] [`egm-structural`, `egm-style`] Method inventory

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Also resolves M25 and Stage 6 findings 9 and 17.
* ***Proposed Edit:*** make the release rule table the one inventory, adding a "Hand play and guidance" column (yes for 1 card, 2 card, CONWIP and MRP), a "Built as" column, and a row for push that replans (inferred, batch only, only if an experiment needs it). Release on arrival is a push parameter, not a module. Replace "fifth method" everywhere with "plug in test".

## Proposed fixes: requirements and clarity

### [M14] [`egm-design`, `egm-structural`] Risks and Mitigations

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** The standard requires it, and the content mostly exists.
* ***Proposed Edit:*** add a "Risks and Mitigations" table after the Technical Plan, covering: no claim survives, Vercel pause during grading, a limit used up by forgotten tabs or a guessing script, Turso block, wrong model found late, private chat leak, agents misreading the project, the schedule, and a queue that cannot be counted. Each row has a mitigation and says if the owner has accepted the risk.

### [M15] [`egm-design`, `egm-structural`] Alternatives for the model and for hosting

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** The model alternative is real design content. Hosting is recorded without reopening Sagar's decision.
* ***Proposed Edit:*** add two alternatives. **Simulation model:** one engine with rounds against a separate batch model without turn effects, and against queueing equations as the primary model. One engine is chosen because hand play and experiments then cannot disagree, with the hand off setting removing the turn effect and the equations serving as a check. **Other free hosts and databases:** say plainly that Cloudflare and Supabase were not evaluated, and that Vercel and Turso were named by Sagar as the example stack.

### [M17] [`egm-structural`, `egm-style`] Solo and server calls

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** The absolute claim is false as worded.
* ***Proposed Edit:*** lines 22, 57, 272, 313 and 550 state: "Solo play makes no server calls, except to look up or save a server code. Numeric seeds, built in scenarios and share links need none." The status route is called only when a code or room needs the server.

### [M18] [`egm-style`] The server's role

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Overclaim.
* ***Proposed Edit:*** line 272 becomes: "The browser does all the simulation. The server stores who is in a group, the order of their actions, chat, codes, scenarios and saved results. Results can be recalculated from a seed, settings and actions, so live results need no storage. Saved results are copied by allow list."

### [M19] [`egm-design`] Free limit numbers

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** 25% per class, 4 sessions and a 50% cutoff do not fit together.
* ***Proposed Edit:*** cap at 2 full sessions a month, and limit a session to 90 minutes of polling instead of 3 hours. Add the reviewer's estimate, labeled unmeasured: 12 to 20 polls a second for 40 students. A stored counter of sessions cannot see polls, so the dashboard check stays required and starts daily once functions go live. The load test script has a manual guard, and its 10 minute result is reported as an extrapolation.

### [M23] [`egm-style`] Core terms

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Comprehension gaps are not contestable.
* ***Proposed Edit:*** add to the glossary at the top: session, group, room code (the group code), "rooms" (the feature), seat, gate, stage (schedule phase only), round (simulated time only), decision event, T0, W, SCV, loop, one sentence each for CONWIP and MRP and kanban. Use "method" and not "system", apart from slide quotes.

### [M24] [`egm-style`] Goals with no pass criterion

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** A requirement needs a test.
* ***Proposed Edit:*** "modern, fun game" is labeled the owner's preference, judged by Sagar. Readability: "At 375 pixels wide, on a real phone, a tester with numbers hidden is within 2 jobs of a queue of 12 or fewer, and always sees the count badge with numbers on." Performance: "30 frames per second with 40 visible jobs on a phone Sagar names at the Nov 12 spike. One experiment cell finishes within 30 seconds."

### [M25] Named subset

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Handled by M13.
* ***Proposed Edit:*** line 97 refers to the table's "Hand play and guidance" column.

### [M26] [`egm-style`, `egm-structural`, `egm-design`] Stale single file wording

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Stale after the one link decision.
* ***Proposed Edit:*** remove "and single file delivery" from Alternative J, and change "Vite with a single file plugin" to "Vite".

## Nits

***AI Suggestion:*** DECLINE, except these three, which are worth fixing:

* **Slide citation:** `docs/rule_table.md` line 44 changes from slide 51 to Week 04 slide 52, and the brief's slide 53 to slide 54.
* **Cron time:** state that the job runs on a UTC schedule set for 3 AM Central outside daylight time, and that expiry checks on read make an hour's drift harmless. Unverified until the hosting spike.
* **Outline:** Additional Resources and Future Improvements become H2 headings.

The rest are recorded in `critic_report.md` and stay open.
