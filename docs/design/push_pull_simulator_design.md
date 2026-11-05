# Push and Pull Production Control Simulator

*   **Author:** Sagar Devaraju
*   **Status:** In Review, Stage 9 findings resolved, gate outputs folded in at item 46
*   **Date:** 2026-10-31

--------------------------------------------------------------------------------

## Overview

This project is a teaching simulator of production control methods, for the Operations Excellence final project. It turns Prof. Watson's Week 2 classroom exercise into a browser game. The exercise uses coins and paper cards as stand ins for jobs and work authorizations.

**Read this first: what the words mean**

*   **Job:** one unit of work moving through a production line. The classroom exercise represented a job with a penny. The product is not about coins, money or minting. No part of this project makes, counts or models currency.
*   **Penny:** only the classroom's name for a job token. Use "job" in code, schemas and interface text. Use "penny" only when citing the slides.
*   **Plant:** the simulated production line and its random machine behavior for one game, set by a seed and settings. Hand play always has three stations, and batch experiments may use other line lengths. It makes no particular product.
*   **Station:** one machine in the line. It works on one job at a time.
*   **Card:** a work authorization token that limits work in process.
*   **Method:** a set of rules for releasing and moving jobs. "Operations Model and Lesson" lists them all. Use "method", and keep "system" only inside slide quotes.
*   **Kanban:** each station has its own cards, and a job moves on only when the next station's card allows it. 1 card uses one card type and 2 card uses separate production and move cards.
*   **CONWIP:** one set of cards covers the whole line, so total work in process stays constant, and a finished job frees a card at the front.
*   **MRP:** jobs are released by a schedule fixed in advance, with no cards.
*   **Round:** one unit of simulated time, in which each station acts once, in the order 3, 2, 1. A "decision event" is the separate moment when a player or group commits to a setting.
*   **Session, group, seat:** an admin runs one session for a class. A session holds many groups of 1 to 3 players, and a seat is one player's set of stations. "Rooms" names the multiplayer feature as a whole.
*   **Gate:** the recorded test of the original claim, run on 2026-10-31. It came back no go, so the lesson now follows the mapping path in "Operations Model and Lesson". **Stage** means a phase of the schedule, listed under "Stages, exit checks and cut rules".
*   **T0, W, SCV, loop:** T0 is raw process time, the time a job takes with no waiting. W is work in process, or the card count under CONWIP. SCV is squared coefficient of variation, a measure of variability. A loop is the path one kanban card travels before it can be used again.

A user learns the rules by playing CONWIP by hand, can also play 2 card kanban, 1 card kanban and MRP, and watches a short run of push. The user then commits to a release rate or card cap for a plant whose true capacity is hidden, predicts the result, compares it with other choices on the same machine luck, and sees what the same size mistake costs with a rate and with a cap. One person can do all of this alone, with no login and no server calls apart from looking up or saving a server code. Everything is served from one Vercel link. A class can also play in groups of 1 to 3 through class and group codes, with an admin who sets up the session, sees every group, and shares a private chat with each group.

**The goal is a fun, interactive game that builds intuition and teamwork.** A player should learn by doing and by arguing about a decision with teammates, not by reading a lesson. The project is graded mainly on whether the operations lesson is important and whether the model is correct, so the game serves that lesson and never replaces it.

## The Problem

**The class exercise is hard to recover from.** Students move physical coins and cards to represent jobs and authorizations. When a team gets confused about where it went wrong, it has to start again from scratch. There is no record of what happened and nothing to point at the first mistake.

**The exercise can only show a few rounds.** A team can play a handful of rounds of each system, once, on a good day for the plant. It cannot compare the systems on the same luck, run hundreds of rounds, or try a different card count without resetting the table. So the question that matters most to a manager is hard to answer by hand: when does each system win, and what does it cost?

**The obvious version of the lesson is not supported as stated.** Early tests suggested that pull protects a plant against misjudged capacity. In `probe/probe3.py`, one unchecked probe on one balanced line, CONWIP never beat releasing every order on arrival on customer wait. That result may follow from the model, since releasing earlier cannot make a job ship later when no cost is attached to floor WIP. It does show that a cap does not create capacity and that it moves the queue off the floor. A cap that was too tight also produced a growing queue in that probe. The recorded gate tests then ruled out the next version as well: RT2 failed, with the cap holding 0.76 to 2.04 of push's floor WIP, at different outputs. A comparison at equal output, made after seeing the data and so exploratory, found the cap holding 1% to 7% less literal and 8% to 11% less none from output 0.62 up, far from the 30% the claim needed. This product must let a user discover the real tradeoff by making a decision with real consequences, not by reading it.

**The solution** has three parts that share one engine:

1.  Hand play with rewind and checking, which removes the restart problem.
2.  A decision game and experiments, which carry the operations lesson.
3.  Group play with an admin, which lets a class run it together.

## Goals

**Fun, intuition and teamwork**

*   Each decision is a game moment: the player or group commits, predicts, and then watches the reveal say how far the plan was off and whether they were right.
*   Intuition is tested before any formula is shown. A player forms a prediction first, and the numbers and laws explain the result afterward.
*   In a group, teammates depend on each other: each station's work reaches the next player, and the group makes one shared prediction and decision, with chat to argue it out. A prompt asks each group to agree on why before it commits.
*   Fun is judged by Sagar. It never overrides model correctness or readability.

**Operations lesson and model (graded first)**

*   Teach one lesson about push, pull and capacity error, with the conditions where pull loses: buy a cap for its guard rail, not its WIP saving. It stays labeled exploratory until its recorded tests in `docs/guard_rail_tests.md` pass. The map of where each method wins stands behind it.
*   Every rule in the app cites a slide or is marked as inferred, as recorded in `docs/rule_table.md`.
*   The app has a visible test tab. It shows conservation of jobs and cards, throughput against its upper bound, min(W/T0, p), where p is the bottleneck rate, hand traces from the slides, Little's Law using measured job times, and replay checks.
*   Every number in the deck can be reproduced from a named setting in the app.

**Discovery**

*   A user commits to a release rate or card cap, and predicts the result, before the plan's error is revealed.
*   A user can retry with a new plan figure and can see where their choice beats, ties or loses to baselines on output, floor WIP and customer wait, and what the same size mistake costs on each lever.

**Solo play and grading**

*   Everything is served from one Vercel link, with no second host and no standalone file.
*   All solo features, including the test tab and an admin demo with simulated groups, make no server function or database calls, so they keep working if rooms are switched off or the database fails. The one exception is looking up or saving a server code. Numeric seeds, built in scenarios and share links need no server.
*   A team stuck in hand play can rewind any round and press "Check round", which names the first station that is off and cites the rule.

**Group play**

*   1 to 3 players share a room, with the three machines divided among them. One player controls all three.
*   The admin sets the number of guided rounds, default 2, and guidance walks each player through each step at their own station.
*   The admin sees every group's board at an overview level and compares group decisions after a reveal.
*   Each group has a chat that only its members and the admin can read. Direct API tests confirm one group cannot read another's board or chat.

**Reproducibility and control**

*   Every game has a seed, entered or random, and a random game still shows its seed after any commit is revealed. The same seed, settings, versions and actions give the same result in Chrome, Safari and on a phone.
*   The admin can build a scenario with specific settings and save it under a 6 character code that players enter in the same code box.

**Extensibility**

*   A method is one module following a fixed contract. Adding a method needs only the new module, its fixtures, one line in the method list and a rule table row. `oneCard.ts` is the test of this.

**Look and feel**

*   The look of a modern, fun game is Sagar's preference, and he judges it. It uses custom or licensed art for job tokens, cards, machines and the factory floor. At 375 pixels wide on a real phone, a tester with numbers hidden is within 2 jobs on a queue of 12 or fewer, and always sees the count badge with numbers on.
*   Scores reward prediction accuracy and never speed: 100 minus the mean absolute percent error across predicted quantities, floored at 0. Floor WIP counts only when the floor settled, and otherwise the player is scored only on whether it settles or keeps growing. The reveal privately shows whether the decision met the objective, with no ranking between groups.

**Cost and data**

*   All hosting and serving is free. Vercel and Turso are the example stack. One class of 40 students, in one session of up to 90 minutes, stays under 25% of any free limit, measured by a load test.
*   Unsaved data is cleared every night, and "End session" deletes names and chat at once. Saved results hold no names, chat or action log.

**Delivery**

*   Everything is finished by Nov 27, and the link can keep improving until the Dec 7 deadline at 4 PM. A standalone deck covers all seven parts the assignment requires.
*   Source code lives in the private repository `github.com/sagardevaraju/ops-simulator`, with course material left out. Prof. Watson gets access, or it is made public, before submission.

## Non-Goals

*   Rooms larger than 3 players. A larger class splits into groups of up to 3.
*   Anything about coins, minting or money. The classroom's pennies are only job tokens.
*   Plant realism or real factory data. This is a teaching model of a three station line, with batch experiments at other line lengths.
*   Ranking every benefit of pull. The model has no quality or learning effects.
*   Implementing full MRP netting, lead time offsets or replanning. The MRP mode follows slide 37 only, and a fixed release rate is called "fixed rate push".
*   A tutor that judges every individual drag. Guidance and checking work by phases of a station's turn.
*   Hand play and guidance for every method. The release rule table lists which methods get them, at exactly 3 stations. Every method marked for batch runs at any line length.
*   WebSockets, accounts, or a login system in this submission. Students join with a nickname and a class code, and student ID numbers are not collected.
*   Make to stock. The gate did not add it, so all jobs are made to order, and that is a condition of any claim.
*   Using an LLM while the app runs, for example to write explanations.
*   Stopping a determined student from finding hidden capacity in their browser.
*   A permanent hosted service. The project documents how someone can deploy their own copy.

## Open Questions

*   **The lesson and its model**: the gate is closed with a no go. Two things remain open: Sagar's approval of `docs/guard_rail_tests.md`, and the decision game values marked open or proposed in "Operations Model and Lesson".
*   **Why kanban runs at half speed at slide card counts**: largely settled for capacity 1 with no randomness. Under literal rules, Stations 1, 2 and 3 each need at least 2 cards in 1 card, because of two separate reasons: the turn order 3, 2, 1 holds up Stations 1 and 2, and Station 3 starts before it frees its card. The raw loop needs only 1. The gate's E6 sweep ran with randomness, and the mapping outputs did not analyze it, so random behavior is still untested.
*   **Decided by Sagar:** hand play allows free moves, CONWIP is the required hand play step, there is no stepper, and any member can rewind or commit. The options he weighed are in `docs/reviews/goldfish_review_report_stage9.md`.
*   **Capacity and variability**: the recorded tests hold the plant fixed and move the planner's figure. The decision game's form is Sagar's call, listed under "Gate outputs required before Stage 3".
*   **First activity**: hand play of CONWIP with "Check round", with the other three methods optional.
*   **Hosting facts to confirm**: pause scope and period of Vercel limits, CPU per call, how Turso counts scanned rows and index writes, how a Turso block clears, and whether database backups keep deleted data.
*   **Terms for reuse**: whether Vercel Hobby's non commercial, personal use terms cover Prof. Watson reusing a hosted copy.
*   **Deck format**: PowerPoint or another slide format, chosen before the deck starts.

## Critical User Journeys (CUJs)

### CUJ 1: The grader explores alone

*   **Given**: Prof. Watson has the Vercel link and the deck, with no other people available.
*   **When**: He plays a short guided game, commits to a rate or a cap on a hidden capacity plant, predicts the result, sees the reveal and the guard rail panel, retries with a new plan figure, opens the test tab and opens the admin demo.
*   **Then**: He reaches the lesson and sees the correctness checks and a simulated class, with no server functions needed. Numbers he recreates match the deck.

### CUJ 2: A stuck team recovers

*   **Given**: A player is partway through a hand played game and the board looks wrong.
*   **When**: The player presses "Check round", then rewinds to the named point.
*   **Then**: The app names the first station that is off and the rule involved. Play continues from there with no restart. In a room, any member can rewind, with a visible notice to teammates, and not after a decision is committed. A group of one acts alone.

### CUJ 3: A class plays in groups

*   **Given**: An admin has created a session from a scenario and projected the class code, in projector mode with no chats or group codes showing.
*   **When**: Students enter the class code, start or join groups through a group code, play the guided rounds, and commit to a decision as a group.
*   **Then**: Each player sees guidance for their own station. Choices stay hidden until the admin reveals them all at once. The class then sees each group's result against baselines on the same seed, with no winner ranking.

### CUJ 4: The admin runs a standard simulation

*   **Given**: The admin wants every group to face the same breakdowns.
*   **When**: The admin builds a scenario with chosen settings and seed, saves it, and creates a session from it, or shares its 6 character code for solo play. Groups join that session through its class code. Later, the admin checks the overview and reads or posts in a group's chat.
*   **Then**: Every group in the session, and every solo player entering the code, gets the same settings. A saved scenario survives nightly clearing. The overview shows each group's round, WIP, shipped count, last activity and a stuck flag, with a click through to the board.

### CUJ 5: Rooms fail during class

*   **Given**: A free limit is hit or the server cannot be reached during a session.
*   **When**: Polling fails three times.
*   **Then**: Players see that rooms are unavailable and that their game is safe on their device. They can continue locally and copy a replay link. The admin can type group decisions into the local comparison screen and finish the round from the scenario's `decisionSeed` or a typed seed, and the screen says this is not the session's hidden seed.

### CUJ 6: A developer adds a new method

This is checked by the contract test in the Verification Plan, not by a browser.

*   **Given**: The project is reused later and someone wants to add a method such as drum buffer rope.
*   **When**: They write one module following the contract and add its fixtures.
*   **Then**: The shared test suite runs on it, it appears in batch experiments, and no engine or interface code changes beyond one line in the method list. Hand play and guidance appear only if the module declares support for them.

--------------------------------------------------------------------------------

## Operations Model and Lesson

This is the graded core of the project, so it comes before the software. The recorded gate came back no go on 2026-10-31, and the project is on the mapping path. This section holds the gate's outputs, copied from `docs/gate_report.md` ("Results") and `docs/mapping_outputs.md`. Those two files stay the record, and if this section disagrees with them, they win.

Labels used below. **Arithmetic** follows from the rules, is taught, and is not evidence (A1 to A10 in the report). **Measured** is a number from a recorded sweep. **Exploratory** is a pattern found after looking at that data, which is not a confirmed claim.

### The lesson and the course laws it builds on

