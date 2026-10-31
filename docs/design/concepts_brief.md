# Concept Brief: Push and Pull Production Control Simulator

**Author:** Sagar Devaraju

**Date:** 2026-10-31

**What the words mean:** this is a production control teaching simulator. A "penny" is only the classroom's token for one job moving through a line, and a "plant" is the simulated three station line. The project has nothing to do with making coins or money.

## Current design

This section is the current plan and overrides anything below that disagrees with it. It adopts the second review's proposed changes, numbered PC 1 to PC 14 in [concepts_brief_review_2.md](concepts_brief_review_2.md), which holds the full detail. The earlier sections are kept as the record of how the plan got here.

**Scope.** Every decided feature ships: solo play, method modules, seeds, the decision game, the admin view, room codes, scenario codes, guidance, group chat, game art, nightly clearing and free hosting. Sagar is building with Claude and its agents, so the schedule runs the solo and multiplayer tracks side by side and targets everything for Nov 27. Agents speed up code. They do not replace the checks only Sagar can do: hand traces, defending the model, the paper test with classmates and real device tests.

**Where things run (PC 2, 3).**

* The browser runs the engine, and all comparisons are computed from seed, settings and decisions. Batch outcomes are never stored.
* The server is an ordered action log with membership checks. It does not load method modules. No database token reaches the browser.
* A transport interface has two versions: live polling, and a local fake that powers simulated groups, the admin demo, tests and the classroom fallback.
* Everything is served from one Vercel link, by Sagar's decision. There is no second host and no standalone file. This overrides PC 3 and accepts the risk in B4: a Vercel pause could take down the whole app, so the usage guard is required and rooms switch off at 50% of any limit.

**Free hosting (PC 4, 5).** Use polling and no WebSockets. One combined poll has a version check on one indexed row. Poll every 2 s on the group's active turn and every 5 s otherwise. Polling stops when a tab is hidden, after 10 minutes without input, or when a session ends, and a poll never writes. Sessions have limits, creating one needs a creator key, and a switch can turn rooms off. A 2 hour spike by Nov 12 measures CPU per call, which is the main unknown. If the server is lost, games continue locally and a class can finish from the seed.

**Plant and seeds (PC 6).** A plant is a seed plus settings. Random values are computed on demand with integer math, in separate streams for service, breakdowns and orders, and nothing is stored. A station succeeds when its value is below its capacity threshold. Claim "same machine luck at each station and round", not "same plant". Versions of the plant and rules are stored in every scenario and result.

**Method modules (PC 9).** Modules are plain objects following the contract in PC 9, with no rule language and no plugin loader. The engine owns round order, orders, plant values, metrics and the action log. Every shipped method runs in batch at any station count. Hand play and guidance are required only for a named subset, at exactly 3 stations. Build push and CONWIP first, then 1 card as the first real plug in test, then push that replans as the fifth method, then 2 card.

**Decision game (PC 7, 8).** A solo version comes first, with the player's result shown beside simulated groups, and the live round reuses that screen. It has its own menu of push with a rate or CONWIP with a cap. Commits are final and hidden until the reveal, each attempt uses a new seed and hidden capacity, and the score covers prediction accuracy only. Its objective, its cost for floor queues and its setup are fixed at the Nov 10 gate. If no setting avoids a single safe answer, the round narrows to the cost of tight caps, or to mapping where each system wins.

**Codes and access (PC 10, 11).**

* A scenario code starts a solo game, or lets an admin create a session. It never joins a group.
* A class code goes on the projector and lets a student start a group. A separate group code admits up to 3 players, so chat privacy can be tested.
* All digit entries are seeds and are handled locally. Generated codes use 32 characters with no 0, O, 1 or I, and always contain a letter.
* The admin link has a private token and the view has a projector mode with no chat or group codes.
* Tests call the API directly and expect refusal when one group reads another's board or chat.

