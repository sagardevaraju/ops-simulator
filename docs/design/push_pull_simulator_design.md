# Push and Pull Production Control Simulator

*   **Author:** Sagar Devaraju
*   **Status:** Draft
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
*   **Gate:** the Nov 10 review of test results that decides the lesson. **Stage** means a phase of the schedule, listed under "Stages, exit checks and cut rules".
*   **T0, W, SCV, loop:** T0 is raw process time, the time a job takes with no waiting. W is work in process, or the card count under CONWIP. SCV is squared coefficient of variation, a measure of variability. A loop is the path one kanban card travels before it can be used again.

A user learns the rules of 2 card kanban, 1 card kanban, CONWIP and MRP by playing them. The user then commits to a release rate or card cap for a plant whose true capacity is hidden, predicts the result, and compares it with other choices on the same machine luck. One person can do all of this alone, with no login and no server calls apart from looking up or saving a server code. Everything is served from one Vercel link. A class can also play in groups of 1 to 3 through class and group codes, with an admin who sets up the session, sees every group, and shares a private chat with each group.

The project is graded mainly on whether the operations lesson is important and whether the model is correct. The software exists to serve those two things.

## The Problem

**The class exercise is hard to recover from.** Students move physical coins and cards to represent jobs and authorizations. When a team gets confused about where it went wrong, it has to start again from scratch. There is no record of what happened and nothing to point at the first mistake.

**The exercise can only show a few rounds.** A team can play a handful of rounds of each system, once, on a good day for the plant. It cannot compare the systems on the same luck, run hundreds of rounds, or try a different card count without resetting the table. So the question that matters most to a manager is hard to answer by hand: when does each system win, and what does it cost?

**The obvious version of the lesson is not supported as stated.** Early tests suggested that pull protects a plant against misjudged capacity. In `probe/probe3.py`, one unchecked probe on one balanced line, CONWIP never beat releasing every order on arrival on customer wait. That result may follow from the model, since releasing earlier cannot make a job ship later when no cost is attached to floor WIP. It does show that a cap does not create capacity and that it moves the queue off the floor. A cap that was too tight also produced a growing queue in that probe. This product must let a user discover that kind of tradeoff by making a decision with real consequences, not by reading it.

**The solution** has three parts that share one engine:

1.  Hand play with rewind and checking, which removes the restart problem.
2.  A decision game and experiments, which carry the operations lesson.
3.  Group play with an admin, which lets a class run it together.

## Goals

**Operations lesson and model (graded first)**

*   Teach one bounded claim about push, pull and capacity error, including the conditions where pull loses, or, if none survives, a map of where each method wins. The wording is frozen from test results at the Nov 10 gate.
*   Every rule in the app cites a slide or is marked as inferred, as recorded in `docs/rule_table.md`.
*   The app has a visible test tab. It shows conservation of jobs and cards, throughput against its upper bound, min(W/T0, p), where p is the bottleneck rate, hand traces from the slides, Little's Law using measured job times, and replay checks.
*   Every number in the deck can be reproduced from a named setting in the app.

**Discovery**

*   A user commits to a release rate or card cap, and predicts the result, before the hidden capacity is revealed.
*   A user can retry on a new plant and can see where their choice beats, ties or loses to baselines on output, floor WIP and customer wait.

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

*   A method is one module following a fixed contract. Adding a new method changes no engine or interface code, shown by an empty git diff outside the new module, its test fixtures and one line in `src/methods/index.ts`. 1 card is the first real test, and push that replans is a later plug in test if an experiment needs it.

**Look and feel**

*   The look of a modern, fun game is Sagar's preference, and he judges it. It uses custom or licensed art for job tokens, cards, machines and the factory floor. At 375 pixels wide on a real phone, a tester with numbers hidden is within 2 jobs on a queue of 12 or fewer, and always sees the count badge with numbers on.
*   Scores reward prediction accuracy and never speed. The reveal privately shows whether the decision met the objective, with no ranking between groups.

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
*   Make to stock, unless the gate adds it. All jobs are made to order, which the gate must state as a condition of the claim.
*   Using an LLM while the app runs, for example to write explanations.
*   Stopping a determined student from finding hidden capacity in their browser.
*   A permanent hosted service. The project documents how someone can deploy their own copy.

## Open Questions

*   **The lesson and its model**: the final claim and the decision round are gate outputs, listed in "Operations Model and Lesson".
*   **Turn order effect**: 1 card and 2 card run at half speed (0.5 jobs per round against 1.0) under the literal slide rules, and CONWIP does not. The hand off setting has to show how much of this is real card shortage and how much comes from the game's turn order. This and the two questions below are gate outputs.
*   **Capacity and variability**: the current model changes both together. The gate chooses how to separate them.
*   **First stage form**: hand play with "Check round", or a stepper where the app moves and the user predicts the next state.
*   **Hosting facts to confirm**: pause scope and period of Vercel limits, CPU per call, how Turso counts scanned rows and index writes, how a Turso block clears, and whether database backups keep deleted data.
*   **Terms for reuse**: whether Vercel Hobby's non commercial, personal use terms cover Prof. Watson reusing a hosted copy.
*   **Deck format**: PowerPoint or another slide format, chosen before the deck starts.

## Critical User Journeys (CUJs)

### CUJ 1: The grader explores alone

*   **Given**: Prof. Watson has the Vercel link and the deck, with no other people available.
*   **When**: He plays a short guided game, commits to a cap on a hidden capacity plant, predicts the result, sees the reveal, retries on a new plant, opens the test tab and opens the admin demo.
*   **Then**: He reaches the lesson and sees the correctness checks and a simulated class, with no server functions needed. Numbers he recreates match the deck.

### CUJ 2: A stuck team recovers

*   **Given**: A player is partway through a hand played game and the board looks wrong.
*   **When**: The player presses "Check round", then rewinds to the named point.
*   **Then**: The app names the first station that is off and the rule involved. Play continues from there with no restart. In a room, a rewind needs a second member's agreement and is not available after a decision is committed.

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
*   **Then**: Players see that rooms are unavailable and that their game is safe on their device. They can continue locally and copy a replay link. The admin can type group decisions into the local comparison screen and finish the round from the seed.