The project builds on two laws from the course (Week 06 deck):

*   **CONWIP Efficiency (slide 47):** for a given level of throughput, a push system has more average WIP than an equivalent CONWIP system, and so longer average cycle time.
*   **CONWIP Robustness (slide 49):** a CONWIP system is more robust to errors in WIP level than a pure push system is to errors in release rate.

**The lesson, chosen by Sagar: buy a cap for its guard rail, not its WIP saving, around output 0.75 and when orders exceed capacity. It is exploratory until its own recorded tests pass.** Think of a road and how cars get onto it. Push is a ramp meter, and CONWIP is a garage with a fixed number of passes. Both drive the same road, so at the same flow you see about the same number of cars. The difference is what a mistake costs. Set the light too fast and cars pile up without limit. Hand out too many passes and you have exactly that many extra cars.

*   **Measured, pattern exploratory and post hoc:** at equal output a cap holds less floor WIP than evenly paced push, by 1% to 7% literal and 8% to 11% none from output 0.62 up, under one card. The "5% to 10%" in `docs/mapping_outputs.md` is a summary written after seeing the data. A whole card can erase it.
*   **Measured on the cap side, arithmetic on the push side:** near output 0.75 under literal, a 20% error in cards moves output by minus 2.8% (cap 8) or plus 1.5% (cap 12), and floor WIP equals the cap. A rate 20% low ships about 20% less (A9). A rate 20% high grows the floor about 0.10 jobs a round (A2).
*   **The surprise:** how flat the measured cap side is. Most of the push side is arithmetic, and the deck says so.

**Tests of this lesson, drafted and not run:** `docs/guard_rail_tests.md`, waiting for an approval line, which may be Sagar's or the assumed form under his instruction of 2026-10-31. Test A compares an error in cards with an error in rate no larger than it, at two stated references, and a pass at the first reads "replicated on a new seed". Test B has two sentences: "not a WIP saving", decided by a lower bound of 0.90, and "same curve", decided by an upper bound of 1.00. It fills the output range the gate left empty. Test A is not independent of Test B, since its high side is one curve walked with different step lengths. They use a new seed, because a claim chosen after looking at data needs its own test. That file lists what the deck may say on each outcome. Until then the app and deck say "exploratory".

**Arithmetic, taught and not counted:** a cap does not create capacity, and it moves the queue off the floor. A rate above capacity grows the floor by subtraction. With a backlog, a cap's floor WIP equals the cap. Below capacity, push ships at its rate.

**What the gate ruled out.** The recorded claim was that a cap sized from the planner's figure ships as much as push at plan and holds at most 70% of its floor WIP. Under the recorded rule it failed:

| Test | Result, literal and none | Needed | Met? |
| --- | --- | --- | --- |
| RT1 backlog growth at u 0.95 | 0.0101 and 0.0156 | At most 0.005 | No |
| RT2 floor WIP, cap over push, at e 5%, 10%, 20% | 0.782, 1.192, 1.687 and 0.760, 1.291, 2.036 | At most 0.70 | No |
| RT2 output, cap over push, at e 5% | 0.985 and 0.988 | At least 1.00 | No |
| RT3 customer wait, cap over arrival, at u 0.90 | 1.091 and 1.093 | At least 1.10 | Straddles, so no. The rerun was not used |
| RT4 missed capacity recovered, at e 10% and 20% | 0.314, 0.626 and 0.347, 0.644 | At least 0.75 | No |

The figures 0.78, 1.19 and 1.69 are not evidence for either method, because they compare different outputs. So these sentences may not be stated anywhere: a cap saves 30% of floor WIP, a cap finds capacity the planner missed, and a cap makes the customer wait at least 10% longer. RT6 was met, so push at plan and release on arrival stayed separate baselines at u 1.00.

### Units and the line

*   All times are in rounds, and all rates are jobs per round.
*   Hand play uses three stations acting in the order 3, 2, 1. Batch experiments may use other line lengths.
*   Capacity is the long run jobs per round a station can finish, including downtime.
*   With three stations at capacity 1, a job takes 5 rounds from start to ship under the literal turn order, and 6 from release to ship, since a released job waits a round in Station 1's pile. Literal CONWIP output is W/6 up to 6 cards, then 1.0 per round. Under None, output is W/3 up to 3 cards, which matches the textbook best case for three stations. Both come from `probe/round_contract.py`. At capacity p below 1, literal raw time from release is 3/p + 3 and None is 3/p, both measured in `probe/test_gate_model.py`, and literal from start is 3/p + 2. The test tab treats best case throughput as an upper bound on output, using the bottleneck rate p, and states which T0 it uses.

### Metrics and their boundaries

| Metric | Starts | Ends | Notes |
| --- | --- | --- | --- |
| Throughput | n/a | n/a | Jobs shipped per round, measured after a stated warm up |
| Floor WIP | Job released to the line | Job shipped | Includes Station 1's inbound pile, since a released job holds a card there |
| Outside backlog | Order arrives | Job released | Not floor WIP |
| Floor cycle time | Job released | Job shipped | Measured from job timestamps |
| Customer wait | Order arrives | Job shipped | Measured from timestamps. Unfinished orders and their ages are reported separately, so a growing queue is not hidden |
| Load | n/a | n/a | Order rate divided by the lowest station capacity, called utilization in the slides. Flagged at or above 100%. A binding cap can create overload below 100%, so a backlog that keeps growing is also flagged |
| Floor queue cost | n/a | n/a | Used only in experiment E4, see "The cost of a floor queue" |

Little's Law (WIP = throughput x cycle time) is a check against measured job times, and it is not used to calculate them. When a queue is growing, the app reports the growth rate and not a steady value.

### Release rule by method

This table is the one list of methods. Fixed rate push and CONWIP carry the decision game.

| Method | When a job is released | What the user controls | Source | Built as | Batch comparisons | Hand play and guidance |
| --- | --- | --- | --- | --- | --- | --- |
| Fixed rate push | At the planned rate. In the course's test, work is always available. With an order stream, only if an order is waiting (inferred), so a rate can flood the floor only when orders also exceed true capacity | Release rate | Week 04, slide 52: control release rate, observe WIP | Module | Yes | No |
| Release on arrival | As soon as an order arrives | Nothing, used as a baseline | Inferred, from `probe/probe3.py` | A setting of fixed rate push | Baseline | No |
| CONWIP | When a card is free and, with an order stream, an order is waiting (inferred) | Card count | Class 02, slides 33 and 34. Week 04, slide 52: control WIP, observe throughput | Module | Yes | Yes |
| 1 card kanban | When Station 1 has a free card and stock. With an order stream, at most the orders waiting (inferred) | Cards per loop | Class 02, slides 30 and 31 | Module | E6 only. The gate's map did not sweep it | Yes |
| 2 card kanban | When Station 1 has a free move card. With an order stream, at most the orders waiting (inferred) | Cards per loop | Class 02, slides 26 to 28 | Module | E6 only. The gate's map did not sweep it | Yes |
| MRP | By the 8 round schedule on slide 37 | Nothing | Class 02, slides 36 and 37. Reading inferred in `docs/rule_table.md` | Module | No, since it stops after 8 rounds | Yes |
| Push that replans | The release rate is reset every N rounds after the warm up, to the last measured output (inferred) | Replan interval | Inferred | Gate sweep only, see Future Improvements | Gate only | No |

### Decision game

A player cannot discover a guard rail from one result. The rail only shows when the same mistake is seen with and without it. So the game commits the player against a hidden plan error, reveals the result, asks the player to predict what 20% off would cost on each lever, lets them rerun the same plant with the other lever, and only then shows the panel. Commit, predict, reveal, retry, baselines and group play are otherwise unchanged.

**Values for item 23, assumed under Sagar's instruction of 2026-10-31, as relayed by the coordinating agent. He has not decided them.** Numbers are measured unless a line says otherwise.

*   **Plant and hidden value, the plan form:** the plant stays the base plant, 0.80 jobs a round, SCV 0.20. Each attempt draws the planner's error e uniformly within plus or minus 20% (the range of E2b), and the plan figure is 0.80 / (1 + e). Every recorded and proposed test runs on this form, so the game shows the plant the evidence is about. The screen shows rates as a share of plan and never true capacity in jobs a round, so a retry does not reveal that the plant never moves. A determined student can still work it out, which the Non-Goals accept.
*   **Menu:** push with a release rate, as a share of plan from 0.60 to 1.20 (a proposal the record does not set), or CONWIP with 1 to 20 cards, the range of E3.
*   **What the user is told:** the plan figure, shown as 100%, that it may be up to 20% off in either direction, steady orders at 1.1 times plan, and the raw time at the plan figure. At 1.0 times plan a rate at plan is the same as release on arrival, and the baselines would have to merge.
*   **What the user predicts:** output, then whether the floor settles or keeps growing, then floor WIP only if they said it settles. Output is scored by percent error. The settle question scores 100 or 0. Floor WIP is scored by percent error only when the floor did settle, so the score never rewards guessing the run length. **The game's settle rule:** at the game's 5,000 rounds, the floor settles when the upper end of its growth interval over the 200 replications is at most 0.005 jobs a round, RT1's bound, stored as `decision.settleGrowthMax`. Test B's rule is stricter (40,000 rounds against 20,000, and 0.001), because it decides a claim. So a floor near capacity can settle by the game's rule and not by Test B's, and its level at 5,000 rounds reads low. The reveal says so for rates within 5% of capacity. On each lever one quantity is arithmetic (a cap's floor WIP under a backlog, a rate's output below capacity), so neither lever gets free points that the other lacks, and the reveal says which was which. Customer wait is shown and not predicted.
*   **Objective:** floor WIP at most 12, output at least 90% of the ceiling (the smaller of orders and true capacity), and, where orders are below true capacity, an outside backlog growing by at most 0.005 jobs a round, which is RT1's bound. **Why it changed.** The earlier objective (15 jobs and 90%) let literal caps 8 to 15 meet it in every row, so a cap could not fail. Under the plan form a cap's result does not depend on the hidden error while a backlog stands: its floor equals the cap and its output is one point on the measured curve. So a cap can only fail by its own count, or where capacity exceeds orders. The third clause makes those rows count. `decision.objective` in `docs/data_model.md` changes to match, assumed.
*   **What a cap at the limit can and cannot do.** Under any objective made of a floor limit and an output bar, the cap equal to the limit is the best cap, by arithmetic, since its floor is the limit and more cards ship more. So the choice is real on a first play, in the free rerun, and between levers, and the reveal teaches why. A repeat player can learn "12". Making repeat play harder would need cells the record does not have.
*   **Customer wait is not in the objective.** In 41 of the 45 literal cells at this load the backlog or the floor grows faster than RT1's bound of 0.005 a round (42 by the model's own growth flag), so wait there depends on the run length.
*   **Baselines always drawn:** push at the plan rate, release on arrival, and caps 7 and 12, the only caps swept across every error. Push at plan and arrival differ at this load, with floor WIP ratios from 0.08 to 0.68 across the nine errors, from means. RT6's interval exists only at u 1.00.
*   **Horizon and the rest:** steady orders, even pacing, 5,000 rounds, warm up 1,000, 200 replications for the interval, hand off literal. The reveal's time budget is due by Nov 15 and may lower the replications.

**The objective on the measured grid.** Literal, from the steady SCV E2b sweep, orders at 1.1 times plan. A cell shows output over the ceiling, then floor WIP. "Grows" means the floor keeps growing, and "backlog grows" means the third clause fails. The planner sized cap is W0 plus 4 from the plan figure at these orders: 10 cards when e is 0 or above and 11 below. **Its line is flat by arithmetic, with one measured point:** floor WIP equals the cap, and output is the recorded standing backlog value, 0.7501 for cap 10 and 0.7566 for cap 11. Where orders fall below capacity it was not swept.

| Planner's error e | Ceiling | Planner sized cap | Push at plan | Push at 0.9 of plan | Release on arrival | Cap 7 | Cap 12 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Minus 20% | 0.800 | **0.95, 11** | 0.99, grows | 0.99, grows | 0.99, grows | 0.89, 7 | **0.95, 12** |
| Minus 15% | 0.800 | **0.95, 11** | 0.99, grows | 0.99, grows | 0.99, grows | 0.89, 7 | **0.95, 12** |
| Minus 10% | 0.800 | **0.95, 11** | 0.99, grows | 0.99, grows | 0.99, grows | 0.89, 7 | **0.95, 12** |
| Minus 5% | 0.800 | **0.95, 11** | 0.99, grows | **0.95, 11.9** | 0.99, grows | 0.89, 7 | **0.95, 12** |
| 0 | 0.800 | **0.94, 10** | 0.99, grows | **0.90, 7.9** | 0.99, grows | 0.89, 7 | **0.95, 12** |
| Plus 5% | 0.800 | **0.94, 10** | 0.95, 12.8 | 0.86, 6.5 | 0.99, grows | 0.89, 7 | **0.95, 12** |
| Plus 10% | 0.800 | **0.94, 10** | **0.91, 8.4** | 0.82, 5.7 | 0.99, grows | 0.89, 7 | **0.95, 12** |
| Plus 15% | 0.765 | Not swept. Backlog grows at least 0.015 by subtraction (0.7652 minus 0.7501) | 0.91, 6.8, backlog grows | 0.82, 5.1, backlog grows | 1.00, 13.7 | 0.93, 7, backlog grows | 0.99, 11.8, straddles: growth 0.0046, upper end about 0.0051, and the model flags it growing |
| Plus 20% | 0.733 | Not swept | 0.91, 5.9, backlog grows | 0.82, 4.7, backlog grows | **1.00, 8.8** | 0.97, 7, backlog grows | **1.00, 8.7** |

Bold meets the objective, read with RT1's rule that the whole interval must lie inside the bound. Cap 12 meets it in 8 of 9 rows and straddles at plus 15%. One attempt's own run there has a standard deviation near 0.004, so a single run's verdict in that row is close to luck. **The private verdict is therefore judged on the interval over the 200 replications at that plan error, not on the shared seed run alone, and a straddle reads "at the edge, not met".** Literal caps 8 to 11 miss at plus 15% by subtraction on measured output, cap 13 and above miss the floor limit by arithmetic, and cap 7 misses output. The planner sized cap meets 7 rows, all from one measured point reused across them, and misses at plus 15%. Push at plan meets 1 of 9 rows, and push at 0.9 of plan meets 2. This table is exploratory like the lesson, and it is one hand off value on a 5% grid.