**Data deletion (PC 11).** Every record has an expiry that is checked on every read, and the nightly job only reclaims rows. Polls do not count as activity. Unsaved data expires at the next 3 AM Central, with one more night for a session active in the last hour, which repeats only while real activity continues. This replaces the second review's 36 hour session life, which conflicted with Sagar's nightly clearing rule. "End session" deletes names and chat at once. Saved results use generated group labels and hold no names, chat or action log.

**Rooms and guidance (PC 11).** Guide by phases such as finish, pass card and start next, not single drags. A teammate can take a station idle for about 30 seconds, and the admin can reassign it. A rewind needs a second member's agreement and applies only before commit. The admin view shows each group's health, and a single validator checks scenarios everywhere and warns on overload without blocking it.

## Overview

The concept is worth keeping, but the central lesson should not be built as written.

The proposal is an app version of the professor's penny and card exercise, with the lesson that the main value of pull is protection against misjudged capacity, not lower WIP. All six reviewers in the first review reached the same four conclusions:

1. The direction of the lesson is real and already appears in the course (Quiz 3 notes, line 283).
2. The evidence offered for it leaves out a result that may reverse it. In the capacity test, push appears to ship about 13% more than CONWIP, and nothing in the probe charges CONWIP for the orders it does not serve.
3. The app mostly tells the lesson, because the user never makes a capacity decision that the plant can punish.
4. Room codes do not serve any grading criterion and should be cut.

Sagar decided to keep room codes, against the reviewers' recommendation in point 4. Solo play still runs with no server, and rooms are added after the graded parts work. The user sets a release rate or a card cap before knowing the plant's true capacity, then sees output, WIP and customer wait together. A short hand played stage with rewind keeps the link to the class exercise and solves the restart problem.

## Results added after the review

Objection 1 is confirmed. The earlier `probe2.py` run shows push at 0.718 and CONWIP at 0.637 in the p=.72 rows. `probe/probe3.py` then gave push and CONWIP the same steady order stream, and the original lesson did not survive. Each result is averaged over 200 replications of a 5,000 round run.

| Orders per round | True capacity | Push: floor CT, customer wait | CONWIP cap 7: floor CT, customer wait | CONWIP cap 12: floor CT, customer wait |
| --- | --- | --- | --- | --- |
| 0.60 | 0.80 | 6.9, 6.9 | 6.9, 6.9 | 6.9, 6.9 |
| 0.60 | 0.66 | 16.6, 16.6 | 12.2, 128.6 | 16.1, 18.7 |
| 0.72 | 0.76 | 17.0, 17.0 | 10.3, 155.8 | 15.4, 24.6 |
| 0.72 | 0.72 | 71.8, 71.8 | 11.0, 337.3 | 17.6, 166.8 |

* **Customer wait:** CONWIP was not clearly better than push in any tested row. It tied at best, in the rows where the cap did not bind.
* **Floor:** CONWIP keeps floor cycle time and WIP lower whenever the cap binds. Those jobs wait outside the line instead.
* **Tight caps:** a cap of 7 limits output to about 0.57 at capacity 0.66, so orders of 0.60 build a growing queue at a plant that push keeps stable. A cap of 12 removes most of that harm at nearly the same floor WIP.
* **Slack:** with enough spare capacity the three systems match, which speaks to the professor's question "When does Push = Pull?" (Week 04, slide 54).

The model still gives no reason to prefer a queue outside the line, so push wins on customer wait by construction unless floor WIP carries a cost or orders can change. These are one probe's results on one balanced line and are not independently checked. Slides 24 to 38 were read directly in the main session, but slide 30 card ownership and the slide 37 schedule remain unresolved.

## Requirements added by Sagar after the review

The second Goldfish review covered these. Where it changed them, "Current design" above takes priority.