### CUJ 6: A developer adds a new method

*   **Given**: The project is reused later and someone wants to add a method such as drum buffer rope.
*   **When**: They write one module following the contract and add its fixtures.
*   **Then**: The shared test suite runs on it, it appears in batch experiments, and no engine or interface code changes beyond one line in the method list. Hand play and guidance appear only if the module declares support for them.

--------------------------------------------------------------------------------

## Operations Model and Lesson

This is the graded core of the project, so it comes before the software. It fixes the shape of the model now. Items marked **gate output** are filled in from `docs/gate_report.md` at the Nov 10 gate. Interface and server feature work in Stage 3 cannot begin until the report records a go, or records the mapping path described below.

### The claim and the course law it builds on

The project builds on two laws from the course (Week 06 deck):

*   **CONWIP Efficiency (slide 47):** for a given level of throughput, a push system has more average WIP than an equivalent CONWIP system, and so longer average cycle time.
*   **CONWIP Robustness (slide 49):** a CONWIP system is more robust to errors in WIP level than a pure push system is to errors in release rate.

**What is new here.** The course notes state the boundary: orders can accumulate outside a capped line, customer time includes that wait, and a cap can be too low. This project lets a user discover where those laws stop helping. A user sets a rate or cap without knowing true capacity, then sees floor results and customer results side by side. The first probe suggests the floor and customer views can disagree sharply, but that probe is unchecked and did not test the robustness law, since its push line had no release rate that could be wrong.

**Candidate claim, gate output:** a WIP cap does not create capacity. It moves the queue off the floor and lets output follow true capacity without anyone knowing it, and you pay in lost output and customer wait if the cap is too low. Two parts hold by how the model is built, so they cannot count as evidence: a cap does not create capacity, and it moves the queue off the floor. The gate confirms, narrows or replaces this wording, and states its conditions.

**How the claim can fail.** Before the sweeps run, `docs/gate_report.md` records what result would support the claim: the named comparison, the metric, the setting and the interval needed. Before the sweeps, each expected result is classified as analytic (follows from arithmetic) or empirical (needs simulation), and only empirical results count. The recorded tests aim at loads near 100% and at tight caps, where queueing effects appear, and consider a standing backlog that makes the release rate matter.

*   **Go:** the recorded tests are met.
*   **No go:** the single claim is dropped and the project takes the mapping path. A no go does not stop the project. The report records the mapping path's own outputs: the plants and metrics in the map, what counts as a clear region for each method, and at least one managerial insight it supports. Interface work starts once those are recorded, with the decision game, hand play and multiplayer unchanged. No interface work starts while neither a go nor this record exists.

### Units and the line

*   All times are in rounds, and all rates are jobs per round.
*   Hand play uses three stations acting in the order 3, 2, 1. Batch experiments may use other line lengths.
*   Capacity is the long run jobs per round a station can finish, including downtime.
*   With three stations under the literal turn order at capacity 1, a job takes 5 rounds from start to ship and 6 from release to ship, since a released job waits a round in Station 1's pile. Measured under literal CONWIP, output is W/6 up to 6 cards and then 1.0 per round. At capacity p below 1, raw time from start is 3/p + 2 (derived by hand, not yet measured). The hand off setting changes these figures. The test tab treats best case throughput as an upper bound on output, using the bottleneck rate p, and states which T0 it uses.

### Metrics and their boundaries

| Metric | Starts | Ends | Notes |
| --- | --- | --- | --- |
| Throughput | n/a | n/a | Jobs shipped per round, measured after a stated warm up |
| Floor WIP | Job released to the line | Job shipped | Includes Station 1's inbound pile, since a released job holds a card there |
| Outside backlog | Order arrives | Job released | Not floor WIP |
| Floor cycle time | Job released | Job shipped | Measured from job timestamps |
| Customer wait | Order arrives | Job shipped | Measured from timestamps. Unfinished orders and their ages are reported separately, so a growing queue is not hidden |
| Load | n/a | n/a | Order rate divided by the lowest station capacity, called utilization in the slides. Flagged at or above 100%. A binding cap can create overload below 100%, so a backlog that keeps growing is also flagged |
| Floor queue cost | n/a | n/a | Gate output, see "The cost of a floor queue" |

Little's Law (WIP = throughput x cycle time) is a check against measured job times, and it is not used to calculate them. When a queue is growing, the app reports the growth rate and not a steady value.

### Release rule by method

This table is the one list of methods. Fixed rate push and CONWIP carry the decision game.

| Method | When a job is released | What the user controls | Source | Built as | Batch comparisons | Hand play and guidance |
| --- | --- | --- | --- | --- | --- | --- |
| Fixed rate push | At the planned rate. In the course's test, work is always available. With an order stream, only if an order is waiting (inferred), so a rate can flood the floor only when orders also exceed true capacity | Release rate | Week 04, slide 52: control release rate, observe WIP | Module | Yes | No |
| Release on arrival | As soon as an order arrives | Nothing, used as a baseline | Inferred, from `probe/probe3.py` | A setting of fixed rate push | Baseline | No |
| CONWIP | When a card is free and, with an order stream, an order is waiting (inferred) | Card count | Class 02, slides 33 and 34. Week 04, slide 52: control WIP, observe throughput | Module | Yes | Yes |
| 1 card kanban | When Station 1 has a free card and stock. Order rule is a gate output | Cards per loop | Class 02, slides 30 and 31 | Module | Gate output | Yes |
| 2 card kanban | When Station 1 has a free move card. Order rule is a gate output | Cards per loop | Class 02, slides 26 to 28 | Module | Gate output | Yes |
| MRP | By the 8 round schedule on slide 37 | Nothing | Class 02, slides 36 and 37. Reading inferred in `docs/rule_table.md` | Module | Gate output, since it stops after 8 rounds | Yes |
| Push that replans | The release rate is reset every N rounds (inferred) | Replan interval | Inferred | Module, only if an experiment needs it in the app | If built | No |