**Sensitivity of the 90% bar,** rows meeting the objective out of 9, literal, floor limit 12:

| Output bar | Push at plan | Push at 0.9 of plan | Release on arrival | Cap 7 | Cap 12 |
| --- | --- | --- | --- | --- | --- |
| 85% | 1 | 3 | 1 | 7 | 8, straddles in 1 |
| 90% | 1 | 2 | 1 | 0 | 8, straddles in 1 |
| 95% | 0 | 0 | 1 | 0 | 8, straddles in 1 |

With a floor limit of 15 instead, push at plan meets 2, 2 and 1, and arrival meets 2 at each bar. Under none, cap 7 meets 8 of 9 at 85% and 90%. So the bar moves push at plan, push at 0.9 of plan and cap 7, and it never moves cap 12, whose one miss comes from the backlog bound.

**The reveal shows these things, in this order:**

1.  **The result:** "the plan was x% off", and the player's output, floor WIP and customer wait against their prediction, with the interval over many seeds at that plan error. Where a queue grows, it shows the growth rate first and marks the level as depending on the run length.
2.  **The baselines** on the same machine luck, with no ranking.
3.  **Predict the miss:** before the panel, the player says what 20% off would have cost on each lever, as output lost and floor added, or "keeps growing". This is not scored.
4.  **The same size mistake, played:** on the same luck, the game runs the player's own setting at 0.8 and 1.2 times, with cards rounded as in Test A, next to the other lever's same size step from its planner sized setting. So the player sees both levers make the same 20% mistake, and the measured part (for example, cap output minus 2.8% or plus 1.5% near output 0.75) is something they watch happen rather than read. These four extra cells count against the reveal's time budget. After the reveal the seed is public, so they run in the browser and store nothing.
5.  **One free rerun:** the same hidden plan error and the same luck, with the other lever and a setting the player picks. In a room the group picks it, and it never changes the committed decision.
6.  **The guard rail panel:** two small charts against the planner's error from minus 20% to plus 20%, output and floor WIP or growth, for push at the plan rate and for the planner sized cap (W0 plus 4), with the error just revealed marked. The cap's line is labeled "flat by arithmetic, one measured point". **The charts are labeled exploratory in every state.** Test A tests errors around a stated reference, not this panel, so a pass does not lift the label. Only its own recorded test could. It reads from the static file generated from the frozen engine. **It also marks push at the cap's own output.** Where e is above 0, the cap ships more than push at plan, which is a comparison at different outputs, so the panel's caption is Insight 2: a cap does not find free capacity, it buys output with floor WIP on the same curve.
7.  **Same size mistake, as a sentence:** what 20% off would have cost on each lever here, naming the evidence as "measured", "arithmetic" or "exploratory".
8.  **The private verdict** on the objective, and the score.
9.  **Where pull loses:** in rows where orders are below capacity, the reveal shows customer wait against release on arrival. The sign is arithmetic (A5), and the size is measured, for example 36.5 rounds for cap 12 against 17.9 for arrival at plus 15%, and 103.9 for cap 7 against 12.1 at plus 20%. The objective's verdict cannot show pull losing, and the reveal says so in one line. The wait comparison shows it.
10. **The attempt strip:** each retry adds a new plan figure and its result, so the pattern builds across attempts. One draw can flatter a rate, as at e of plus 5%.

**Lesson text** has one state for each half of the lesson, worded around output 0.75 and when orders exceed capacity. It follows the clause states that the guard rail result file records:

*   **"Buy a cap for its guard rail"**, from Test A at its first reference: exploratory (the default), replicated on a new seed, or failed its test (not met, straddles, or a failed model check).
*   **"Not its WIP saving"**, from Test B's lower bound: exploratory (the default), tested, or failed its test. The game may show "tested" only when the reach is at least 0.7617 under both hand off values. Otherwise this half stays exploratory in the game, whatever the deck may say up to the reach.
*   **Void:** after an integrity failure, both halves show "this test's record failed its checks, so nothing from it is used", and the lesson stays exploratory.

In rows where orders are below capacity, the reveal says the lesson's condition does not hold there. The map from "The mapping path" sits behind the reveal, one tap away.

### Experiments the app ships

Each one is a named setting that the deck can cite. "Reading" is what the gate's data shows, and it is exploratory unless marked. E7 and E8 wait for their tests.

| # | Question | What varies | Reading | Evidence |
| --- | --- | --- | --- | --- |
| E1 | When does push equal pull? (Week 04, slide 54) | Orders against capacity | At u of 0.857 or below on three stations, the methods tie when no push setting throttles below orders. A cap that never holds an order back is release on arrival, so much of this is arithmetic (A10) | Measured, sweep E1 |
| E2a | Which mistake hurts more on the course's own terms? (Robustness law) | Rate or cap, 20% either way around its best value, with work always available | A wrong cap costs little, and a rate set too high costs far more. RT5 on this plant, reported only: the rate step adds 2.46 times the floor WIP of the cap step | Course equations, table below, and RT5 |
| E2b | What changes when capacity is misjudged and orders matter? | Capacity error from 20% below plan to 20% above, with orders at or above plan | No method wins everywhere: of 95 map cells 5 are CONWIP clear, 0 are push clear and 90 have no clear winner. A cap does not find free capacity. It buys output with floor WIP on the same curve (RT4 not met). At u of 1.00 or above, floor growth is arithmetic and only the output price is measured | Measured, sweeps E2b and steady SCV E2b |
| E3 | How tight is too tight? | Card count against capacity | Near capacity each extra 1% of output costs about 12% to 13% more floor WIP under either method | Measured, sweep E3 |
| E4 | When is a queue outside the line worth it? | Ratio of floor cost to outside waiting cost, shown in one chart | Reported as a condition and not as a discovery. The mapping outputs did not draw on it | Swept, not analyzed |
| E5 | What does a breakdown really cost? | Spare capacity, outage length | Pull changes where the pile sits, and recovery depends on slack. A hypothesis only. The mapping outputs did not draw on it | Swept, not analyzed |
| E6 | How many cards does a kanban loop need? | Cards per loop, hand off setting | Cards must cover rate times loop time at the very least. With no randomness, Stations 1, 2 and 3 each need 2 cards in 1 card, or the None sequence. A hypothesis under randomness | Swept, not analyzed |
| E7 | What does an error in cards cost, against an error in rate no larger? | Rate and cap each off by 5%, 10%, 20% around a stated reference | The guard rail. Test A in `docs/guard_rail_tests.md` | Not run |
| E8 | Do the two methods share a curve? | Rates 0.40 to 0.795 and caps at equal output | A small lead for the cap, not a saving worth buying. Test B | Not run |

The variability, lumpy release and replan sweeps stay as records and do not ship as experiments. A smaller exploratory note from the replan sweep: replanning to measured output looks like a one way ratchet, since a line limited by orders can never measure more than orders.

### The course's robustness test, worked by hand

The Robustness tab in `references/models/In_Class Queueing Models - All Models v2.xlsx` varies each control by 20% either way, with five stations, process time 1, SCV 1 and holding cost 1. Its profit equations are blank in this copy. Profit = 100 x throughput minus 1 x WIP reproduces both optimal values the tab lists, a cap of 16 and a rate of 0.776, so this formula is an inference. The figures below use the course's CONWIP equation (TH = W / (W + 4)) and open line (WIP = 5r / (1 minus r)).

| Error | CONWIP cap | CONWIP profit | Push rate | Push profit |
| --- | --- | --- | --- | --- |
| -20% | 12.8 | 63.4 | 0.621 | 53.9 |
| -10% | 14.4 | 63.9 | 0.698 | 58.3 |
| +0% | 16.0 | 64.0 | 0.776 | 60.3 |
| +10% | 17.6 | 63.9 | 0.854 | 56.2 |
| +20% | 19.2 | 63.6 | 0.931 | 25.4 |

Profits use unrounded rates (0.776 x 1.2 = 0.9312). Push loses more than half of its profit when the rate is 20% too high, while CONWIP moves from 64.0 to 63.6. This illustrates the law. It is arithmetic in the course's model, which has no capacity error and no customer queue, so it is not evidence for the lesson. Its push line assumes random release, and mapping section 4 found the efficiency law's size depends on that: on the course's plant at output 0.0388, a cap holds 0.80 of random release but 1.04 of even release (exploratory).

The test tab has two checks. The equation check evaluates the course's equations and must match this table, which shows only that the arithmetic is right, and the tab says so. The simulation check runs the engine in a stated setting close to the equations (low success chance per round, the None sequence, whole cards) and must agree within a tolerance set by Nov 15. The 22.32 figure elsewhere is the course's cycle time for this push line, 5 / (1 - 0.776).

### The cost of a floor queue

Without a reason to prefer a queue outside the line, push wins on customer wait by construction: releasing earlier cannot make a job ship later. A floor queue cost is a stated cost per job on the floor. It must not decide the winner by assumption, so:

*   The decision game does not use it. Its objective is a floor WIP limit and an output share.
*   It appears only in experiment E4, as the ratio of floor cost to outside waiting cost, in one chart with results shown with and without it.
*   The ratio is reported as a condition, not as a discovery, and is checked for plausibility against a named example. The course's holding cost of 1 against profit of 100 comes from a model with no customer queue, so using it here is a stated assumption.

### Managerial insights

The deck states each insight as a decision, the condition it holds under, and what it costs. Insights 1 to 3 come from `docs/mapping_outputs.md` section 5, all under even release on the plants named there.

1.  **Buy a cap for its guard rail, not its WIP saving, around output 0.75 and when orders exceed capacity. Exploratory, chosen by Sagar as the game's lesson.** If you know capacity well and release evenly, a steady pace does nearly as well as a cap. If you do not, an error in cards costs a few percent of output, and an error in rate costs its full size on the low side and an unbounded floor on the high side. Tests A and B decide whether this can be stated as tested.
2.  **A cap does not find free capacity. It buys output with floor WIP on a curve you were already on. Measured.** The planner who is 20% low ships 0.667 at 5.93 jobs. Cap 10 ships 0.750 at 10 jobs: 12.5% more output for 69% more WIP. That is the recorded 1.69 read correctly.
3.  **Caps may pay most where one station clearly constrains the line. Exploratory.** All five clear cells are on one bottleneck lines. It fits The Goal's drum and rope. It is suggestive only: caps 7 and 12 only, and in cells where the customer's wait can more than double.

These earlier candidates stand with these labels:

*   When a plant has real slack, spend effort on capacity and variability before the release method. Measured for the tie in E1, and partly arithmetic (A10).
*   A cap protects the floor, but it does not protect the customer. The sign is arithmetic (A5). The size is measured: at u 0.90 cap 12 adds 0.5% to the wait literal, and cap 7 adds 390% literal and 9% none. RT3's bar of 10% was not met at its headroom caps.
*   Size a cap from its throughput curve and check it when capacity changes. Rate times raw loop time is only a floor. The course's model needs 16 cards for 0.8 per round, not 4. RT1 at u 0.95 shows a cap set from W0 plus 4 still growing a backlog, by 0.010 and 0.016 jobs a round.
*   A shorter floor cycle time can hide a longer customer wait, so measure from order arrival. Arithmetic in sign (A4, A5).

### The mapping path

The recorded claim failed, so the project maps where each method wins, which the assignment lists as an example question ("when a pull system outperforms a push system"). The decision game, hand play and multiplayer stay unchanged, as the report's no go rule requires. The lesson changed to fit the results, never the reverse.

*   **Plants and metrics:** 95 plant cells from E1 (5), E2b (27), steady SCV E2b (27) and other lines (36), with E3 for the cap curve. Metrics are throughput, floor WIP, customer wait, outside backlog growth, floor growth and held fraction, each under both hand off values, with steady orders deciding.
*   **What counts as a clear region, exploratory because it was written after seeing the data:** a setting beats another only under both hand off values, using the less favorable end of each interval. Either it holds output (throughput ratio at least 0.995) and holds at most 0.90 of the WIP, or it ships more (at least 1.005) with no more WIP. CONWIP is clear when some cap beats a non cap and no non cap beats any cap, and push is clear the other way round.
*   **Applied:** 5 cells CONWIP clear, all on one bottleneck lines. None push clear. 90 with no clear winner: 11 ties, 49 floods and 30 trades. All 5 clear cells are clear on the floor only.
*   **What the data cannot answer:** the curve between output 0.7652 and 0.80, random release on the base plant, caps other than 7 and 12 on other lines and in E2b, the curve on any line but the base plant, random orders on any map cell, and any level at u 1.00 or above. Test B addresses the first.

### Gate outputs required before Stage 3

Copied from the report and the mapping outputs. Stage 3 may start: the report records the mapping path.

| Output | Value | Status |
| --- | --- | --- |
| Recorded tests and results | RT1 to RT6, no go, commit 1d0289c, approval hash a7fb2eb96d14fb54, seed 20261110. See "What the gate ruled out" | Filled |
| Final claim, or the mapping path's outputs | The mapping path above, and the guard rail lesson, exploratory | Filled, the lesson's own tests pending |
| Order rate and pattern, warm up, horizon | Decision game: steady orders at 1.1 times plan, warm up 1,000, horizon 5,000. RT6 was run at u 1.00 and not at this load | Filled, assumed under Sagar's instruction of 2026-10-31 |
| How capacity and variability are separated | The plan form: the plant stays at 0.80, SCV 0.20, and the planner's figure moves. See below | Assumed under Sagar's instruction of 2026-10-31 |
| Hand off value | Literal for the decision game and baselines, so the game matches hand play. Experiments and tests run both, and a claim needs both. The record does not choose this | Assumed under Sagar's instruction of 2026-10-31 |
| Release pacing and finished stock | Even pacing, so random release needs its own label. Finished stock is not modeled, so all jobs are made to order | Filled |
| Decision event: plan, objective, predicted, baselines | "Decision game" above. The objective's 12 jobs, 90% and backlog bound are judgments on measured cells, and the customer wait target is dropped | Filled, numbers assumed under Sagar's instruction of 2026-10-31 |
| Kanban and MRP in comparisons | Kanban in E6 only, MRP in none. The map swept neither | Filled |
| Final list of experiments | E1 to E8 above. E4 to E6 ship unanalyzed, with hypotheses labeled | Filled |
| How much pairing reduces noise | Variance unshared over shared, literal, e from minus 20% to plus 5%: throughput 1.8 to 3.2, customer wait 1.3 to 3.4, floor WIP 1.0 to 3.0. Floor WIP gains little because the cap's level is arithmetic. This sweep uses the E2b form. Above that the ratios run into the hundreds and more, or are undefined, because the cap hardly binds there | Filled |