**Methods plug in.** Each method is one module that declares its starting board, its cards, its legal moves and the correct end of each station's turn, plus the explanation for each rule. The engine, hand play, guidance, batch runs and rooms read only from that module. 2 card, 1 card, CONWIP and fixed rate push must all be built this way. Acceptance test: add a small fifth method with no change to the engine or interface.

**Guided multiplayer.** The first rounds of a game guide each player step by step at their own station. The admin sets the number of guided rounds, default 2. One round may not exercise every rule, so a rule's first appearance still gets a prompt after guidance ends.

**Multiplayer must teach the lesson, not only the rules.** After the guided rounds, each group commits to a rate or card cap for the same hidden capacity and predicts the result. The app runs each group's choice. Groups will choose differently, so the admin can compare the choices and outcomes side by side. This is where several groups add something a solo player cannot get.

**Admin view.** An admin creates a session, sets the method and guided rounds, and sees every group's board at an overall level. Definitions: a session holds many groups, and a group is one room of 1 to 3 players.

**Group chat.** Each group has a chat that only its members and the admin can read or post in.

**What these add**

* The server must enforce who can see what. Hiding a chat in the interface is not protection, since other students could still fetch it.
* The admin needs a private link or key that is not the join code.
* Chat text must be treated as plain text and never rendered as page code. Names and messages are student data, so delete them when a session ends and never ship them in an open source copy.
* Prof. Watson will probably grade alone, so an admin demo with simulated groups must show the admin view and chat without other people.

**Game look.** The app should look and feel like a modern, fun game, with custom art for pennies, cards, machines and the factory floor instead of plain shapes. Build the art as original SVG, or use assets whose license allows open source reuse, and record each asset's source and license. Numbers and rule feedback stay readable over the art, on a phone as well as a laptop. The course slides say "There is nothing to win" (slide 27), so any score must reward good predictions and understanding, never moving fastest.

**Seeds.** Every game has a seed, either entered or randomly generated. A random game still shows its seed so it can be replayed. The seed sets a table of outcomes by station and round, including breakdowns, drawn before play starts. Player decisions therefore cannot shift later outcomes, and every group and method with the same seed faces the same plant. The same seed, settings, engine version and player actions must give the same result, and the test tab checks this.

**Admin scenarios and codes.** The admin can build a scenario with specific settings: method, station capacities, breakdown times, order rate, card counts, guided rounds and seed. Saving it creates a 6 character code. Players type that code into the same box used to join a room, and the server works out which kind of code it is.

* A 6 character code is too short to hold the settings, so it is a lookup key on the server. Custom scenarios therefore need the server.
* Solo play with no server still works through built in scenarios and plain numeric seeds. A long share link holding the full settings covers custom scenarios when the server is down.
* The builder must flag any scenario at or above 100% utilization before it can be saved, and must reject negative or impossible values.
* The hidden capacity reaches the player's browser, so a determined student could find it. That is acceptable for a classroom exercise, and the app should not claim otherwise.

**Daily clearing.** Anything unsaved is deleted every night. To avoid cutting off an evening class, the job runs at 3 AM Central and skips any session active in the last hour. An expired code shows a clear "this code has expired" message.

* The admin can save scenarios and session results. Saved results keep group labels, decisions and outcomes only. Player names and chat are never saved.
* Nothing the professor needs for grading can live only in the database. The admin demo and built in scenarios ship inside the app.
* Some free hosting tiers pause idle projects, so check the chosen host. A paused server must not affect solo play.

**Free hosting guideline.** All hosting and serving must be free. Vercel with Turso is the example stack. Limits checked on 2026-10-31:

* Vercel Hobby: 1,000,000 function invocations, 4 hours of active CPU and 100 GB of data transfer are included. Most features pause for up to 30 days once a limit is exceeded. The plan is for non commercial, personal use. Cron jobs run at most once per day, and timing can vary by up to 59 minutes.
* Vercel WebSockets: current docs describe support, but each connection is tied to one function instance and closes at the function's maximum duration, so shared state needs outside storage. The Hobby limits for this were not confirmed.
* Turso free plan: 100 databases, 5 GB of storage, 500 million rows read and 10 million rows written per month. Databases are blocked once any single limit is exceeded.