### Decision game

*   **Menu:** push with a release rate, or CONWIP with a card cap.
*   **What the user is told, gate output:** the order rate and pattern, a stated plan figure for capacity and how far it may be wrong. True capacity stays hidden until the reveal. Orders at or above planned capacity are the starting point, so a wrong rate has a real consequence. The gate may replace this with the region its tests aim at.
*   **What the user predicts:** throughput and customer wait, gate output.
*   **Objective, gate output:** a stated goal with a floor WIP limit or cost and a customer wait target, so no single setting wins on every metric.
*   **Baselines always drawn:** push at the plan rate, release on arrival, and two CONWIP caps set by the gate for that plant. They appear even if every group picks the same thing.
*   **Horizon, gate output:** fixed for the game, because customer wait in a growing queue depends on run length. The reveal also has a time budget.
*   **Reveal:** shows the shared seed result and an interval over many seeds, so one path cannot teach luck. It privately shows whether the decision met the objective.

### Experiments the app ships

The gate may drop or reword any of these. Each one is a named setting that the deck can cite. "Possible insight" is a hypothesis to test, not a finding.

| # | Question | What varies | Possible insight | Evidence so far |
| --- | --- | --- | --- | --- |
| E1 | When does push equal pull? (Week 04, slide 54) | Orders against capacity | With enough slack a cap never binds, so the choice of method hardly matters | One probe row |
| E2a | Which mistake hurts more on the course's own terms? (Robustness law) | Rate or cap, 20% either way around its best value, with work always available | A wrong cap costs little, and a rate set too high costs far more | Course equations, table below |
| E2b | What changes when capacity is misjudged and orders matter? | Capacity error from 20% below plan to 20% above, with orders at or above plan | A cap finds true capacity with no one knowing it, while a rate above capacity floods the floor. Customer wait may tell a different story. Above capacity, the result may be mostly arithmetic | Not tested |
| E3 | How tight is too tight? | Card count against capacity | A slightly larger cap can remove most of the harm at nearly the same floor WIP | One probe row |
| E4 | When is a queue outside the line worth it? | Floor queue cost, cost of outside waiting, or how late orders can change | Pull wins past a stated break even, reported as a condition and not as a discovery | Not tested |
| E5 | What does a breakdown really cost? | Spare capacity, outage length | Pull changes where the pile sits, and recovery depends on slack | Earlier result withdrawn as mostly arithmetic |
| E6 | How many cards does a kanban loop need? | Cards per loop, hand off setting | Cards must cover rate times loop time at the very least, and real variability needs more. Size a cap from its throughput curve | Literal traces show the half speed. The cause is not separated yet |

### The course's robustness test, worked by hand

The Robustness tab in `references/models/In_Class Queueing Models - All Models v2.xlsx` varies each control by 20% either way, with five stations, process time 1, SCV 1 and holding cost 1. Its profit equations are blank in this copy. Profit = 100 x throughput minus 1 x WIP reproduces both optimal values the tab lists, a cap of 16 and a rate of 0.776, so this formula is an inference. The figures below use the course's CONWIP equation (TH = W / (W + 4)) and open line (WIP = 5r / (1 minus r)).

| Error | CONWIP cap | CONWIP profit | Push rate | Push profit |
| --- | --- | --- | --- | --- |
| -20% | 12.8 | 63.4 | 0.621 | 53.9 |
| -10% | 14.4 | 63.9 | 0.698 | 58.3 |
| +0% | 16.0 | 64.0 | 0.776 | 60.3 |
| +10% | 17.6 | 63.9 | 0.854 | 56.2 |
| +20% | 19.2 | 63.6 | 0.931 | 25.4 |

Profits use unrounded rates (0.776 x 1.2 = 0.9312). Push loses more than half of its profit when the rate is 20% too high, while CONWIP moves from 64.0 to 63.6. This illustrates the law. It is not the new part of the project, because these equations have no capacity error and no customer queue. E2b tests that.

The test tab has two checks. The equation check evaluates the course's equations and must match this table. The simulation check runs the engine in a stated setting close to the equations (low success chance per round, no hand off wait, whole cards) and must agree within a tolerance set at the gate.

### The cost of a floor queue

Without a reason to prefer a queue outside the line, push wins on customer wait by construction: releasing earlier cannot make a job ship later. A floor queue cost is a stated cost per job on the floor in the objective. It must not decide the winner by assumption, so the gate must:

*   Justify it from a slide or a named example. The course's own holding cost of 1 against profit of 100 is the first candidate, but it comes from a model with no customer queue, so using it here is an assumption the report must state. Obsolescence or a late change of order mix are the alternatives.
*   Put a stated cost on outside waiting in the same units, because a crossover is otherwise guaranteed.
*   Report a break even, for example "pull wins once floor WIP costs more than X", instead of one chosen cost. Check X for plausibility against a named example, and report it as a condition, not as a discovery.
*   Show every result with and without the cost.

### Managerial insights

The deck states each insight as a decision, the condition it holds under, and what it costs. These candidates come from E1 to E6 and stand only if the experiments support them:

*   When a plant has real slack, spend effort on capacity and variability before the release method.
*   If you do not trust your capacity estimate, a cap protects the floor, but it does not protect the customer.
*   If you use a cap, size it from its throughput curve and check it when capacity changes. Rate times raw loop time is only a floor: in the course's model, 0.8 per round needs 16 cards, not 4. A cap set too tight looks like a capacity problem.
*   A shorter floor cycle time can hide a longer customer wait, so measure from order arrival.

### If the claim fails at the gate

If the sweeps do not support a single claim, the project maps where each method wins, which the assignment lists as an example question ("when a pull system outperforms a push system"). The decision game stays: the user commits and predicts, then sees which method wins on each metric at that plant, and over a map of many plants. The lesson changes to fit the results, never the reverse.

### Gate outputs required before Stage 3

`docs/gate_report.md` must supply each of these, which are then copied into this section:

*   The recorded tests of the claim, classified as analytic or empirical, and their results
*   The final claim and its conditions, or the mapping path's own outputs
*   The order rate and pattern, the warm up and the horizon
*   How capacity and variability are separated
*   The value of the hand off setting for the decision game, baselines and experiments
*   Pacing of fixed rate release (even or random), and the order rule for kanban
*   Whether finished stock is modeled
*   The decision event's stated plan, objective and predicted quantities, and the two CONWIP baseline caps
*   The floor queue cost and outside waiting cost, the break even, and results with and without them
*   Which kanban methods join comparisons, and whether MRP does
*   The final list of experiments, and a reveal time budget
*   The tolerance for the simulation check, and the setting behind the course's 22.32 hour push cycle time
*   How much pairing reduces noise, and hand play against the stepper as the first activity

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
value = hash(plantVersion, seed, attempt, replication, stream, station, round)
```

*   Streams are separate for service, random breakdowns, orders and hidden capacity.
*   A station succeeds in a round when its value is below its capacity threshold. A plant at capacity 0.72 is therefore the 0.80 plant with some successes removed, so runs at different capacities stay linked.
*   Admin breakdown windows are added to random ones. An index out of range throws an error.
*   All arithmetic is on integers and rates are stored as parts per 1,000, because floating point sums caused an order to slip a round in the review's hand check, and functions like `Math.log` may differ by browser.
*   The app's wording is "same machine luck at each station and round". A good draw on an idle station is wasted, so methods with the same seed do not get identical outcomes.
*   Each attempt in the decision game uses a new seed and hidden capacity derived from the session seed and attempt number.

### Engine and method modules

The engine owns the round order, order stream, plant values, job timestamps, metrics and action log. It stores every method's board as data. A method is a plain object with no rule language and no plugin loader:

```text
id, version, supports: { batch, handPlay, guided }
params          names, ranges, validator, and which one is the decision
zones, tokens   layout and art keys, with a generic fallback
initialState(params)
release(state, orders)
stationTurn(state, station, cell, emit)    the correct turn, as a pure function
endOfRound(state, cell, emit)              optional, for steps after the station loop
invariant(state)
rules           rule id, text, slide citation or "inferred"
```

*   Modules have no access to the network, page, clock or random numbers.
*   `emit` reports each phase of a turn. Guidance, "Check round" and rule prompts all read those events, so each rule is written once. In batch runs `emit` does nothing, which keeps long runs fast.
*   Legal moves are not listed separately. A player's turn is accepted when it reaches the same end state as `stationTurn`.
*   Queues are first in, first out, and the engine decides which job moves. Player move order is not part of a job's identity or the state hash, so it cannot change a result or raise a drift flag.
*   Build order: push and CONWIP, then 1 card as the first real plug in test, then 2 card and MRP. Push that replans comes last, as a further plug in test, and only if an experiment needs it in the app. All four classroom methods ship.

### Hand off setting

The turn order 3, 2, 1 creates a wait between stations, so a job finished by one station cannot start at the next until the following round. A one card loop therefore takes 2 rounds. The hand off wait is an engine setting with two values. **Literal** is that wait, and is always used in hand play, to match the slides. **None** lets a job or card move on within the round, which removes the wait. Modules never see this setting. Experiment E6 reports both. The gate decides which value the decision game, baselines and other experiments use, and the on screen text explains the half speed once its cause is measured.

### Screens

| Screen | Purpose | Needs server |
| --- | --- | --- |
| Start | One code box, player count, method choice | No, except for server codes |
| Hand play | Board, guidance, rewind, "Check round", machine breakdown | No |
| Decision game | Commit, predict, reveal, retry | No |
| Experiments | Sweeps on named settings, with reproducible results for the deck | No |
| Test tab | Conservation, best case, hand traces, measured Little's Law, replay hashes | No |
| Admin demo | The admin view with simulated groups, labeled simulated | No |
| Scenario builder | Settings, validator, share link, save for a code | Only to save a code |
| Admin view | Overview, boards, health strip, reveal, group chats, projector mode | Yes |

The admin demo and the live admin view are the same screen on different transports.

### Group play on the server

The server is an ordered action log with membership checks. It does not load method modules or run the engine.

*   Each action has an identifier made by the client, and each (group, sequence number) is unique. On a conflict, the client reloads and replays.
*   Clients replay the log through the engine. A state hash lets the admin view spot a group that has drifted.
*   Each action record also carries a small summary from the client: round, WIP and shipped count. The admin overview reads these in one light call. They are for display only, and the state hash exposes a wrong one.
*   A rewind is a new record, not a deletion. It needs a second member's agreement, or passes after 20 seconds with no objection, and is not allowed after a commit.
*   Machines are assigned by a fixed rule per player count. A teammate can take a station idle for about 30 seconds, and the admin can reassign it.
*   Commits are hidden from other groups until the admin's reveal. Results are computed in the admin's browser from seed, settings and decisions.
*   Versions are pinned per session, and a client on the wrong version is refused.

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

*   One combined poll checks a version number on one indexed row and returns a short reply when nothing has changed.
*   Poll every 2 s on the group's active turn and every 5 s otherwise. The admin makes one summary call every 5 s.
*   Polling stops when a tab is hidden, after 10 minutes without input, or when a session ends. It backs off after errors. A poll never writes.
*   Sessions are limited to 90 minutes of polling and 30 groups. A stored counter refuses new sessions beyond 2 full sessions a month, and a switch turns rooms off. Failed code lookups, joins and chat posts have rate limits.
*   Estimate, unmeasured: 12 to 20 polls a second for 40 students, or about 67,000 to 108,000 calls in 90 minutes, before actions and chat. Polls do not write, so the stored counter cannot see poll volume, and the dashboards are the check.
*   Batch outcomes are never stored.
*   Development and tests use a separate database, never the production one.
*   **Usage guard:** Sagar checks the Vercel and Turso dashboards before each class, and daily from the day functions go live until Dec 7. He switches rooms off at 50% of any limit, so the rest of the allowance stays available for the graded parts. After submission, rooms stay off unless a class is booked. Automated tests never run against the production deployment, apart from the one planned load test, whose script has a manual guard.

### Data and deletion

Tables: `codes`, `scenarios`, `sessions`, `groups`, `members`, `actions`, `chat_messages`, `saved_results`.

*   Every record has `expires_at`, checked on every read, so expired data stops being visible even if a clearing job fails. The nightly job only reclaims rows.
*   Activity means an action or chat message, never a poll, so a forgotten tab cannot keep data alive.
*   Unsaved data expires at the next 3 AM Central. A session with an action or chat message in the last hour at that time gets one more night, and this repeats only while real activity continues. "End session" deletes names and chat at once.
*   Saving copies an allow list to `saved_results`: generated labels such as "Group 7", decisions, numeric predictions and outcomes. It holds no names, chat or action log.
*   The Vercel cron runs once a day near 3 AM Central, on a fixed schedule that may drift an hour with daylight time (time zone to be confirmed in the hosting spike). Expiry checks on every read make that harmless. Child rows are deleted explicitly and the job records its counts for the admin view.

### Failure behavior

After three failed polls, players see that rooms are unavailable and their game is safe on this device. They can continue locally and copy a replay link. New sessions are refused with a clear message. The admin can type decisions into the local comparison screen and finish from the seed. "Server unreachable", "group full", "wrong format" and "this code is not active, it may have expired" are separate messages.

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
*   **Art limits.** Each asset's source and license is recorded. Batch experiments never start the 3D view, and further art work waits until the lesson gate is passed.
*   **Device check.** The deployed link is checked early in Chrome, Safari and on a phone.

--------------------------------------------------------------------------------

## Alternatives Considered

### Product shape

#### Alternative A: A faithful digital copy of the class exercise

*   **Pros**: Closest to what students did in class. Solves the restart problem directly.
*   **Cons**: Teaches the rules but not when each method wins. A user makes no decision the plant can punish, so the lesson is told, not discovered.
*   **Reason for Rejection**: The brief asks for something dramatically better than the original, and grading rewards discovery and experiments. Hand play stays as the first stage instead of the whole product.

#### Alternative B: The original lesson, "pull protects you against misjudged capacity"

*   **Pros**: Simple claim, and it builds on the course's robustness law.
*   **Cons**: The first tests left out output and the queue outside the line. In `probe/probe3.py`, CONWIP never beat release on arrival on customer wait, though that may follow from the model. The largest reported gap came from running at exactly 100% load. The course's robustness law has been checked only through its equations.
*   **Reason for Rejection**: The evidence does not establish it as stated. The final claim comes from the Nov 10 gate and must include the conditions where pull loses.

#### Alternative C: Experiment workbench with no hand play

*   **Pros**: Least work, and all effort goes to the lesson.
*   **Cons**: Loses the link to the class exercise and does not solve the restart problem.
*   **Reason for Rejection**: Kept only as the fallback if hand play and the stepper both fail by Nov 21, since the workbench is part of the chosen design anyway.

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
| No single claim survives the gate | The mapping path has its own recorded outputs | Yes |
| A Vercel pause takes down the whole app, possibly past Dec 7 | Usage guard, rooms off at 50%, build from source as the fallback | Yes, one link is his decision |
| A limit is used up by forgotten tabs or a guessing script | Polling stops on hidden or idle tabs, rate limits on failed lookups, daily dashboard checks | Mitigated |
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
*   **More methods:** drum buffer rope, POLCA or a partial cap, added as modules.
*   **Different lines:** assembly points or parallel machines would need a change to the engine's station model, which this design does not cover.
*   **Real class data:** comparing how groups decide with what the model recommends.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

All paths are relative to this repository, `/Users/sagardevaraju/Workspace/ops-simulator/`. This folder is a git repository, tracked in the private `github.com/sagardevaraju/ops-simulator`, so "no engine change" can be shown by a diff. Stack: TypeScript, Vite, Vitest, Playwright, Three.js, `@libsql/client` and Vercel Functions, with all versions pinned in the lock file.

### Stages, exit checks and cut rules

Two tracks run side by side after the gate. Sagar's review time is the limit, so the checks below come before speed. Nov 27 is the target and Dec 7 is the backstop.

| By | Solo and lesson track | Solo exit check | Multiplayer track | Multiplayer exit check |
| --- | --- | --- | --- | --- |
| Nov 4 | Items 1 to 4 | Every rule cites a slide or is marked inferred. Sagar has done the hand traces himself | | |
| Nov 10 | Items 5 to 7. Deck outline starts | **Go or no go, by the recorded tests in "How the claim can fail"** | | |
| Nov 12 | Paper decision round with 3 classmates | Classmates can state the tradeoff in their own words. If not, the round changes before item 23 | Item 22 | CPU per call measured |
| Nov 15 | Items 8 to 16 | Oracle checks pass. Replay hashes match in Chrome and Safari | Items 17 to 21 | Two devices stay in sync. Direct API refusals pass |
| Nov 18 | Items 23 to 25 | A new user commits, predicts, sees the reveal and retries with server functions blocked | Item 26 | Two groups commit, reveal and compare |
| Nov 21 | Items 27 to 30 and 33 | Hand traces pass. Numbers readable on a phone. **Engine frozen and tagged at the end of this stage, including replay and action handling, whichever first stage ships** | Items 31, 32 and 34 | A saved code survives clearing. Two groups finish a guided game, and a dropped player does not stall it |
| Nov 24 | Item 39, deck complete from the frozen engine. Final art. Items 37 and 38 | A classmate explains the lesson from the link and deck alone, with server functions blocked | Items 35 and 36 | Direct chat refusal passes. Measured usage recorded |
| Nov 27 | Freeze and submit | Final link check | | |
| Dec 7 | Backstop for anything that failed a check | Deadline, 4 PM | | |

A failed multiplayer check holds only the multiplayer track.

**Rules that hold throughout**

*   **The solo track never waits on multiplayer, and the deck never waits on multiplayer.**
*   **Hard stop on server features:** items 17 to 21 may start after the gate, since they are the foundation. Items 26, 31, 32 and 35 do not start until the oracle checks in item 42 pass.
*   **Sagar's review order:** until item 42 passes, he reviews the engine and hand traces first. Items 17 to 21 get his review only for access tests.
*   **Gate extension:** no interface or server feature work starts before a go. The gate can extend to Nov 13 at the latest. After that, the project moves to mapping where each system wins.
*   **Correctness fixes after the freeze:** a model error found later is fixed only through a new tag and version, and every deck number is then regenerated. Nothing else changes the engine after the freeze.
*   **Solo decision game not working on Nov 18:** stop other work until it does.

**If a stage slips, in this order**

*   Solo track:
    1.  Reduce effects and prop detail on the Three.js board. If the board is late, hand play runs on the table view (item 29) first.
    2.  Reduce "Check round" to rule messages.
    3.  Replace hand play with the stepper, if it is not passing by Nov 20.
    4.  Build 2 card and MRP with reduced art, and leave push that replans out of the app.
    5.  If hand play and the stepper both fail by Nov 21, ship the experiment workbench and decision game (Alternative C), with hand play following before Dec 7.
*   Multiplayer track, first to slip first: art beyond the first pass, chat extras, the builder screen, board detail in the admin view, synced hand play.
*   Never ship a chat that failed its access test.
*   **Never cut:** seeds, the test tab, the demand queue, the solo decision game and the deck. Rewind is also kept unless Alternative C is triggered, since that version has no hand play to rewind.

**Sagar's position on the schedule:** he expects to meet these dates by building with Claude and its agents, and asked for hours not to be planned around. The second review estimated this work well above what the dates allow for one person, and that estimate has not been tested. The exit checks and slip order above are how the plan reacts if the dates do not hold.

### Rules for every agent working on this

These go in `CLAUDE.md` and at the top of every agent brief:

*   The definitions at the top of this design. This is a production control teaching simulator. A job is a unit of work, and a penny is only the classroom's token for one. Nothing here makes, counts or models coins or money. Code and interface text say "job".
*   `src/core` and `src/methods` import nothing from the board, interface, transport or server.
*   Every rule cites a slide or is marked inferred. A passing test written by the same agent is not evidence of correctness. The independent checks are hand traces, course numbers and limiting cases.
*   Never show negative WIP. Flag utilization at or above 100%. Keep all times and rates in one unit.
*   Code writing agents use Sonnet or above, never Haiku. Review uses Opus.
*   Do not test against the production database. Do not deploy during a class.

### Target Files to Create/Modify

#### Stage 1, by Nov 4: rules and specs

##### 1. `docs/rule_table.md` (Modify)

*   **Type / Scope**: Reference.
*   **Proposed Changes**: Mark each trace as checked once Sagar has done the first 8 rounds by hand, and record any differences. Every method module cites this table.

##### 2. `README.md` (Create), `CLAUDE.md` (Modify)

*   **Type / Scope**: Documentation and agent instructions.
*   **Proposed Changes**: The definitions, how to run and test, and the agent rules above. Prevents an agent from misreading the project, which was a stated concern.

##### 3. `docs/plant_spec.md`, `docs/module_contract.md`, `docs/data_model.md` (Create)

*   **Type / Scope**: One page specs.
*   **Proposed Changes**: The plant function and streams, the module contract with a paper sketch of 2 card to test it, and the tables with keys and expiry. They settle the interfaces before parallel work starts.

##### 4. `package.json`, `tsconfig.json`, `.gitignore`, `.env.example`, `vitest.config.ts`, `playwright.config.ts` (Create)

*   **Type / Scope**: Project setup.
*   **Proposed Changes**: Scripts for build, test, lint and golden checks. `.env.example` lists setting names with no values.

#### Stage 2, by Nov 10: the gate

##### 5. `probe/gate_model.py` (Create)

*   **Type / Scope**: Throwaway Python model.
*   **Proposed Changes**: Starts from `probe/probe3.py`. A shared order stream, a separate release rate, job timestamps, keyed random values, the hand off setting, separate capacity and variability, a cost for a floor queue that can be varied or switched off to find a break even, and the kanban and CONWIP rules from `probe/slide_rules.py`. Being written apart from the TypeScript engine, it later serves as a statistical cross check.

##### 6. `probe/gate_sweeps.py` (Create)

*   **Type / Scope**: Throwaway experiments.
*   **Proposed Changes**: The sweeps from brief Objections 1, 2, 5, 6, 7 and 8, the course's robustness test, capacity error from 20% below to 20% above plan with orders at or above plan, wrong cap against wrong rate, a margin push planner, a replanning push planner, lumpy releases, an unbalanced line, and the hand off delay. Above capacity, it reports growth rate and not a level.

##### 7. `docs/gate_report.md` (Create)

*   **Type / Scope**: Decision record.
*   **Proposed Changes**: The tests of the claim, recorded before the sweeps run and then their results, followed by every item in "Gate outputs required before Stage 3", which is this report's checklist. It also records the setting that reproduces the course's 22.32 figure, how much pairing reduces noise, and hand play against the stepper.

#### Stage 3, by Nov 15: core

##### 8. `src/core/types.ts` (Create)

*   **Type / Scope**: Shared types.
*   **Proposed Changes**: Job, Card, Station, PlantSettings, Scenario, Action, Metrics and Versions. Rates are integers in parts per 1,000.

##### 9. `src/core/rng.ts`, `src/core/plant.ts` (Create)

*   **Type / Scope**: Plant function.
*   **Proposed Changes**: `plantValue(versions, seed, attempt, replication, stream, station, round)`, using integer math only. Streams for service, breakdowns, orders and hidden capacity. Seed normalization. Throws on a bad index.

##### 10. `src/core/engine.ts`, `src/core/metrics.ts`, `src/core/replay.ts` (Create)

*   **Type / Scope**: Engine.
*   **Proposed Changes**: `runRound(state, module, plant, actions)`, job timestamps, measured throughput, floor WIP, floor cycle time, outside backlog, customer wait and unfinished order ages, and `replay(settings, log)` returning state and a hash. Station order is an explicit array. Rewind is a log record.

##### 11. `src/core/validator.ts`, `src/core/scenario.ts`, `src/core/shareLink.ts` (Create)

*   **Type / Scope**: Scenario handling.
*   **Proposed Changes**: One versioned validator, used by the builder, share links and server. Rejects impossible values and enforces limits on horizon and counts. Warns at 100% utilization, counting downtime and a short seeded dry run that catches tight caps. Share links encode the full scenario.

##### 12. `src/methods/contract.ts`, `src/methods/index.ts`, `src/methods/push.ts`, `src/methods/conwip.ts` (Create)

*   **Type / Scope**: First modules.
*   **Proposed Changes**: The contract, the method list, and the first two methods, with rule citations.

##### 13. `src/experiments/settings.ts`, `src/experiments/runner.ts`, `src/experiments/worker.ts` (Create)

*   **Type / Scope**: Batch runs.
*   **Proposed Changes**: Named settings that the deck cites, replications with intervals, and a web worker, falling back to timed chunks if a browser blocks it. Batch outcomes are never stored.

##### 14. `src/ui/testTab.ts` (Create)

*   **Type / Scope**: Visible correctness checks.
*   **Proposed Changes**: Live results for conservation, best case, hand traces, measured Little's Law, the course's CONWIP and push figures, and replay hashes.

##### 15. `src/ui/experiments.ts`, `src/ui/charts.ts`, `src/ui/styles.css` (Create)

*   **Type / Scope**: Experiment screen.
*   **Proposed Changes**: Sweep charts with separate axes where a growing line would flatten others, and the shared look.

##### 16. `vite.config.ts`, `index.html`, `src/entries/main.ts` (Create)

*   **Type / Scope**: The one site build.
*   **Proposed Changes**: A static site with all screens, deployed to Vercel. Solo screens use the local transport and make no function calls.

#### Stage 3, multiplayer track, by Nov 15

##### 17. `db/schema.sql` (Create)

*   **Type / Scope**: Database schema.
*   **Proposed Changes**: Tables `codes`, `scenarios`, `sessions`, `groups`, `members`, `actions`, `chat_messages` and `saved_results`, with `expires_at`, a version column, an index on the polled row, a unique (group, sequence), and a usage counter.

##### 18. `api/_lib/db.ts`, `api/_lib/auth.ts`, `api/_lib/codes.ts`, `api/_lib/limits.ts` (Create)

*   **Type / Scope**: Server helpers.
*   **Proposed Changes**: Database access, token hashing and checks, secure code generation from the agreed alphabet, session limits and the off switch. Every read checks `expires_at`.

##### 19. `api/session.ts`, `api/join.ts`, `api/action.ts`, `api/poll.ts`, `api/leave.ts` (Create)

*   **Type / Scope**: Server functions.
*   **Proposed Changes**: Create a session with the instructor code, join by class or group code, append an action with seat and sequence checks, the combined poll with a version check and no writes, and leave and reassign.

##### 20. `api/cron/clear.ts`, `vercel.json` (Create)

*   **Type / Scope**: Nightly clearing.
*   **Proposed Changes**: Daily schedule, secret check, the one night extension for a session active in the last hour, explicit child row deletes, an assertion that no orphans remain, and a record of the run and its counts.

##### 21. `src/transport/transport.ts`, `src/transport/localFake.ts`, `src/transport/polling.ts` (Create)

*   **Type / Scope**: Transport.
*   **Proposed Changes**: One interface, a local fake, and live polling with the agreed intervals, stop rules, backoff and failure messages.

##### 22. `spike/hosting_notes.md` (Create)

*   **Type / Scope**: Spike record, by Nov 12.
*   **Proposed Changes**: Measured CPU per call, and the Vercel and Turso facts still open.

#### Stage 4, by Nov 18

##### 23. `src/ui/decisionGame.ts`, `src/ui/comparison.ts` (Create)

*   **Type / Scope**: Solo decision game.
*   **Proposed Changes**: Commit, predict, reveal and retry on a new plant, per the gate report. The comparison shows output, floor WIP and customer wait against baselines with intervals, and no ranking. Scoring covers prediction accuracy only.

##### 24. `src/transport/simulatedGroups.ts`, `src/ui/adminView.ts`, `src/ui/adminDemo.ts` (Create)

*   **Type / Scope**: Simulated class and admin view.
*   **Proposed Changes**: Scripted groups on the local fake. The admin view has an overview table, health strip, reveal control and projector mode, and the demo is the same screen labeled simulated.

##### 25. `src/methods/oneCard.ts` (Create)

*   **Type / Scope**: First plug in test.
*   **Proposed Changes**: 1 card with hand off settings, added with no engine or interface change. If the contract has to change, it changes here, before more modules depend on it.

##### 26. `api/commit.ts`, `api/reveal.ts`, `src/ui/liveRound.ts` (Create)

*   **Type / Scope**: Live decision round.
*   **Proposed Changes**: Hidden commits with one member proposing and a second confirming, a reveal by the admin only, and comparison computed in the admin's browser.

#### Stage 5, by Nov 21

##### 27. `src/board/board.ts`, `src/board/layout.ts`, `src/board/effects.ts`, `src/board/input.ts` (Create)

*   **Type / Scope**: Three.js board, adapted from the prototype.
*   **Proposed Changes**: Fixed camera, draws from engine state, tap and drag by ray casting on simple hit shapes, smoke and sparks, stacks with counts, and reduced motion support. It is built from module `zones` and `tokens`, with a generic look for unknown tokens.

##### 28. `src/board/models/machines.ts`, `src/board/models/line.ts`, `src/board/models/jobs.ts`, `src/board/models/props.ts` (Create)

*   **Type / Scope**: Procedural models.
*   **Proposed Changes**: The press, robot arm, packer, conveyors, buffer tables, crate, card tag, truck and surroundings from the prototype, with queue tables widened if the counting test requires it.

##### 29. `src/board/tableView.ts` (Create)

*   **Type / Scope**: Fallback and accessibility.
*   **Proposed Changes**: A text view of each station's jobs and cards, used if the 3D view cannot start.

##### 30. `src/ui/handPlay.ts`, `src/guidance/guidance.ts`, `src/guidance/checkRound.ts` (Create)

*   **Type / Scope**: Hand play.
*   **Proposed Changes**: Phase based guidance from `emit` events, rewind by log, breakdown control, and "Check round", which names the first differing station in order 3, 2, 1 and cites the rule. A tutorial plant fires every rule within a stated number of rounds. If the gate keeps the stepper as a fallback, this item also includes its spec and a basic version by Nov 20.

##### 31. `src/ui/scenarioBuilder.ts`, `api/scenario.ts` (Create)

*   **Type / Scope**: Scenario builder.
*   **Proposed Changes**: Settings form using the validator, share link, and save with a `keep` flag, an owner key and delete.

##### 32. `api/admin.ts`, `src/ui/adminBoards.ts`, `src/ui/start.ts` (Create)

*   **Type / Scope**: Admin access, boards and the code box.
*   **Proposed Changes**: Exchange the admin token for a cookie, remove players, lock joining, end a session, and save results by allow list. Click through boards, and one code box with separate messages.

##### 33. `src/methods/twoCard.ts`, `src/methods/mrp.ts`, `src/methods/pushReplan.ts` (Create)

*   **Type / Scope**: Remaining methods.
*   **Proposed Changes**: 2 card and MRP per slides, with hand traces. Push that replans is a further plug in test, timeboxed to 2 hours, and is built only if an experiment needs it in the app.

##### 34. `api/status.ts`, `docs/usage_log.md` (Create)

*   **Type / Scope**: Usage guard.
*   **Proposed Changes**: A status route that reports the rooms switch, called only when a code or room needs the server, so solo use makes no call. Room options show an unavailable message when it is off. Also a dated log of the dashboard checks.

#### Stage 6, by Nov 24

##### 35. `api/chat.ts`, `src/ui/chat.ts` (Create)

*   **Type / Scope**: Group chat.
*   **Proposed Changes**: Member and admin access only, length and rate limits, plain text display, delivery through the combined poll, and the notice that the group and admin can read it.

##### 36. `tests/load/class_load.ts` (Create)

*   **Type / Scope**: Load test.
*   **Proposed Changes**: 40 simulated clients for 10 minutes against the development database. Results replace the estimates in the design.

##### 37. `docs/asset_licenses.md`, `docs/deploy_your_own.md`, `docs/preclass_checklist.md`, `docs/class_run_sheet.md` (Create)

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: Art sources, how someone deploys their own copy, a usage and health check before class, and a 90 minute class plan.

##### 38. `docs/run_instructions.md` (Create)

*   **Type / Scope**: Submission instructions.
*   **Proposed Changes**: The Vercel link, what each screen is for, and how to build and run the source locally if the link is unavailable. The assignment requires clear run instructions.

##### 39. `deck/` (Create)

*   **Type / Scope**: Standalone slide deck.
*   **Proposed Changes**: The seven required parts: concept, app, how the model represents the concept, correctness, experiments, what they teach, and managerial insights. Every number cites a named setting in `src/experiments/settings.ts`. The outline starts at the gate and final numbers come from the frozen engine.

#### Tests across all stages

##### 40. `tests/core/*.test.ts` (Create)

*   **Type / Scope**: Unit tests.
*   **Proposed Changes**: Plant function, a longer run sharing its start with a shorter one, a 5 station plant leaving stations 1 to 3 unchanged, validator cases, and share link round trips.

##### 41. `tests/methods/contract.test.ts`, `tests/fixtures/traces/*.json` (Create)

*   **Type / Scope**: Shared module suite, run on every module.
*   **Proposed Changes**: Conservation, purity, hand traces, replay hash, and every rule having text and firing in a test trace. Traces are checked by hand and not generated from the code they test.

##### 42. `tests/oracle/*.test.ts` (Create)

*   **Type / Scope**: Independent checks.
*   **Proposed Changes**: Output against the upper bound min(W/T0, p), output of W/6 up to 6 cards under literal CONWIP at capacity 1, the course's CONWIP and push figures, the Robustness tab's values as worked in the operations section, Little's Law with measured job times, limiting cases, and a statistical comparison with `gate_model.py`.

##### 43. `tests/api/access.test.ts`, `tests/api/clearing.test.ts` (Create)

*   **Type / Scope**: Server tests against a development database.
*   **Proposed Changes**: Refusal for group A reading B's board or chat, a player on admin routes, an expired token, a fourth seat, and a cron call with no secret. Clearing deletes unsaved data, extends a session active in the last hour, keeps saved data and leaves no child rows.

##### 44. `tests/e2e/*.spec.ts` (Create)

*   **Type / Scope**: Browser tests.
*   **Proposed Changes**: The six user journeys in Chromium and WebKit, golden state hashes across browsers, solo play with all server functions blocked, and numbers readable at phone width.

### Verification Plan

*   **Compilation/Build**: `npm run build`.
*   **Unit Tests**: `npm test`, covering core, methods and oracle checks.
*   **Static Analysis & Linting**: `npm run lint`, plus a check that `src/core` and `src/methods` import nothing outside themselves and never use `Math.random`, `Date` or floating point rate sums.
*   **Test Coverage Requirement**: 90% branch coverage of `src/core` and `src/methods`, and every rule firing in a test. Coverage is not used elsewhere as evidence of correctness.
*   **E2E/Integration**: `npm run test:e2e`, `npm run test:api` and `npm run test:load`, the last two against a development database.
*   **Plug in test**: adding `pushReplan.ts` shows an empty git diff outside `src/methods/` and `tests/fixtures/`, apart from one line in `src/methods/index.ts`.
*   **Human checks that no agent can do**:
    *   Sagar checks the first 8 rounds of each system by hand and can explain the lesson without notes.
    *   Three classmates test the decision round on paper by Nov 12.
    *   A classmate explains the lesson from the link and deck alone.
    *   Someone counts a queue with numbers hidden, on a real phone.
    *   The deployed link is opened as a new visitor in Chrome, in Safari and on a phone.
    *   Two real devices finish a guided game in one room.

--------------------------------------------------------------------------------

*Drafted with EGM*