**Hidden capacity form, adopted as the plan form, assumed under Sagar's instruction of 2026-10-31.** The report ran the recorded tests by moving the planner's figure and holding the plant at 0.80, SCV 0.20, and the game now does the same. The design's E2b form scales the success chance instead, and SCV moves with it (0.36 at 0.64, 0.04 at 0.96).

*   **What the two forms share, and what they do not.** Mapping section 3 found both give the same region counts on the same true load values. That is a check of the labels only. Numbers, sizes and intervals do differ between the forms, so nothing else carries over without a run.
*   **The deck's robustness row** reports the lesson's figures again from `e2b_capacity_error`, the success chance form, so a reader sees whether they hold when variability moves with capacity.
*   **Specs changed to match, marked assumed:** "Hidden capacity" in `docs/plant_spec.md`, and `capacityError`, `planCapacityPpm`, `orders`, `decisions.value` and `decision.objective` in `docs/data_model.md`.

**Engine changes for the plan form, listed and not made** (the engine is on `build/engine`):

1.  `src/core/plant.ts`: add `hiddenPlanErrorPpm(plantVersion, seed, attempt, lowPpm, highPpm)`, the same uniform draw on stream 3 as `hiddenCapacityPpm`, over a signed range such as minus 200,000 to 200,000. Plant values do not change, so `PLANT_VERSION` stays 1 and the gate cross check still holds.
2.  `runSettings`: add a scenario setting `capacityForm: "plan" | "success"`, default `"plan"`. Under `"plan"`, keep `scenario.stations` as they are. Under `"success"`, keep today's loop that sets every station's `successPpm` from the hidden figure, with its `invalid_settings` throw, since E2b and the deck's robustness row need it.
3.  `runSettings`: compute `planCapacityPpm = floor(lineCapacityPpm x 1,000,000 / (1,000,000 + errorPpm))`, where `lineCapacityPpm` is the lowest `successPpm / k`, and the attempt's `orders.ratePpm = floor(loadAtPlanPpm x planCapacityPpm / 1,000,000)`. Both products stay below 2^53.
4.  `runSettings`: return `planCapacityPpm` and `planErrorPpm` in `RunSettings`, and turn a rate decision given as a share of plan into `releaseRatePpm = floor(shareOfPlanPpm x planCapacityPpm / 1,000,000)`. The push module does not change.
5.  `src/core/types.ts`: `capacityError` becomes a signed planner's error, `orders` gains `loadAtPlanPpm`, and `RunSettings` gains the two fields above. The scenario's own `planCapacityPpm` is ignored when `capacityError` is set.
6.  The validator allows a negative `lowPpm`, at least minus 999,999.
7.  Tests: `tests/core/engine.test.ts` around lines 696 to 705, which expect the hidden figure to set `successPpm`, are rewritten. `tests/core/plant.test.ts` around lines 194 to 218 keep `hiddenCapacityPpm` if the success form stays as an experiment setting, and gain the same cases for `hiddenPlanErrorPpm`.

**Build settings, due by Nov 15 and not holding Stage 3:** the reveal time budget and the simulation check tolerance.

### Plan check after the gate

Checked 2026-10-31 by the agent that wrote this fold, so the fresh reviewer item 46 asks for is still due. Each of these was stale because of the no go, the specs or a later decision by Sagar.

**Fixed in this change:**

*   Every sentence that stated the old claim, the 30% saving, "a cap finds true capacity", or the go or no go as still ahead. That covers the Overview's Gate entry, Goals, Open Questions, the Problem, this section, Alternative B, Risks, Stages, "Rules that hold throughout", the art limit, and the README's status.
*   The decision game's customer wait target, predicted quantities and baselines, in this section and in item 23.
*   Item 39's deck outline, which now carries the failed gate as a result and states the lesson by its test's outcome.
*   Spec differences, listed under "Plant and seeds", "Engine and method modules", "Group play on the server", "Data and deletion" and "Failure behavior".
*   The classmate tests, cut by Sagar: the Nov 12 paper round, the Nov 24 exit check and the Verification Plan's rows.

**Fixed after the independent review of 2026-11-01:** the hidden capacity form (plan form), the objective, scoring, the reveal order, the planner sized cap, the panel's label, one failure wording, the post hoc label on the saving, the specs, the API test wording and the goal file's approval rows. Every value marked assumed is assumed under Sagar's instruction of 2026-10-31, as relayed, and is not his decision.

**Stale, and not fixable here:**

*   **The engine** on `build/engine` still follows the success chance form. The change list is under "Gate outputs required before Stage 3".
*   **`CLAUDE.md`:** it still says the Nov 10 lesson gate comes before interface work. An agent may not edit it unasked. Sagar or his main session should update that line.
*   **Deck numbers against the engine.** Goals say every deck number can be rerun from a named setting in the app, and item 39 takes final numbers from the frozen engine. The recorded tests' numbers come from `probe/gate_model.py` on its own seeds, so the app cannot reproduce them digit for digit. The deck must keep "recorded test, Python model" apart from "named setting, app", with item 42's cross check tying the two.
*   **No check before item 23.** The Nov 12 paper round was the only test of whether players discover the lesson before the game is built. With it cut, the first such check is Sagar's own play at the Nov 18 exit check.
*   **`docs/mapping_outputs.md`'s proposed tests 2, 4 and 5** remain unrecorded and unrun. So random release, the bottleneck pattern and the replan ratchet stay exploratory. The deck says this or leaves them out.
*   **App numbers against the Python record.** The objective grid, the region counts (the bottleneck cells pass 0.995 at only 0.9957) and cap 12's verdicts are Python numbers on seed 20261110. The panel and map come from the frozen TypeScript engine on its own luck, so cells near a bound may read differently there. Item 42's cross check covers 5 named cells only.
*   **The success form is still needed.** E2b and the deck's robustness row use the success chance form, so the engine change list keeps that path behind a setting rather than removing it.
*   **The fresh review of 2026-11-03** is in `docs/reviews/item46_fresh_review.md`. Its findings are fixed in this design, apart from those listed there as open.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

### Main idea

The browser does all the simulation. The server stores who is in a group, the order of their actions, chat, codes, scenarios and saved results. Results can be recalculated from a seed, settings and a list of actions, so live results need no storage, and saved results are copied by allow list. Solo play calls no server function, except to look up or save a server code.

```text
                 SHARED CODE, NO PAGE OR NETWORK ACCESS
   +---------------------------------------------------------+
   | Engine: round order, orders, metrics, action replay     |
   | Plant function: seed + settings -> random values        |
   | Method modules: 2 card, 1 card, CONWIP, MRP, push ...   |
   | Scenario validator                                      |
   +---------------------------------------------------------+
        |                       |                     |
        v                       v                     v
   Hand play and         Decision game and       Node test suite and
   guidance screens      experiment screens      golden traces
        |                       |
        +-----------+-----------+
                    v
           Transport interface
           |                 |
           v                 v
     Local fake         Live polling
     (solo, admin       (rooms only)
      demo, tests,           |
      fallback)              v
                     Vercel functions
                     membership checks, action log,
                     chat, codes, nightly clearing
                             |
                             v
                     Turso database
```

### What gets deployed

One Vercel project serves everything: one static site with all screens, plus server functions for rooms. There is no second host and no standalone file, because Sagar wanted the project hosted online.

| Part | What it holds | Depends on |
| --- | --- | --- |
| Static site | Hand play, decision game, experiments, test tab, admin demo and the room screens | Vercel serving static pages |
| Server functions | Membership, action log, chat, codes, clearing | Vercel Functions with Turso |

Solo screens load with the page and make no function or database calls, except to look up or save a server code. Numeric seeds, built in scenarios and share links need no server. No database token ever reaches a browser or the repository.

**The main risk of this choice:** on the Hobby plan, most features pause for up to 30 days once a limit is exceeded, and this may include static pages. A pause near grading could take down the whole app, with building from source as the only fallback. The usage guard below is therefore required.

### Plant and seeds

A plant is a seed plus settings. Random values are computed when needed, never stored:

```text
value = MurmurHash3_x86_32(plantVersion, seed, attempt, replication, stream, station, round) mod 1,000,000
```

Seeds are whole numbers from 0 to 4,294,967,295. The key includes `plantVersion` only, so a fix to a rule does not change machine luck.

*   Streams are separate for service, random breakdowns, orders, hidden capacity and release pacing, as ids 0 to 4 in `docs/plant_spec.md`. Release pacing was added as a fifth stream.
*   A station's service succeeds in a round when its value is below its success chance in parts per million. A plant at capacity 0.72 is therefore the 0.80 plant with some successes removed, so runs at different capacities stay linked. A station needing k successes per job has capacity p/k and SCV (1 - p)/k, the starting form for separating capacity from variability.
*   Hidden capacity comes from its own stream, uniformly within the stated error range, as one figure for the whole line, by Sagar's decision. Under the plan form, assumed under his instruction of 2026-10-31, that figure is the planner's error, and the plant itself does not move. Random breakdowns are off unless a scenario sets them.
*   Admin breakdown windows are added to random ones. An index out of range throws an error.
*   State that feeds the replay hash uses integers only, and rates are stored in parts per million, because floating point sums caused an order to slip a round in the review's hand check, parts per 1,000 changes the +20% profit from 25.4 to about 15.7, and functions like `Math.log` may differ by browser. Metrics and intervals may use ordinary numbers and stay out of the hash.
*   The app's wording is "same machine luck at each station and round". A good draw on an idle station is wasted, so methods with the same seed do not get identical outcomes.
*   **Each attempt has its own secret seed.** In a session, the server draws a new random seed for each attempt, when the session starts and on `startNextAttempt`. It never uses a value from the scenario, since anyone with the scenario's code can read that, so a session ignores the scenario's `decisionSeed`. Reveal publishes only the revealed attempt's seed, and every group in a session shares each attempt's seed. Solo play uses the scenario's `decisionSeed` with the attempt number in the key.

### Engine and method modules

The engine owns the round order, order stream, plant values, job timestamps, metrics and action log. It stores every method's board as data. A method is a plain object with no rule language and no plugin loader:

```ts
type Module = {
  id: string; version: number;
  supports: { batch: boolean; handPlay: boolean; guided: boolean };
  params: ParamSpec[];                       // names, ranges, which one is the decision
  zones: Zone[]; tokens: Token[];            // layout and art keys, with a generic fallback
  initialState(params, lineLength, mode: "slide" | "batch"): State;
  releaseBox: string | null;                 // which box release takes a card from, added by item 3
  release(state, ordersWaiting, draw, emit): State;
  finish(state, station, draw, emit): State;  // finish the job in process and move it on
  start(state, station, emit): State;         // start the next job if the rules allow
  transfer(state, station, emit): State;      // ship and collect. The old card returns in `start`, as slides 28 and 31 and the probe do
  invariant(state): void;                     // throws if jobs or cards are lost
  rules: { id: string; text: string; source: string }[]; // slide citation or "inferred"
};
type Action = { seq: number; actionId: string; seat: number; round: number; hash: number; summary: Summary; flagged: boolean } & (
  | { kind: "finish" | "start"; station: number }
  | { kind: "move"; station: number; fromZone: string; toZone: string; token: "job" | "card"; cardType?: string; owner?: number }
  | { kind: "release"; count: number } | { kind: "breakdown"; station: number; rounds: number }
  | { kind: "endTurn"; station: number } | { kind: "rewind"; toRound: number }
  | { kind: "propose"; method: string; value: number; prediction: number[] }
  | { kind: "committed"; attempt: number } | { kind: "checkRound" });
runRound(state, module, plantDraws, settings, actions, emit): State
replay(settings, log, module): { state: State; hash: number }
```

This is the contract in short. Types live in `src/core/types.ts`, and the module is passed in, so core imports no method. `docs/module_contract.md` and `docs/data_model.md`, approved by Sagar, fill in `State`, `Zone`, `Token`, `ParamSpec`, `Summary`, error codes and the `transport.ts` methods, and they govern where this differs. `plantDraws` supplies a round's plant values, and the word "cell" is reserved for one experiment setting. The state hash is 32 bit FNV 1a over a canonical list of little endian 32 bit integers, leaving out player move order and metrics. A log entry that fails during replay stops that client's game and offers a debug bundle.

### The round

1.  Orders for the round arrive.
2.  **Literal, always used in hand play:** for each station in the order 3, 2, 1: finish, start, transfer. Release comes after Station 1, so a released job cannot start until the next round.
3.  **None:** all stations finish, then all transfer, then release, then all start, each in the order 3, 2, 1.
4.  Metrics are sampled, and timestamps use round numbers.

`probe/round_contract.py` is the reference. It runs all four classroom methods through these hooks, with one engine holding the setting, and matches `probe/slide_rules.py` at capacity 1 with no randomness.

**Starting state:** mode `slide` uses the setups on Class 02 slides 26, 30, 33 and 36, and hand play uses those card counts only. Mode `batch` starts with an empty line and every card free in its owner's box, so jobs enter only through `release`, each with an arrival time, and the warm up handles the transient. This holds at any line length. The slide order governs, and `probe/probe3.py` used a different order, so its numbers do not carry over. Below 7 cards this runs one round behind `probe/round_contract.py`, with equal long run output, so fixtures state the start they use.

**Turns in hand play:** a player ends a station's turn with "Done" (`endTurn`). Turns run 3, 2, 1, and a round ends after Station 1's. The active turn is worked out from the log. A `finish` needs the station's plant value to succeed, or the app shows the machine did not finish this round. Hand play defaults to capacity 1, and the tutorial plant has no random failures.

*   Modules have no access to the network, page, clock or random numbers.
*   `emit` reports each phase of a turn. Guidance, "Check round" and rule prompts all read those events, so each rule is written once. In batch runs `emit` does nothing, which keeps long runs fast.
*   Legal moves are not listed separately. Hand play allows any move within physical limits, so a wrong board can happen, as it did in class. The engine represents wrong states in hand play only, and "Check round" compares the board with what `finish`, `start` and `transfer` would produce, then names the first station that is off. Batch runs apply the rules directly.
*   Queues are first in, first out, and the engine decides which job moves. Player move order is not part of a job's identity or the state hash, so it cannot change a result or raise a drift flag.
*   Build order: push and CONWIP, then 1 card as the real plug in test, then 2 card and MRP. All four classroom methods ship. Push that replans stays a gate sweep, and is listed under Future Improvements.