Exhausting a free limit could take rooms down during grading, so the design needs a usage estimate and a cap. Solo play remains independent of both services.

## Analysis

### How far to trust this analysis

The analysis below was written before the results above. No reviewer could execute code.

* **Confirmed by reading the code:** there is no demand stream or order queue in either probe. The test sets utilization to exactly 1. T0 is 5 rounds under the 3, 2, 1 order. A one card station loop takes 2 rounds. `MRP_SCHED` sums to 25 jobs per 8 rounds. Random draws happen only when a station is busy. The outage table compares the 0.95 push line with 100.
* **Arithmetic or estimates:** the 13% output gap, the backlog growth, the customer wait figures and the scaling to hundreds of rounds. Treat these as predictions to test.
* **Not verified by these reviewers:** the reported results themselves, and everything about slides 24 to 38. They could not open the .pptx or the queueing workbook. The slides were later read in the main session, as noted above.

### Answers to the questions asked

| Question | Answer |
| --- | --- |
| Is the lesson real, or an artifact? | The direction is real. The 490 figure and the "same 8 units" result are largely products of the test. The 5% figure holds only for its settings. "Main value" is not established. |
| Is push treated fairly? | No, and the bias runs both ways. Smooth releases favor push. Never replanning and a margin exactly equal to the error count against it. Its higher output goes unreported. |
| Discovery or telling? | Mostly telling. Predicting and then watching a preset is a reveal. |
| Do multiplayer and the tutor serve the lesson? | Multiplayer does not. Rewind solves the reported pain at low cost. The first wrong move feature is a smaller, later addition. |
| Is a simpler alternative better? | Yes. See Alternatives Weighed. |
| Is the scope achievable by Nov 23 to 27? | The first review said yes after the cuts, but the cuts were reversed. Sagar's position is that it can be done with Claude and its agents. See the stages below. |

### Objections ranked by severity

#### Blockers

**1. The capacity test omits output and the queue outside the line.** (All six reviewers)

CONWIP holds 7 jobs, so a cycle time moving from 9.6 to 11 rounds means throughput falls from about 0.729 to about 0.636. Push releasing 0.72 should ship close to 0.72, about 13% more. If orders arrive at the planned 0.72, CONWIP's outside backlog grows about 0.084 per round. Over the second half of the 300,000 round run, its mean customer wait would be about 30,000 rounds, against about 490 for push. The headline would reverse.

The course states this boundary directly: orders can accumulate outside, customer time includes that wait, and the cap does not remove the overload (notes, line 287). The professor is likely to notice.

The model also has no reason to prefer a queue outside the line to one inside it, because WIP has no cost and orders cannot change. At least one such mechanism is required. Options are holding cost, obsolescence, or late choice of order mix.

*Required:* give every system the same order stream. Report throughput, floor WIP, floor cycle time, outside backlog and order to delivery time together. Show CONWIP both with its cap unchanged and with it reset.

**2. The 490 figure comes from a knife edge and the run length.** (All six reviewers)

Release rate 0.72 against capacity 0.72 is utilization of exactly 1 (`probe2.py`, lines 34 and 37). WIP then grows roughly with the square root of time and has no steady value, so 490 mostly reflects 300,000 rounds and one seed. At the app's hundreds of rounds, the estimate for push is 15 to 25 rounds against 11 for CONWIP. That is a noisy gap of about double, not 45 times. The app could not reproduce the number the deck would quote. The p=.76 row runs in the same loop but is not reported.

*Required:* sweep capacity error from about 20% below plan to 20% above. Use the app's own horizon, replications and intervals. Above capacity, report the growth rate instead of a level. Every deck number must be reproducible from a named setting in the app.

**3. The rules are not tied to the source exercise.** (Five reviewers as a blocker or major finding, zoom out as part of two major findings)

Slide 30 card ownership is inferred and slide 37 is unresolved. Read as a repeating plan, `MRP_SCHED` releases about 3.1 jobs per round against capacity 1, so that reading is probably wrong. The inferred 1 card start runs at half speed, which raises the question of whether the slide was misread. The `Push` class is named MRP but has no netting, lead time offset or replanning. A tutor built on this could tell a student that the professor's own rule is wrong.

*Required:* write a one page rule table with a slide citation for each rule, and mark inferences. Hand trace 8 rounds of each system. Ask Prof. Watson about slides 30 and 37. Call the current model "fixed rate push" unless slide 37 is implemented.

**4. The interaction has no decision connected to the lesson.** (All six: two as a blocker, four as major)

The lesson is about misjudged capacity, yet nothing makes the user misjudge anything. A preset labeled "capacity 10% below plan" gives the answer away. Moving cards teaches procedure over a few rounds, with little real choice and no capacity error, so the two stages do not connect. Instant correction also removes the mistake that could teach. This is the third grading criterion, so it ranks here even though four reviewers rated it major.

*Required:* the user commits to a rate or a cap, plus a numeric prediction, against a hidden capacity. The app reveals the truth and the user tries again on a new plant. The user should also be invited to make push win.

#### Major

**5. "The main value of pull" is a ranking the tests cannot support, and it may not surprise this professor.** (All six, two as a blocker)

The course example shows about 19% less WIP (14 against 17.32, notes, line 285). The probe's 5% comes from one balanced line of three stations, low variability (squared coefficient of variation 0.2) and perfectly smooth releases. The 5% cannot be confirmed from the code either: the reported pair implies about 2.8% at slightly different output. The parameter `p` also sets capacity and variability together, so a capacity test changes both. The robustness idea is already in the lecture, so restating it may not count as a surprise.

*Required:* separate capacity from variability. Sweep variability, line length, release pattern and an unbalanced line. State the claim with its conditions, name the course law it builds on, and say what is new.

**6. Decisive fairness tests are missing.** (All six)

None of these has been run:

* capacity above plan, where CONWIP should rise while push stays at 0.72
* a wrong WIP setting, which is what the course law actually compares with a wrong release rate
* a push planner with more margin, such as rate 0.65
* a push planner who replans every N rounds
* loss at one station instead of all three
* demand below plan, where overproduction would appear
* lumpy releases

Two of these may become the most useful experiments. How quickly must a planner react to match a cap? When does a badly set cap lose to push?

**7. The outage result is mostly arithmetic.** (All six, one as a blocker)

With p=1 and no spare capacity, any lost round is lost for good under every system. The table compares `Push(rate=.95)` with a baseline of 100, although its own baseline is about 95. It ships about 92 in the window and catches up by about round 260. The 2 card system is not in this test.

A retest with slack may show the opposite of "the same". The estimate at rate 0.72 and capacity 0.8 is that push clears the backlog in about 72 rounds, while CONWIP with cap 7 against 0.72 demand takes about 640. This could be a real surprise and it needs a run.

**8. The card placement result comes from round timing.** (All six)

By code trace, a one card loop at station 1 takes 2 rounds, because of the wait created by the 3, 2, 1 order. The doubling exists because hand off time equals processing time. With no hand off wait it should vanish. With 5 round processing, the gain falls to about 20%. The move is probably from raw to station 1, (3,1,2,1) to (2,2,2,1), which should be confirmed.

*Required:* teach it as kanban sizing: cards needed are at least rate times loop time. Add a hand off delay setting and report which results survive it.

**9. Correctness evidence is thin for the second grading criterion.** (All six)

Cycle time is always WIP divided by throughput, so Little's Law is an assumption here and not a check. It is also unreliable while WIP is growing. `penny_probe.py` still compares against W/3 while `probe2.py` changed to W/5. The T0 of 5 matches the code trace, but the deck has to justify it. `Push.check` only tests for non negative counts.