### Hand off setting

Two parts of the slides' sequence slow a line down: the turn order 3, 2, 1 delays a job handed to the next station, and a station starts before it frees its card. The engine has one setting with two values, literal and none, defined in "The round". None removes both, so it is a best case reference that also reorders numbered slide steps, not simply a removed wait. Modules never see it. `probe/round_contract.py` checks these results at capacity 1 with no randomness:

| Method | Literal | No turn order, slide steps kept | Turn order kept, ship and release before start | None |
| --- | --- | --- | --- | --- |
| 1 card, slide cards (raw 3, then 1, 2, 1) | 0.5 | 0.5 | 0.5 | 1.0 |
| 1 card, 3, 1, 2, 2 | 0.5 | 1.0 | 0.5 | 1.0 |
| 1 card, 3, 2, 2, 1 | 0.5 | 0.5 | 1.0 | 1.0 |
| 2 card, slide cards | 0.5 | 0.5 | 0.5 | 1.0 |
| CONWIP, W cards, up to 1.0 | W/6 | W/4 | W/5 | W/3 |

The two reasons bind on different loops. The turn order holds up the Station 1 and 2 loops, and starting before freeing a card holds up Station 3. Fixing one leaves the other, so a single change rarely helps. Under literal rules this is also a real shortage of cards in particular loops: in 1 card, Stations 1, 2 and 3 each need at least 2 cards, and the raw loop needs 1, so the slide's 7 cards placed 1, 2, 2, 2 reach 1.0. In 2 card, changing one Station 1 move card to a production card also reaches 1.0. The on screen text explains this, so a player does not conclude that CONWIP doubles output. The decision game and baselines use literal, so they match hand play. This is assumed under Sagar's instruction of 2026-10-31, since the record does not choose it. Experiments and tests run both values, and a claim needs both. A player who meets a different value from hand play is told so.

### Screens

| Screen | Purpose | Needs server |
| --- | --- | --- |
| Start | One code box, player count, method choice. Built on the solo track, with server lookups added later | No, except for server codes |
| Hand play | Board, guidance, rewind, "Check round", machine breakdown | No |
| Decision game | Commit, predict, reveal, retry, typed decisions if rooms fail, and the map on the mapping path | No |
| Experiments | Sweeps on named settings, with reproducible results for the deck | No |
| Test tab | Conservation, best case, hand traces, measured Little's Law, replay hashes | No |
| Admin demo | The admin view with simulated groups, labeled simulated | No |
| Scenario builder | Settings, validator, share link, save for a code | Only to save a code |
| Admin view | Overview, boards, health strip, reveal, group chats, projector mode | Yes |

The admin demo and the live admin view are the same screen on different transports.

### Group play on the server

The server is an ordered action log with membership checks. It does not load method modules or run the engine. Everything goes through two Vercel function files, because Hobby allows 12 functions per deployment without a framework (Vercel docs, checked 2026-10-31): `api/index.ts`, a dispatcher for all routes, and `api/cron/clear.ts`. Handlers live in `src/server/`, outside `api/`. Whether a `vercel.json` rewrite reaches one dispatcher is unverified, and the hosting spike checks it.