*Required, shown in a visible test tab:*

* job timestamps with measured cycle time
* conservation in every mode
* best case throughput, min(W/T0, 1)
* hand traces from the slides
* the course's five station numbers: CT = WIP + 4, and about 22.32 for push, which needs random releases to match the course's open push case

Code written by the same LLM is weak evidence on its own. Hand traces and course numbers are the independent checks.

**10. "Same plant" is not implemented, and short runs will be noisy.** (All six)

Systems sharing a seed still see different luck, because draws happen only when a station is busy. A 5% gap may flip sign between single runs of hundreds of rounds.

*Required:* pre draw outcomes by station and round, then use replications with intervals. Use a seedable generator in the browser.

**11. The four way comparison goes beyond the evidence.** (All six)

`TwoCard` has fixed counts, cannot be tuned, and never appears in a random or capacity test. The systems start from different token counts and different output levels.

*Required:* build the central experiment on fixed rate push against CONWIP first. Add others only if they teach something distinct. Compare on a throughput against WIP curve, or at equal output.

**12. Room codes do not serve the lesson.** (All six)

No grading criterion rewards them and the grader will most likely work alone. They add a server, state sync, reconnects, shared rewind rules and a service that must stay up if the project is reused (brief, line 89). "Last in the build order" still invites taking time from the deck. Shared screen play with station labels keeps team play, and a "show only my station" toggle captures the local information idea with no network.

*Decision:* Sagar kept room codes. The risks above become requirements: rooms send the same actions through the same engine, solo play never depends on the server, and a room has 1 to 3 players with the three machines divided among them.

**13. The correcting tutor as described is costly and adds a second rule engine.** (All six)

Identical pennies mean many move sequences give the same state, so "first wrong move" is poorly defined at the drag level. Letting wrong moves stand also forces the model to represent illegal states.

*Required:* one pure engine shared by hand play and batch runs. Store a seed and action log so rewind is replay. Use a "Check round" button that compares the end state with the canonical state, then names the first differing station in 3, 2, 1 order and cites the rule. Use fixed explanation text.

**14. The build order omits the deck.** (Three reviewers directly, the others through their schedule findings)

The deck has seven required parts and must stand alone (brief, lines 59 to 67). It needs dated gates and cut lines. The experiments may change the lesson, so the interface should not be fixed before they finish.

#### Nits

* Warm up rules differ between systems, and `probe2.py` mixes second half WIP with whole run throughput.
* The "unlimited raw" comment at `penny_probe.py` line 259 describes one circulating card, so printed totals are off by one.
* A single HTML file needs inlined libraries with no CDN. Web workers may not load from a local file, so test in Chrome and Safari, or run long sweeps in chunks. Host it as a static page and also submit the file.
* A growing push line will flatten other lines on a shared axis, so clip the axis or use separate charts.
* "One click" is stricter than the brief, which accepts instructions or a link (line 57). A static file meets both.
* Fix one WIP definition, and define each metric's boundary (line against order to delivery). Add one line explanations for CONWIP, 2 card and similar terms.

### Candidate lesson to test

This wording is a hypothesis, drawn from several reviewers, and the sweeps may reject it:

> A WIP cap does not create capacity. It moves the queue off the floor, to where it is visible and jobs are not yet committed, and it lets output follow true capacity without anyone knowing that capacity. You pay in lost output if the cap is too low and is not adjusted.

An intuitive picture is a restaurant host. Seating people only when a table opens does not cook food faster. It keeps the kitchen from drowning, and it moves the line to the door, where people can see it and the manager can act on it.

## Goals vs. Non-Goals

**Goals**

* Teach a bounded and defensible claim about push, pull and capacity error, including when pull loses.
* Show correctness with checks that do not depend on the code being right.
* Make the user commit to a decision before seeing the plant's true capacity.
* Run solo with no server function or database calls, from one Vercel link.
* Let 1 to 3 players join a room by code, with the three machines divided among them and any player able to propose a rewind.
* Add future methods as modules with no change to the engine or interface.
* Guide players through the first rounds, with the count set by the admin.
* Give the admin an overview of every group's board, and give each group a chat visible only to its members and the admin.
* Include an admin demo with simulated groups that one person can run.
* Use a seed for every game, so a standard simulation can be replayed exactly.
* Let the admin save custom scenarios behind a 6 character code that players can enter.
* Look and feel like a modern, fun game, with custom or properly licensed art.
* Clear unsaved data every night.
* Solve the restart problem with rewind.
* Finish a standalone deck whose numbers can all be reproduced in the app.

**Non goals**

* Rooms larger than 3 players. Larger classes split into teams of three.
* Calling fixed rate release MRP without implementing slide 37.
* Ranking every benefit of pull. The model has no quality or feedback effects.
* A full wrong move tutor across all four systems.
* Plant realism or real data.
* Using an LLM at runtime to generate explanations.

## Alternatives Weighed

| Option | For | Against | View |
| --- | --- | --- | --- |
| A. Proposal as written | Closest to class. Serves team play. | Leaves Objections 1 and 4 open. Needs a server and four validators. Risks the deck. | Rejected |
| B. "Guess the capacity" file: short hand play with rewind and "Check round", then a hidden capacity game, then a lab and test tab | Decision is tied to the lesson. No server. Keeps the class link. | The lesson must first survive the sweeps. Less direct class replication. | **Recommended by all six in similar forms** |
| C. Experiment workbench with no hand play | Least work. All effort goes to the lesson. | Loses the class link and does not solve the reported pain. | Fallback if the schedule slips |
| D. Stepper where the app makes the moves and the user predicts the next state | Lower cost than hand play. Rewind is included. | Less hands on. Less direct as a fix for team confusion. | Possible form of the first stage in B |
| E. Pass the laptop for groups | Team play with no network. | Not usable across rooms. | Adopt with B if group use matters |
| F. Option B plus live rooms, admin view, codes and chat | Serves class use and everything Sagar wants. The solo game stays intact underneath. | Needs a server, access control and data deletion. Largest build, and rooms depend on free limits. | **Chosen by Sagar** |
| G. WebSockets for live play | Lower delay. | Connections close at the function's maximum duration, and state still needs a database. Turn based play tolerates 2 to 3 seconds. | Rejected in favor of polling |

No reviewer proposed changing to a different course concept. All kept push and pull as the topic.

**Where reviewers differed**

* **Depth of hand play:** zoom out favors a stepper. Others favor one or two hand played systems with a check. Structural places it last, as the part the lesson can most survive without.
* **The Python probe:** implementation readiness would retire it after the port. Others would keep it as a cross check. Keeping it costs little, using golden traces on a shared table of pre drawn outcomes.
* **Severity of the outage result:** codebase details rated it a blocker. The other five rated it major. It is ranked major here because it is not the central lesson. It should not be quoted until retested.

## Key Decisions & Staging for Next Steps

**Decisions for Sagar**

1. Decided: keep room codes in this submission.
2. Choose the first stage: hand play with "Check round", or the app driven stepper. This can wait until the Nov 10 gate.
3. Agree the gate rule below: if the sweeps do not support the lesson, the lesson changes, not the test.

**Questions settled by Sagar** (these replace the questions planned for Prof. Watson)

1. Slide 30 card ownership: researched and recorded in [rule_table.md](rule_table.md). A station owns the cards on its job in process and on its finished jobs in the next inbound pile. Cards by loop are raw 3, Station 1 has 1, Station 2 has 2, Station 3 has 1. The raw loop is inferred.
2. Slide 37 release schedule: best reading is one release amount per round for 8 rounds, then none. The overload against capacity is treated as the point of the exercise.
3. Updates: the project is due Dec 7, links are allowed and can change. The Nov 27 target stands, and the link can keep improving until Dec 7.
4. School privacy rules: not applicable. Nightly clearing and the deletion rules stay because Sagar asked for them.