*   Each action has an identifier made by the client, and each (group, sequence number) is unique. On a conflict, the client reloads and replays.
*   Clients replay the log through the engine.
*   Any member can send `propose`, which teammates see through their poll. This is the group's discussion step before a commit.
*   Each action also carries the sender's state hash and a small summary (round, WIP and shipped count), stored in `actions`. The admin overview reads the latest summaries in one light call, for display only. Other clients compare their own hash at that sequence. A client that differs shows "out of sync, reload" and flags its next action, and the health strip shows the flag.
*   A rewind is a new record, not a deletion, and is not allowed after a commit. Any member can rewind, with a visible notice and no vote or timer, which keeps replay exact. A group of one acts alone.
*   Stations are assigned by player count: 1 player has all three, 2 players split Stations 1 and 2 and Station 3, 3 players take one each. The admin can reassign a station. There is no automatic takeover, and the stuck flag (no action for 2 minutes on a group's turn) tells the admin to step in.
*   `commit` is a route that stores the decision in `decisions` and logs a `committed` marker, so rewind is blocked. Commits are hidden from other groups until the admin's reveal. The attempt's secret seed and hidden plan error stay on the server until then, in their own column, because `join` returns the scenario copy. Reveal bumps every group's version, publishes all decisions and only that attempt's seed through `poll`, and each browser computes the comparison. The objective verdict shows only on a group's own screen, though another group could work it out.
*   A retry is a new attempt: at once when solo, and in a room when the admin starts it. Rooms use the slide setup and tutorial plant for hand play, and the admin moves the session from guided play to the decision.
*   Player tokens last as long as the session, kept in the browser's local storage. Polling backs off to 30 seconds after errors.
*   Versions are pinned per session, and a client on the wrong version is refused.

### Server routes

All routes are `POST /api/<route>` with JSON, apart from `poll`, a `GET`. Refusals return 401, 403, 404, 409 or 429 with a short error code that the interface maps to its messages. Tokens travel in the `Authorization` header, and the admin's in a cookie after `admin/login`. If the rewrite to one dispatcher fails, routes merge into up to 11 grouped function files.

| Route | Credential | Request | Response | Refusals |
| --- | --- | --- | --- | --- |
| `session` | Instructor code | Scenario code or settings | Session, class code, admin link | Limit reached, rooms off |
| `lookup` | None | Code | Its kind and, for a scenario, its settings | Not active, rate limit |
| `join` | Class or group code | Nickname | Group, group code, seat, player token, scenario, versions, hand play seed | Group full, locked, rate limit |
| `leave` | Player token | None | Done | Expired |
| `action` | Player token | One action | New sequence number and version | Wrong seat, sequence conflict, wrong version |
| `poll` | Player or admin token | Group, last version, last chat id | Short reply if unchanged, or new actions, chat, phase and revealed decisions | Expired, wrong group, session past its 90 minutes |
| `chat` | Player or admin token | Text of up to 500 characters. An admin also names a group | Message id | Wrong group, rate limit |
| `commit` | Player token | Method, value, prediction | Done | Already committed, wrong group |
| `reveal` | Admin token | None | All decisions and the seed, published to members | Not admin |
| `admin/login` | Admin token | Token | Cookie | Invalid |
| `admin/summary` | Admin token | Last session version | Each group's summary and hash | Not admin |
| `admin/manage` | Admin token | Remove player, reassign, lock, start decision, start next attempt, end session | Done | Not admin |
| `results` | Admin token, or instructor code to read and delete | Allow listed results, or read and delete | Saved id or results | Not admin |
| `scenario` | Instructor code | Save or delete settings, with keep flag | Code | Validator failure |
| `status` | None | None | Rooms switch | None |
| `settings` | Instructor code | Rooms switch | Done | Not allowed |

Rate limits: 10 failed lookups and 10 joins a minute per hashed address, and 1 chat message a second per player. The server validator checks shape and limits only. Security headers and the content security policy live in `vercel.json`, and fonts are bundled locally.

### Codes and access

| Thing | What it does | Who gets it |
| --- | --- | --- |
| Numeric seed | All digit entry, handled locally | Anyone |
| Scenario code | Starts a solo game or lets an admin create a session. Never joins a group | Shared by admin |
| Class code | Lets a student start a new group | On the projector |
| Group code | Admits up to 3 players to one group | The group's members |
| Instructor code | A long, hard to guess code that allows creating a session and saving a scenario | Instructors, given by Sagar as a server setting |
| Admin token | Controls one session, passed in the link fragment and exchanged for a cookie | The admin |
| Player token | At least 128 random bits, stored hashed. The server takes group and role only from this | Each player |

Generated codes are 6 characters from an alphabet of 32 with no 0, O, 1 or I, and always contain a letter. All chat and names are shown as plain text with a content security policy. The clearing route requires a secret.

### Polling and free limits

*   A client's poll checks the version on its own row in `groups`, and returns a short reply when nothing has changed. The admin's call checks a version in `sessions`, bumped when a group's summary changes, at most every 5 seconds.
*   Poll every 2 s on the group's active turn and every 5 s otherwise. The admin makes one summary call every 5 s.
*   Polling stops when a tab is hidden, after 10 minutes without input, or when a session ends. It backs off after errors. A poll never writes.
*   Sessions are limited to 90 minutes of polling and 30 groups. A stored counter refuses new sessions beyond 2 full sessions a month, and a switch turns rooms off. Failed code lookups, joins and chat posts have rate limits.
*   Estimate, unmeasured: 12 to 20 polls a second for 40 students, or about 67,000 to 108,000 calls in 90 minutes, before actions and chat. Polls do not write, so the stored counter cannot see poll volume, and the dashboards are the check.
*   Batch outcomes are never stored.
*   Development and tests use a separate database, never the production one.
*   **Usage guard:** Sagar checks the Vercel and Turso dashboards before each class, and daily from the day functions go live until Dec 7. He switches rooms off at 50% of any limit, so the rest of the allowance stays available for the graded parts. After submission, rooms stay off unless a class is booked. Automated tests never run against the production deployment, apart from the one planned load test on a preview deployment, whose script has a manual guard, and which runs on a preview deployment.

### Data and deletion

The starting schema. `docs/data_model.md`, approved by Sagar, settles types, foreign keys and indexes, and it governs. It adds `sessions.attempt_seeds`, among others:

| Table | Main columns | Expiry |
| --- | --- | --- |
| `sessions` | id, class code, scenario copy, versions, admin token hash, version, attempt, revealed attempt, locked, guided rounds, phase, created | Nightly rule |
| `groups` | id, session id, group code, version, summary, last activity | Nightly rule |
| `members` | id, group id, nickname, token hash, seat | Nightly rule |
| `actions` | group id, sequence, action id, payload, hash, summary, flagged, created. Unique on group and sequence | Nightly rule |
| `decisions` | group id, attempt, method, value, prediction, created | Nightly rule |
| `chat_messages` | id, group id, member id, text, created | Nightly rule, or at once on "End session" |
| `codes` | code, kind, target id | With its target |
| `scenarios` | code, settings, versions, keep flag | Nightly rule, none when kept |
| `saved_results` | id, labels, decisions, predictions, outcomes | None, deleted by an instructor |
| `settings` | one row: rooms switch and session counter, so switching needs no redeploy | None |
| `clearing_runs` | ran at, counts | Kept for 30 days |
| `failed_lookups` | hashed address, count, window start | Within the hour |

*   Sessions and other top level records with an expiry have `expires_at`, checked on every read, so expired data stops being visible even if a clearing job fails. Child rows hold no copy and follow their session, by Sagar's decision. The nightly job only reclaims rows.
*   Activity means an action or chat message, never a poll, so a forgotten tab cannot keep data alive.
*   Unsaved data expires at the next 3 AM Central. A session with an action or chat message in the last hour at that time gets one more night, and this repeats only while real activity continues. Reads treat an active session as extended, so it is not cut off before the job runs. "End session" deletes names and chat at once.
*   Saving copies an allow list to `saved_results`: generated labels such as "Group 7", decisions, numeric predictions and outcomes. It holds no names, chat or action log.
*   The Vercel cron runs once a day near 3 AM Central, on a fixed schedule that may drift an hour with daylight time (time zone to be confirmed in the hosting spike). Expiry checks on every read make that harmless. Child rows are deleted explicitly and the job records its counts for the admin view.

### Failure behavior

After three failed polls, players see that rooms are unavailable and their game is safe on this device. They can continue locally and copy a replay link. New sessions are refused with a clear message. **If the server fails before reveal,** the attempt's secret seed cannot be reached. The admin can type decisions into the local comparison screen and finish from the scenario's `decisionSeed` or a seed the admin types, and the screen says this is not the session's hidden seed. "Server unreachable", "group full", "wrong format" and "this code is not active, it may have expired" are separate messages.

If Vercel itself pauses the project, none of this can run. `docs/run_instructions.md` tells the reader how to build and run the source locally, and that is the only fallback.

### Client framework and rendering

Sagar chose TypeScript with Three.js after an A/B test against Phaser 4, because it looked more polished and modern and has value as a portfolio project. Three.js draws a 3D factory floor from a fixed angled camera, and plain HTML handles menus, numbers, guidance text, charts and chat. The build produces one static site. The engine has no dependency on Three.js.

Three.js brings these requirements:

*   **The board reads state and owns no rules.** It draws whatever the engine reports and sends player actions back. No game logic lives in Three.js code, so the tests never depend on pixels.
*   **Readability is the acceptance test for the art.** In the A/B test, stacks began hiding crates at about 7 jobs. The camera stays fixed and angled, queues spread flat before they stack, and every queue has a count badge. The test is the one under Goals: within 2 jobs on a queue of 12 or fewer at 375 pixels wide, with numbers hidden.
*   **Models are built by code first.** Machines, crates, conveyors and the truck are detailed procedural models, so they add little to the file and agents can change them. Licensed model packs are allowed only if a model cannot be built this way, with source and license recorded.
*   **Clicking in 3D.** Tap and drag on the board use ray casting against simple hit shapes, not the detailed models.
*   **Numbers stay in HTML where they matter.** Metrics, station counts and guidance sit in an HTML layer, so they stay sharp at phone width and can be read by a browser test or a screen reader.
*   **A plain table view of the board.** It shows each station's jobs and cards as text, for accessibility and for when graphics fail. If the canvas cannot start on a machine, the app switches to this view and stays usable.
*   **Long queues.** A pile shows a few tokens and a count, so a growing push queue does not slow the game or cover the board.
*   **Touch and mouse.** Tap to move works as well as drag.
*   **Art limits.** Each asset's source and license is recorded. Batch experiments never start the 3D view.
*   **Device check.** The deployed link is checked early in Chrome, Safari and on a phone.

--------------------------------------------------------------------------------

## Alternatives Considered

### Product shape

#### Alternative A: A faithful digital copy of the class exercise

*   **Pros**: Closest to what students did in class. Solves the restart problem directly.
*   **Cons**: Teaches the rules but not when each method wins. A user makes no decision the plant can punish, so the lesson is told, not discovered.
*   **Reason for Rejection**: The brief asks for something dramatically better than the original, and grading rewards discovery and experiments. Hand play stays as the first activity instead of the whole product.

#### Alternative B: The original lesson, "pull protects you against misjudged capacity"

*   **Pros**: Simple claim, and it builds on the course's robustness law.
*   **Cons**: The first tests left out output and the queue outside the line. In `probe/probe3.py`, CONWIP never beat release on arrival on customer wait, though that may follow from the model. The largest reported gap came from running at exactly 100% load. The course's robustness law has been checked only through its equations.
*   **Reason for Rejection**: The recorded gate tests failed it. At equal output the cap's saving is 1% to 7% literal from output 0.62 up, a figure read after seeing the data, RT2 needed 30%, and RT4 found a cap recovers 31% to 63% literal and 35% to 64% none of the capacity the planner missed. The lesson is now the guard rail, with the conditions where pull loses.

#### Alternative C: Experiment workbench with no hand play

*   **Pros**: Least work, and all effort goes to the lesson.
*   **Cons**: Loses the link to the class exercise and does not solve the restart problem.
*   **Reason for Rejection**: Kept only as the fallback if hand play fails by Nov 21, since the workbench is part of the chosen design anyway.

#### Alternative D: Solo only, with no rooms

*   **Pros**: All six first reviewers preferred it. No server, access control or deletion rules, and no grading criterion directly rewards rooms.
*   **Cons**: A class cannot play together across devices, and there is no admin view for a professor running the exercise.
*   **Reason for Rejection**: Sagar chose to keep rooms, since the class use and future reuse are part of what he wants to build. The chosen design contains this version as its server free core, so the graded parts never depend on rooms.

#### Alternative E: Pass the laptop for groups

*   **Pros**: Team play with no network or server.
*   **Cons**: Not usable across rooms, no private group chat, and no admin overview.
*   **Reason for Rejection**: Does not meet the group play goals. Players can still share a screen in solo mode.

#### Alternative F: Vortex cycle time case, or a broad Lean and Toyota tour

*   **Pros**: Vortex has real case data and an existing simulator from Homework 5. Lean is rich and central to the course.
*   **Cons**: Vortex has already been built as homework, and making it clearer teaches the case but not a new lesson. Toyota's system covers about a dozen connected practices, and culture and teamwork cannot be simulated in a way that can be proven correct.
*   **Reason for Rejection**: Neither gave a single mechanism a user could discover by experiment.

### Client and rendering

The A/B test is at [Board Engine Comparison](https://claude.ai/artifact/SQ4tUdGMg11BhxVxtsB6rs).

#### Alternative G: Phaser 4

*   **Pros**: Scenes, input, animation helpers and sound are included. A flat board made queues easier to count in the A/B test.
*   **Cons**: 1.38 MB minified against 749 KB for Three.js. Its game structure makes it easier for rules to drift into game code. It is recent, so agents have less to draw on.
*   **Reason for Rejection**: Sagar compared both in the A/B test and chose Three.js because it looked more polished and modern and has value as a portfolio project. He accepted that Phaser's flat board was easier to count, and readability stays as Three.js's acceptance test.

#### Alternative H: PixiJS

*   **Pros**: Draws only, so rules stay separate easily, and art can be SVG.
*   **Cons**: Game feel and the look of the floor have to be built by hand in 2D.
*   **Reason for Rejection**: First chosen, then replaced by Three.js after the search for newer options and the A/B test. It was not part of that test.

#### Alternative I: React or Svelte with animated SVG

*   **Pros**: Sharp text at phone width and easy testing by reading the page.
*   **Cons**: Less game like, and many animated tokens can slow phones.
*   **Reason for Rejection**: Does not meet the goal of a modern, fun game look as well as a canvas does.

#### Alternative J: Other engines

*   **Pros**: Excalibur.js and melonJS are smaller and code based. KAPLAY is fast for prototypes. Cocos Creator and Defold are full engines. Rive gives strong animation.
*   **Cons**: Smaller communities, editor based work that suits agents less, or, for Rive, art made in an editor and no game engine. Newer WebGPU engines such as 2B2D and Haiku look early stage.
*   **Reason for Rejection**: None gave an advantage that outweighed these costs for this project. This comes from a search of mostly comparison blogs on 2026-10-31, not from trying them.

### Server and data

#### Alternative K: WebSockets for live play

*   **Pros**: Lower delay.
*   **Cons**: Connections are tied to one function instance and close at the function's maximum duration, so a long class risks a mass reconnect. State still needs a database, and the limits on the free plan were not confirmed.
*   **Reason for Rejection**: Play is turn based and tolerates 2 to 3 seconds of delay, so polling is simpler and easier to cap.

#### Alternative L: Server runs the engine and checks every move

*   **Pros**: A strong guarantee that no client can cheat or drift.
*   **Cons**: Spends free server CPU on every move, and the server would have to load method modules.
*   **Reason for Rejection**: The threat is curious classmates in a teaching game, and CPU per call may be the first free limit reached. The server checks seat and order only, and state hashes reveal drift.

#### Alternative M: One code for everything

*   **Pros**: The simplest thing for a student to type.
*   **Cons**: If one projected code enters any group, group chat is not private. A code also cannot hold scenario settings in 6 characters.
*   **Reason for Rejection**: Separate class, group and scenario codes keep one input box but make chat privacy testable. Scenario codes are lookup keys on the server, with share links as the no server route.

#### Alternative N: Store a table of random outcomes per seed

*   **Pros**: Easy to explain, and replay is exact.
*   **Cons**: Fixes one capacity, so sweeps and hidden capacity games would not stay linked. Reading past the end of a table can fail silently and look like overload.
*   **Reason for Rejection**: Computing values on demand from a hash stores nothing, works at any horizon and capacity, and throws an error on a bad index.

#### Alternative O: A standalone file or a second host for solo play

*   **Pros**: The second review found this protects grading, because a Vercel pause could outlast Dec 7. The app would still run from disk or another host.
*   **Cons**: A second build to test, which can drift out of step with the link, and more to maintain.
*   **Reason for Rejection**: Sagar wanted the project hosted online through one link, and he accepted the risk. It is managed by the usage guard and by building from source as the fallback.

--------------------------------------------------------------------------------

### Simulation and hosting alternatives

#### Alternative P: A different simulation model

*   **Pros**: A separate batch model without turn effects would be simpler to reason about. Queueing equations as the primary model would be exact within their assumptions and fast.
*   **Cons**: Hand play and experiments could disagree if they use different models. Equations cannot show a breakdown, a replayable seed or a single job's path.
*   **Reason for Rejection**: One engine keeps hand play and experiments consistent. The hand off setting removes the turn effect, and the equations serve as a check.

#### Alternative Q: Other free hosts and databases

*   **Pros**: Cloudflare and Supabase also offer free plans, and might have different limits.
*   **Cons**: Not evaluated.
*   **Reason for Rejection**: Sagar named Vercel and Turso as the example stack. No comparison was made, so this is a choice and not a finding.

--------------------------------------------------------------------------------

## Risks and Mitigations

| Risk | Mitigation | Accepted by the owner? |
| --- | --- | --- |
| No single claim survived the gate, which has now happened | The mapping path's outputs are recorded and building continues | Yes |
| The guard rail failed its test | The app and deck say "failed its test", and keep "exploratory" until a test passes. `docs/guard_rail_tests.md` says what the deck may say on each outcome. The map and the arithmetic stand either way | Sagar to accept with the tests |
| A Vercel pause takes down the whole app, possibly past Dec 7 | Usage guard, rooms off at 50%, build from source as the fallback | Yes, one link is his decision |
| A limit is used up by forgotten tabs or a guessing script | Polling stops on hidden or idle tabs. The failed guess limit now only bounds the rows a guesser writes, since a correct code always passes, so it does not stop a script. The free allowance is the real bound, watched through daily dashboard checks, with rooms switched off at 50% | Partly mitigated |
| Turso blocks the database at a limit | No batch outcomes stored, no writes on polls. Solo play has no dependency | Mitigated |
| A model error is found late | Hand traces, equation and simulation checks, a correctness fix path after the freeze | Mitigated |
| One group reads another's chat | Server side checks, direct API tests, chat ships only if they pass | Mitigated |
| Student names in a hosted database | Nicknames only, no ID numbers, nightly clearing. Privacy rules are assumed not to apply, by Sagar's assumption, not confirmed | Yes |
| Agents misread the project, for example as making coins | Definitions in `CLAUDE.md` and in every agent brief | Mitigated |
| The schedule slips | Exit checks and slip order. The dates assume Claude and its agents do the build | Yes |
| A queue cannot be counted in 3D | The readability test under Goals. Wider tables and lower stacks if it fails | Yes, with Three.js |

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Correctness:** the same seed, settings, versions and actions must give the same state hash in Chrome, Safari, a phone and Node. All engine arithmetic uses integers. Nothing in a method module can read the clock, the network, the page or a random source.
*   **Security and privacy:** database tokens, the instructor code and the clearing secret live only in Vercel environment settings. Players are identified only by hashed tokens. Chat and names are plain text and are deleted as described in "Data and deletion". Sagar assumes school privacy rules do not apply, which has not been confirmed. No student ID numbers are collected.
*   **Performance:** the 3D board holds 30 frames per second with 40 visible jobs on a phone Sagar names at the Nov 12 spike. One experiment cell of 5,000 rounds by 200 replications finishes within 30 seconds in a browser, without blocking the page.
*   **Size:** the site's first load stays under 5 MB, including art.
*   **Free limits:** one class of 40 students stays under 25% of each free limit, measured by the load test, whose 10 minute result is reported as an extrapolation. Solo screens make no function or database calls, except for server codes. Rooms switch off at 50% of any limit.
*   **Rollout:** no deploys during a class. Plant and rule versions are stored in every scenario and saved result, and a client on the wrong version is refused. Numbers in the deck are tied to a frozen engine tag.

--------------------------------------------------------------------------------

## Additional Resources

*   `docs/design/concepts_brief.md` and `docs/design/concepts_brief_review_2.md`: the decisions and review findings behind this design.
*   `docs/rule_table.md`: card ownership, the slide 37 reading and literal rule results.
*   `references/Final Project Brief.md`: the assignment.
*   `references/slides/Class 02 Instructor MRP and Kanban v3.pptx`, slides 21 to 38: the exercise.
*   `references/textbook/`, Iravani, section 15.9.3: single kanban mechanics.
*   `references/README.md`: an index of all course slides, workbooks and notes, with plain text versions in `references/text/`. The professor's workbooks in `references/models/` are independent sources for the oracle checks.
*   `references/notes/Quiz3_Complete_Notes.md`, section 10: CONWIP laws used as checks.

## Future Improvements

*   **Login modes:** "Continue as Student", asking for a name and ID number, and "Continue as Instructor", with a long login code. This would need a decision on storing ID numbers, and the professor must still be able to reach solo play and the demo without an account.
*   **Push that replans in the app:** it stays a gate sweep for now.
*   **More methods:** drum buffer rope, POLCA or a partial cap, added as modules.
*   **Different lines:** assembly points or parallel machines would need a change to the engine's station model, which this design does not cover.
*   **Real class data:** comparing how groups decide with what the model recommends.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

All paths are relative to this repository, `/Users/sagardevaraju/Workspace/ops-simulator/`. This folder is a git repository, tracked in the private `github.com/sagardevaraju/ops-simulator`, so "no engine change" can be shown by a diff. Stack: TypeScript, plain HTML with no framework, Vite, Three.js 0.187.0, uPlot for charts, `@libsql/client` and Vercel Functions. Tests use Vitest with V8 coverage and Playwright. ESLint and `dependency-cruiser` enforce boundaries, and `tsx` runs the load script. Screens use hash based routing. Versions are pinned in the lock file at setup, and tool behavior not yet checked is confirmed then.

### Stages, exit checks and cut rules

Two tracks run side by side after the gate. Sagar's review time is the limit, so the checks below come before speed. Nov 27 is the target and Dec 7 is the backstop.

| Stage | By | Solo and lesson track | Solo exit check | Multiplayer track | Multiplayer exit check |
| --- | --- | --- | --- | --- | --- |
| 1 | Nov 4 | Items 1 to 4 | Every rule cites a slide or is marked inferred. Sagar has done the hand traces himself and approved item 3 | | |
| 2 | Nov 10 | Items 5 to 7 and 46. Deck outline starts. Item 49 approved and run when Sagar decides | **Done 2026-10-31: no go by the recorded tests, mapping path recorded.** Item 49 does not hold Stage 3 | Item 45 | Project linked, databases created, automatic deploys off |
| 2 | Nov 12 | Nothing. The classmate paper round was cut by Sagar | None | Item 22 | CPU per call measured, dispatcher confirmed, phone named |
| 3 | Nov 15 | Items 8 to 16, the interface and local fake from item 21, the CONWIP and push part of item 42, and `tests/e2e/hash.spec.ts` | Those oracle checks pass. Hashes match in Chromium and WebKit | Items 17 to 21, on `spike/sync_test.html` | Two devices stay in sync. Access tests for these routes pass |
| 4 | Nov 18 | Items 23 to 25 | A new user commits, predicts, sees the reveal and retries with server functions blocked | Item 26 | Two groups commit, reveal and compare |
| 5 | Nov 21 | Items 27 to 30, 33 and 48 | Hand traces pass. Numbers readable on a phone. Sagar confirms hashes on real Safari and a phone. **Engine and method modules frozen and tagged at the end of this stage, including replay and action handling** | Items 31, 32, 34 and 47 | A saved code survives clearing. Two groups finish a guided game, and a dropped player does not stall it |
| 6 | Nov 24 | Item 39, deck complete from the frozen engine. Final art. Items 37 and 38 | Sagar explains the lesson from the link and deck alone, with server functions blocked | Items 35 and 36 | Chat access test passes. Measured usage recorded |
| | Nov 27 | Submit | Final link check | | |
| | Dec 7 | Backstop for anything that failed a check | Deadline, 4 PM | | |

A failed multiplayer check holds only the multiplayer track.

**Rules that hold throughout**

*   **No automatic deploys:** `vercel.json` turns off deployment on every push. A deploy is a deliberate step, after the graphics gate and never during a class. Item 45 confirms this holds on the real project.
*   **Graphics gate before hosting:** no deployed link shows the game until independent Fable UI and UX designer agents find no blockers or major findings in its graphics, as set out in `docs/goal.md`. Until then, multiplayer checks run locally on the API test harness or against the spike with no game in it. Multiplayer exit checks that need a deployed link wait for this gate.
*   **The solo track never waits on multiplayer, and the deck never waits on multiplayer.**
*   **Hard stop on server features:** items 17 to 21 may start after the gate, since they are the foundation. Items 26, 31, 32, 34, 35 and 47 do not start until the CONWIP and push oracle checks in item 42 pass. Kanban cases are due with items 25 and 33.
*   **Sagar's review order:** until item 42 passes, he reviews the engine and hand traces first. Items 17 to 21 get his review only for access tests.
*   **Gate closed:** the report records the mapping path, so interface and server feature work may start.
*   **Correctness fixes after the engine freeze:** a model error found later is fixed only through a new tag and version, and every deck number is then regenerated. Nothing else changes the engine after the freeze.
*   **Solo decision game failing its Nov 18 check:** solo work stops on anything else until it passes.

**If a stage slips, in this order**

*   Solo track:
    1.  Reduce effects and prop detail on the Three.js board. If the board is late, hand play runs on the table view (item 29) first.
    2.  Reduce "Check round" to rule messages.
    3.  Build 2 card and MRP with reduced art.
    4.  If hand play is failing its traces on Nov 20, ship CONWIP hand play only.
    5.  If that also fails on Nov 21, ship the experiment workbench and decision game (Alternative C), and add hand play before Dec 7, with its rewind. There is no stepper fallback, by Sagar's decision.
*   Multiplayer track, first cut first: art beyond the first pass, chat length and rate extras, the builder screen (share links remain), board detail in the admin view, synced hand play (item 47, with rooms still carrying the decision event). Group teamwork through the shared decision is kept as long as possible.
*   Never ship a chat that failed its access test.
*   **Never cut:** seeds, the test tab, the order stream, the solo decision game and the deck. Rewind ships with hand play.

**Sagar's position on the schedule:** he expects to meet these dates by building with Claude and its agents, and asked that the plan not be built around hours. The second review estimated this work well above what the dates allow for one person, and that estimate has not been tested. The exit checks and slip order above are how the plan reacts if the dates do not hold.

### Rules for every agent working on this

These go in `CLAUDE.md` and at the top of every agent brief:

*   The definitions at the top of this design. This is a production control teaching simulator. A job is a unit of work, and a penny is only the classroom's token for one. Nothing here makes, counts or models coins or money. Abstract cost and profit units in the model are allowed. Code and interface text say "job".
*   `src/core` imports only itself, and `src/methods` imports only itself and types from `src/core`. Neither imports third party packages.
*   The goal is a fun, interactive game that builds intuition and teamwork, and it never overrides model correctness.
*   Every rule cites a slide or is marked inferred. A passing test written by the same agent is not evidence of correctness. The independent checks are hand traces, course numbers and limiting cases.
*   Never show negative WIP. Flag utilization at or above 100%. Keep all times and rates in one unit.
*   Code writing agents use Sonnet or above, never Haiku. Review uses Opus.
*   Do not test against the production database. Do not deploy during a class.

### Target Files to Create/Modify

#### Stage 1, by Nov 4: rules and specs

##### 1. `docs/rule_table.md` (Modify)

*   **Type / Scope**: Reference.
*   **Proposed Changes**: Mark each trace as checked once Sagar has done the first 8 rounds by hand, and record any differences. Add rule ids and rows for fixed rate push, release on arrival and the order rules, marked inferred. Modules cite the rule ids.

##### 2. `README.md` (Create), `CLAUDE.md` (Modify)

*   **Type / Scope**: Documentation and agent instructions.
*   **Proposed Changes**: The definitions, how to run and test, and the agent rules above. `CLAUDE.md` is updated to match the glossary, including the plant's line lengths and abstract cost units, so agents do not misread the project.

##### 3. `docs/plant_spec.md`, `docs/module_contract.md`, `docs/data_model.md` (Create)

*   **Type / Scope**: One page specs.
*   **Proposed Changes**: The plant function and streams, the module contract with a paper sketch of 2 card to test it, and the data model, starting from the contract, round and schema in the Technical Plan. They fill in the open types, sketch all four methods under both hand off values, define free moves and wrong states in hand play, and need Sagar's approval. Done and approved. The plant spec's "Hidden capacity" section now follows the plan form, assumed, and its other gate points are listed in "Plan check after the gate".

##### 4. `package.json`, `index.html`, `vite.config.ts`, `tsconfig.core.json`, `tsconfig.web.json`, `tsconfig.server.json`, `.env.example`, `vitest.config.ts`, `playwright.config.ts`, `eslint.config.js`, `.dependency-cruiser.js` (Create), `.gitignore` (Modify)

*   **Type / Scope**: Project setup.
*   **Proposed Changes**: Scripts: `dev`, `build`, `preview`, `test` (only `tests/core`, `tests/methods` and `tests/oracle`), `lint`, `test:e2e` (against `vite preview`) and `test:api` (on the local harness in `tests/helpers/api_harness.ts`, with no server, account or network), and `test:load` (needs `-- --confirm`, and targets a preview deployment with the development database). `.env.example` lists `TURSO_URL`, `TURSO_TOKEN`, `INSTRUCTOR_CODE` and `CRON_SECRET`, with no values. `.gitignore` keeps `references/` and adds test output folders. A minimal `index.html` and `vite.config.ts` keep `build` working until item 16 replaces them.

#### Stage 2, by Nov 10: the gate

##### 5. `probe/gate_model.py` (Create)

*   **Type / Scope**: Python model, kept as a cross check.
*   **Proposed Changes**: Starts from `probe/probe3.py`, using the slide order from `probe/slide_rules.py` and the sequence in "The round", with `probe/round_contract.py` as the reference for the hand off values. Settings: line length, capacity per station, k successes per job, the hand off setting, an order stream, a separate release rate, job timestamps, keyed random values, and CONWIP and kanban rules, with kanban's raw loop releasing only when an order waits. It is written apart from the TypeScript engine. Its results are stored in `probe/results/gate_model.json`, listing cell, settings, means and standard errors, with the generating command. Vectorized code keeps runtime workable.

##### 6. `probe/gate_sweeps.py` (Create)

*   **Type / Scope**: Gate experiments.
*   **Done, under the approval hash.** Replanning starts after the warm up. Recorded tests move the planner's figure and hold SCV steady, and at load 1.00 the cap is sized from the planner's figure, the same one push uses.
*   **Proposed Changes**: Reported runs use 200 replications with 95% intervals, and exploration uses 50. Replication seeds come from the hash. Default horizon is 5,000 rounds with a 1,000 round warm up. Metrics are throughput, floor WIP, outside backlog, floor cycle time, customer wait and unfinished order ages. Each row runs under both hand off values. Above capacity, it reports growth rate and not a level. These are starting values, and Sagar approves them with the recorded tests. **Base plant:** three stations, k = 1, success chance 0.80, so plan capacity is 0.80 per round, with even release pacing and steady orders. Load is measured against true capacity. Simulation rounds fractional caps to the nearest card.

| Sweep | Line | Factors and levels |
| --- | --- | --- |
| Course robustness | 5 stations, success chance 0.05, so one job takes 20 rounds on average and rates scale by 0.05, horizon 200,000 rounds, work always available | Cap and rate at 10% steps, from 20% below to 20% above best value |
| E1 slack | 3 stations | Load 0.5, 0.7, 0.8, 0.9, 1.0 |
| E2b capacity error | 3 stations | Capacity error from -20% to +20% in 5% steps. Load at plan 0.9, 1.0, 1.1. Fixed rate at plan and at plan -10% (a margin planner). Caps 7 and 12 fixed, and reset after the error |
| Below plan demand, lumpy release | 3 stations | Load 0.7. Steady and random orders |
| E3 tight caps | 3 stations | Cap from 1 to 20 at load 0.8, 0.9, 1.0 |
| E4 cost ratio | Same as E2b | Ratio of floor cost to outside waiting cost, with and without the cost |
| E5 outage | 3 stations | Spare capacity 0%, 10%, 20%. Outage at Station 2 from round 2,000, for 8 and 20 rounds |
| Other lines | 5 stations, unbalanced 3 stations with one station at 0.70 | Repeat E2b's main row, with the bottleneck at each station |
| E6 kanban | 3 stations | Cards per loop from 1 to 6 |
| Push that replans | 3 stations | Replan every 10 and 50 rounds, resetting to the last measured output |
| Pairing | 3 stations | The E2b main row with shared and unshared plant values, to measure the noise saved |

##### 7. `docs/gate_report.md` (Create)

*   **Type / Scope**: Decision record.
*   **Proposed Changes**: First, before the sweeps run and committed to git: the tests of the claim, approved by Sagar. Afterward: their results, then every item in "Gate outputs required before Stage 3", which is this report's checklist.

#### Stage 3, by Nov 15: core

##### 8. `src/core/types.ts` (Create)

*   **Type / Scope**: Shared types.
*   **Proposed Changes**: Job, Card, Station, State, Module, PlantSettings, Scenario, Action, Summary, Metrics and Versions. Rates are integers in parts per million. Fields follow item 3.

##### 9. `src/core/rng.ts`, `src/core/plant.ts` (Create)

*   **Type / Scope**: Plant function.
*   **Proposed Changes**: `plantValue(plantVersion, seed, attempt, replication, stream, station, round)`, using the named hash and integer math only. Streams for service, breakdowns, orders, hidden capacity and release pacing. Seed normalization, with `007` and `7` treated as one seed. Throws on a bad index.

##### 10. `src/core/engine.ts`, `src/core/metrics.ts`, `src/core/replay.ts` (Create)

*   **Type / Scope**: Engine.
*   **Proposed Changes**: `runRound` as defined in the Technical Plan, following "The round", plus job timestamps, measured throughput, floor WIP, floor cycle time, outside backlog, customer wait and unfinished order ages, and `replay(settings, log)` returning state and a hash. Station order is an explicit array, and queues are first in, first out. Rewind is a log record.

##### 11. `src/core/validator.ts`, `src/core/scenario.ts`, `src/ui/shareLink.ts` (Create)

*   **Type / Scope**: Scenario handling.
*   **Proposed Changes**: One versioned validator, in two parts. Shape and limit checks are shared with the server, with stated limits: horizon up to 100,000 rounds, up to 10 stations, up to 100 cards. The built in 200,000 round course robustness check calls the engine directly and skips the validator, by Sagar's decision. It rejects impossible values. In the browser only, it warns at or above 100% utilization, with downtime included in capacity, and a separate seeded dry run warns on tight caps. Share links encode the full scenario in the link fragment, using the browser's `CompressionStream` and base64url. Replay links do the same with the action log. Browser support is checked at setup.

##### 12. `src/methods/index.ts`, `src/methods/push.ts`, `src/methods/conwip.ts` (Create)

*   **Type / Scope**: First modules.
*   **Proposed Changes**: The method list and the first two methods, with rule ids from `docs/rule_table.md`. Release on arrival is a setting of `push.ts`.

##### 13. `src/experiments/settings.ts`, `src/experiments/runner.ts`, `src/experiments/worker.ts` (Create)

*   **Type / Scope**: Batch runs.
*   **Proposed Changes**: Named settings that the deck cites, replications with intervals, and a web worker, falling back to timed chunks if a browser blocks it. Batch outcomes are never stored.

##### 14. `src/ui/testTab.ts`, `src/checks/*.ts`, `src/checks/fixtures/` (Create)

*   **Type / Scope**: Visible correctness checks.
*   **Proposed Changes**: Live results for conservation, best case as a bound, hand traces, measured Little's Law, the course's CONWIP and push figures, the seed checks, and replay hashes. Check logic and fixtures live in `src/checks/`, including `fixtures/traces/*.json` and `fixtures/hashes.json`. The tab and Vitest both use them, so the two cannot drift.

##### 15. `src/ui/experiments.ts`, `src/ui/charts.ts`, `src/ui/styles.css` (Create)

*   **Type / Scope**: Experiment screen.
*   **Proposed Changes**: uPlot sweep charts with separate axes where a growing line would flatten others, and the shared look.

##### 16. `vite.config.ts`, `index.html`, `src/entries/main.ts` (Create)

*   **Type / Scope**: The one site build.
*   **Proposed Changes**: A static site with all screens, deployed to Vercel, with hash based routing. Solo screens use the local fake and make no function calls, except to look up or save a server code. Later screens are added to `main.ts` as they arrive.

#### Stage 3, multiplayer track, by Nov 15

##### 17. `db/schema.sql`, `scripts/apply_schema.ts` (Create)

*   **Type / Scope**: Database schema.
*   **Proposed Changes**: The schema from "Data and deletion", as filled in by item 3, with indexes on polled rows. `scripts/apply_schema.ts` applies it to a database.

##### 18. `src/server/db.ts`, `src/server/auth.ts`, `src/server/codes.ts`, `src/server/limits.ts` (Create)

*   **Type / Scope**: Server helpers.
*   **Proposed Changes**: Database access, token hashing and checks, secure code generation from the alphabet in "Codes and access", session limits, rate limits and the rooms switch. Every read checks `expires_at`.

##### 19. `api/index.ts`, `spike/sync_test.html`, `src/server/routes/session.ts`, `lookup.ts`, `join.ts`, `action.ts`, `poll.ts`, `leave.ts` (Create)

*   **Type / Scope**: The dispatcher and first routes.
*   **Proposed Changes**: The routes as defined in "Server routes". Each later route adds a file in `src/server/routes/` and one line in the dispatcher.

##### 20. `api/cron/clear.ts` (Create), `vercel.json` (Modify)

*   **Type / Scope**: Nightly clearing.
*   **Proposed Changes**: Daily schedule, secret check, the one night extension for a session active in the last hour, explicit child row deletes, an assertion that no orphans remain, and a row in `clearing_runs`. `vercel.json` also holds the rewrite to the dispatcher and the security headers.

##### 21. `src/transport/transport.ts`, `src/transport/localFake.ts`, `src/transport/polling.ts` (Create)

*   **Type / Scope**: Transport.
*   **Proposed Changes**: `transport.ts` and `localFake.ts` belong to the solo track. `polling.ts` belongs to multiplayer, with the intervals in "Polling and free limits", stop rules, backoff and failure messages.

##### 22. `spike/hosting_notes.md` (Create)

*   **Type / Scope**: Spike record, Stage 2, by Nov 12.
*   **Proposed Changes**: Using a temporary `api/spike.ts` and a minimal `vercel.json` with the rewrite, which items 19 and 20 replace: measured CPU per call, whether a rewrite reaches one dispatcher, ESM imports in functions, the cron time zone, and the other Vercel and Turso facts still open. Sagar also names the reference phone here.

#### Stage 4, by Nov 18

##### 23. `src/ui/decisionGame.ts`, `src/ui/comparison.ts`, `src/ui/start.ts` (Create)

*   **Type / Scope**: Solo decision game.
*   **Proposed Changes**: Commit, predict, reveal and retry with a new plan figure, with the values in "Decision game", including the predicted miss, the free rerun, the guard rail panel, the same size sentence and the attempt strip. Lesson text follows "Lesson text" under "Decision game", with one state for each half of the lesson and a void state. In the finished game, the player reaches it after CONWIP hand play and the watched run of push, so they have seen both options. Before hand play exists, the game opens directly, and the Nov 18 check runs that way. The comparison shows output, floor WIP and customer wait against baselines with intervals, and no ranking. It includes typed decisions for the classroom fallback. Scoring uses the formula under Goals, with a private verdict on the objective. On the mapping path, it also shows the map from a static file generated from the frozen engine, with a button to rerun one cell. `src/ui/start.ts` holds the code box and its separate messages.

##### 24. `src/transport/simulatedGroups.ts`, `src/ui/adminView.ts`, `src/ui/adminDemo.ts` (Create)

*   **Type / Scope**: Simulated class and admin view.
*   **Proposed Changes**: Six scripted groups on the local fake. The admin view has an overview table, a health strip (each group's last sequence, age of last action, version and hash match), reveal control and projector mode, and the demo is the same screen labeled simulated.

##### 25. `src/methods/oneCard.ts` (Create)

*   **Type / Scope**: First plug in test.
*   **Proposed Changes**: 1 card, added with no engine or interface change, under either hand off value. If the contract has to change, it changes here, before more modules depend on it. Also modifies `src/methods/index.ts` and `docs/rule_table.md`.

##### 26. `src/server/routes/commit.ts`, `reveal.ts`, `adminLogin.ts`, `src/ui/liveRound.ts` (Create)

*   **Type / Scope**: Live decision round.
*   **Proposed Changes**: A shared group decision: any member proposes, teammates see it and discuss, and any member commits, with a visible notice. A group of one commits alone. A prompt asks the group to agree on why. Hidden commits, `admin/login`, a reveal by the admin only, and comparison computed in each browser. `join` is wired into `start.ts` here. Tests cover decisions staying hidden until reveal.

#### Stage 5, by Nov 21

##### 27. `src/board/board.ts`, `src/board/layout.ts`, `src/board/effects.ts`, `src/board/input.ts` (Create)

*   **Type / Scope**: Three.js board, adapted from `prototype/factory_floor_threejs.html`, which does not run as it stands.
*   **Proposed Changes**: Fixed camera, draws from engine state, and tap and drag by ray casting on simple hit shapes, which is new work. The prototype's own `Sim`, `UI` and hash are not carried over. `RoundedBoxGeometry` and `RoomEnvironment` come from the Three.js addons, and fonts are bundled locally. New work also includes outbound piles, card boxes and a second card type, and queues that spread flat before stacking. Includes smoke and sparks, stacks with counts, and reduced motion support. It is built from module `zones` and `tokens`, with a generic look for unknown tokens.

##### 28. `src/board/models/machines.ts`, `src/board/models/line.ts`, `src/board/models/jobs.ts`, `src/board/models/props.ts` (Create)

*   **Type / Scope**: Procedural models.
*   **Proposed Changes**: The press, robot arm, packer, conveyors, buffer tables, crate, card tag, truck and surroundings from the prototype, with queue tables widened if the readability test under Goals requires it.

##### 29. `src/board/tableView.ts` (Create)

*   **Type / Scope**: Fallback and accessibility.
*   **Proposed Changes**: A text view of each station's jobs and cards with buttons for moves, used if the 3D view cannot start or the board is late, so hand play can run on it.

##### 30. `src/ui/handPlay.ts`, `src/guidance/guidance.ts`, `src/guidance/checkRound.ts` (Create)

*   **Type / Scope**: Hand play.
*   **Proposed Changes**: Phase based guidance from `emit` events, rewind by log, breakdown control and "Check round", which names the first differing station in order 3, 2, 1 and cites the rule, using free moves. CONWIP hand play is required, and the other methods are optional. A tutorial plant at capacity 1 with no random breakdowns fires every rule within 12 rounds, and the player triggers Station 2's breakdown as in the slides.

##### 31. `src/ui/scenarioBuilder.ts`, `src/server/routes/scenario.ts` (Create)

*   **Type / Scope**: Scenario builder.
*   **Proposed Changes**: Settings form using the validator, share link, and save with a keep flag and delete, using the instructor code.

##### 32. `src/server/routes/admin.ts`, `results.ts`, `src/ui/adminBoards.ts` (Create)

*   **Type / Scope**: Admin access and boards.
*   **Proposed Changes**: The admin summary, remove players, reassign stations, lock joining, end a session, and save results by allow list. Each group's board opens from the overview. Refuses a client on the wrong app version.

##### 33. `src/methods/twoCard.ts`, `src/methods/mrp.ts` (Create)

*   **Type / Scope**: Remaining methods.
*   **Proposed Changes**: 2 card and MRP per slides, with hand traces. Also modifies `src/methods/index.ts` and `docs/rule_table.md`.

##### 34. `src/server/routes/status.ts`, `settings.ts`, `docs/usage_log.md` (Create)

*   **Type / Scope**: Usage guard.
*   **Proposed Changes**: A status route, called only when a code or room needs the server, so solo use makes no call, and a route to set the rooms switch. Room options show an unavailable message when it is off. Also a dated log of the dashboard checks.

#### Stage 6, by Nov 24

##### 35. `src/server/routes/chat.ts`, `src/ui/chat.ts` (Create)

*   **Type / Scope**: Group chat.
*   **Proposed Changes**: Member and admin access only, length and rate limits, plain text display, delivery through the combined poll (modifies the poll route), and the notice that the group and admin can read it.

##### 36. `tests/load/class_load.ts` (Create)

*   **Type / Scope**: Load test.
*   **Proposed Changes**: 40 simulated clients for 10 minutes on a preview deployment with the development database, behind a manual flag. Results replace the estimate in "Polling and free limits", reported as an extrapolation to 90 minutes.

##### 37. `docs/asset_licenses.md`, `docs/deploy_your_own.md`, `docs/preclass_checklist.md`, `docs/class_run_sheet.md` (Create)

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: Art and font sources, how someone deploys their own copy, a usage and health check before class, and a 90 minute class plan with time for teams to argue and discuss.

##### 38. `docs/run_instructions.md` (Create)

*   **Type / Scope**: Submission instructions.
*   **Proposed Changes**: The Vercel link, the repository, what each screen is for, and how to build and run the source locally if the link is unavailable. A clean clone must build and run solo with no environment settings and no `references/`. The assignment requires clear run instructions.

##### 39. `deck/` (Create)

*   **Type / Scope**: Standalone slide deck.
*   **Proposed Changes**: The seven required parts. Every app number cites a named setting in `src/experiments/settings.ts`, and each can be rerun as one cell. Recorded test numbers cite the Python record and are labeled as such. Final app numbers come from the frozen engine. Format chosen by Sagar before it starts. The outline:
    1.  **Concept:** the road picture. Push sets a pace and a cap sets a count. The two course laws.
    2.  **App:** hand play, the decision game and its reveal, experiments, the test tab and rooms.
    3.  **How the model represents it:** the plant, the round and hand off, the metrics and their boundaries, hidden capacity, and what is left out.
    4.  **Correctness:** course closed forms, the exact chains and separate simulator, Little's Law, and what looked wrong (mapping section 7). Arithmetic is named as arithmetic. Hand traces join this list only after Sagar has checked them himself, and his hand check of the first 8 rounds is still owed.
    5.  **Experiments:** the recorded claim and its failure, shown as a result and not hidden. Why 0.78, 1.19 and 1.69 are not evidence. The map's regions. Tests A and B, with their outcomes. A robustness row from `e2b_capacity_error`.
    6.  **What they teach:** the lesson, worded by the outcome table in `docs/guard_rail_tests.md`, around output 0.75 and when orders exceed capacity, with the approval form named. Until the tests pass, the deck says "exploratory". Most of the push side is arithmetic, and the deck says so.
    7.  **Managerial insights:** the insights in "Managerial insights", each as a decision, its condition and its cost, with its label.

#### Tests across all stages

##### 40. `tests/core/*.test.ts` (Create)

*   **Type / Scope**: Unit tests.
*   **Proposed Changes**: Plant values stay the same when the horizon grows, and stations 1 to 3 keep their values when the line grows to 5. Success rates fall within a stated interval of capacity, and values show no correlation across stations, rounds and replications. Validator cases and share link round trips. Due Nov 15.

##### 41. `tests/methods/contract.test.ts` (Create)

*   **Type / Scope**: Shared module suite, run on every module.
*   **Proposed Changes**: Due with each module. Conservation, purity, hand traces from `src/checks/fixtures/traces/` starting with `probe/slide_rules.py`, replay hash, and every rule having text and firing in a test trace. Each module runs under both hand off values, matching `probe/round_contract.py`. Traces are 8 rounds, checked by hand and not generated from the code they test.

##### 42. `tests/oracle/*.test.ts` (Create)

*   **Type / Scope**: Independent checks.
*   **Proposed Changes**: **By Nov 15, CONWIP and push:** output against the upper bound min(W/T0, p), W/6 up to 6 cards under literal CONWIP, W/3 up to 3 cards under None, and Little's Law within 1% on stable runs, using measured job times. Limiting cases: capacity 1 with no randomness, one card, zero load. **With items 25 and 33, kanban:** half speed under literal kanban at slide cards, full speed under None, full speed at literal with 1, 2, 2, 2 cards. **Named settings on the five station line only:** the equation check matches the Robustness tab's values and the course's CT = WIP + 4 exactly, and the simulation check agrees with these and with 22.32 within its tolerance. **Cross check:** deterministic and equation cases must match exactly. For 5 named cells, the 99% interval of the difference between TypeScript and `probe/results/gate_model.json` means must include zero.

##### 43. `tests/api/access.test.ts`, `tests/api/clearing.test.ts` (Create)

*   **Type / Scope**: Server tests against a development database.
*   **Proposed Changes**: Each case is due with its route: refusal for group A reading B's board or chat, a player on admin routes, an expired token, a fourth seat, decisions before reveal, a wrong version, a guessing rate limit, and a cron call with no secret. Clearing deletes unsaved data, extends a session active in the last hour, keeps saved data and leaves no child rows.

##### 44. `tests/e2e/hash.spec.ts`, `tests/e2e/*.spec.ts` (Create)

*   **Type / Scope**: Browser tests.
*   **Proposed Changes**: `hash.spec.ts` by Nov 15: golden state hashes read from the test tab. Solo journeys by Nov 18 and Nov 21, and room journeys with their items. CUJs 1 to 5 in Chromium and WebKit, with polling failures injected for CUJ 5. Solo play with all server functions blocked. Numbers readable at 375 pixels wide, 30 frames per second with 40 visible jobs, a 30 second experiment cell, and a first load under 5 MB.

#### Added items

##### 45. No files. Provisioning

*   **Type / Scope**: Accounts and settings, in Stage 2, by Nov 10, because the hosting spike (item 22) is the first thing that needs them. Moved from Stage 1 by Sagar on 2026-10-31.
*   **Proposed Changes**: Create the Vercel project and link the repository, create production and development Turso databases, and set environment settings. Sagar owns the accounts.

##### 46. `docs/design/push_pull_simulator_design.md` (Modify)

*   **Type / Scope**: Carrying gate results forward, in Stage 2.
*   **Proposed Changes**: Done 2026-10-31: the gate outputs are in "Operations Model and Lesson", and "Plan check after the gate" names what went stale. A fresh reviewer still checks the plan against them before item 8.

##### 49. `docs/guard_rail_tests.md`, `probe/guard_rail_tests.json`, `probe/guard_rail_sweeps.py`, `probe/test_guard_rail.py` (Create)

*   **Type / Scope**: The lesson's own recorded tests, Stage 2, no date. They do not hold Stage 3.
*   **Proposed Changes**: Test A and Test B, on a new seed, written before any data and refused until Sagar's committed approval line exists. After his approval, run them, record the result in the doc, and set the lesson's text from its outcome table.

##### 47. `src/ui/groupPlay.ts` (Create)

*   **Type / Scope**: Synced hand play, Multiplayer, by Nov 21.
*   **Proposed Changes**: Guidance limited to a player's own stations, seats by player count, a shared board from the action log, leave and rejoin, and any member rewinding with a notice. Teammates see each other's moves, so the group learns together.

##### 48. `src/ui/pushDemo.ts` (Create)

*   **Type / Scope**: Watched run of push, solo track, by Nov 21.
*   **Proposed Changes**: A 30 round auto played run of push at the plan rate, on the same board, with play, pause and a one line takeaway. It runs on the table view if the board is late.

### Verification Plan

*   **Compilation/Build**: `npm run build`.
*   **Unit Tests**: `npm test`, covering core, methods and oracle checks.
*   **Static Analysis & Linting**: `npm run lint`, with `dependency-cruiser` enforcing the import rule above, and a lint rule banning `Math.random`, `Date` and `Math.log` in `src/core` and `src/methods`.
*   **Test Coverage Requirement**: 90% branch coverage of `src/core` and `src/methods`, and every rule firing in a test. Coverage is not used elsewhere as evidence of correctness.
*   **E2E/Integration**: `npm run test:e2e` against `vite preview`, and `npm run test:api` on the local harness in `tests/helpers/api_harness.ts`, with no server, account or network. `npm run test:load -- --confirm` is run once, by hand, on a preview deployment.
*   **Plug in test**: adding `oneCard.ts` changes only the new module, its fixtures, one line in `src/methods/index.ts` and its rows in `docs/rule_table.md`, shown by a git diff.
*   **Human checks that no agent can do**:
    *   Sagar checks the first 8 rounds of each method by hand and can explain the lesson without notes.
    *   Someone counts a queue with numbers hidden, on a real phone.
    *   The deployed link is opened as a new visitor in Chrome, in Safari and on a phone.
    *   Two real devices finish a guided game in one room.
    *   Sagar compares golden hashes on real Safari and on the named phone, and checks the frame rate there.

--------------------------------------------------------------------------------

*Drafted with EGM*