**Correction from the literal rule trace (`probe/slide_rules.py`):** with the slides' step order, 1 card and 2 card settle at 0.5 per round and CONWIP with 7 cards at 1.0. Moving one card does not double output, so that earlier result is withdrawn. 1 card reaches 1.0 with 2 cards at each station. The batch model needs a hand off delay setting to show how much of this comes from the game's turn order.

**Stages.** Two tracks run side by side after the gate. Nov 27 is the target and Dec 7 is the backstop. No interface or server feature work starts before the Nov 10 gate, so a lesson change cannot strand finished work.

| By | Solo and lesson track | Multiplayer track | Exit check |
| --- | --- | --- | --- |
| Done | Rerun with a shared order stream | | Objection 1 confirmed by `probe/probe3.py` |
| Nov 4 | Rule table, hand traces, questions sent. One page specs for the plant, module contract and data model. Git repository started | | Every rule cites a slide or is marked inferred. Sagar has done the hand traces himself |
| Nov 10 | Corrected model and sweeps, with the gate outputs in PC 7 | | **Go or no go: lesson, plant and decision round frozen from results** |
| Nov 12 | Paper decision round with 3 classmates | 2 hour hosting spike | Reactions recorded. CPU per call measured |
| Nov 15 | Engine, plant function, push and CONWIP, demand queue, test tab, experiment screen, deployed link | Action log, codes, tokens, expiry, clearing, polling limits, off switch | Oracle checks pass. Replay hashes match in Chrome and Safari. Two devices stay in sync. Direct API refusals pass |
| Nov 18 | Solo decision game, comparison screen, simulated groups, admin demo, share link, validator, 1 card plug in test | Live decision round, admin comparison and summary overview | A new user commits, predicts, sees the reveal and retries with the network off. Two groups commit, reveal and compare |
| Nov 21 | Hand play with rewind and "Check round", tutorial guidance, first art pass | Scenario builder and codes, synced hand play, live guidance, leave and rejoin rules, admin boards | Hand traces pass. Numbers readable on a phone. A saved code survives clearing. Two groups finish a guided game, and a dropped player does not stall it |
| Nov 24 | Deck complete, final art | Group chat, 10 minute load test | A classmate explains the lesson from the link and deck alone, with server functions blocked. Direct chat refusal passes. Measured usage recorded |
| Nov 27 | Freeze and submit | | Final link check |
| Dec 7 | Backstop only, for anything that failed a check | | Deadline, 4 PM |

**If a stage slips:** the cut lines in PC 12 apply, and these rules hold:

* The solo track never waits on the multiplayer track, and the deck never waits on multiplayer.
* Sweeps unfinished on Nov 13 stop all interface work until the lesson is settled.
* Slip multiplayer in this order, first to slip first: art beyond the first pass, chat extras, the builder screen, board detail in the admin view, synced hand play.
* Never ship a chat that failed its access test.
* Seeds, the test tab, the demand queue, the solo decision game and the deck are never cut.

**If the lesson fails at the gate:** the project still has a sound question, because the brief asks when a pull system outperforms a push system (line 24). The experiments would then map where each system wins.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| Design | Completed |
| Codebase details | Completed |
| Zoom out | Completed |
| Comprehension | Completed |
| Implementation readiness | Completed |
| Structural | Completed |

All six reviewers completed on the first attempt and none needed a retry. None could read the slides or run the probes.

A second review by the same six lenses covered the requirements Sagar added, with all six completing on the first attempt. Its hours, request, row and CPU figures are estimates. Hosting facts still to confirm are the pause scope, the limit period, how active CPU is counted, how scanned rows and index writes are counted, backup retention, the cron time zone and how a Turso block clears.
