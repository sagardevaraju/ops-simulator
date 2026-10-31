Status: resolved. All nine bundles applied by auto accept, and a goal of a fun, interactive game that builds intuition and teamwork added. E1 to E4 stay open in the design's Open Questions.

# Goldfish Annotated Review Report: Stage 9

**Target:** `docs/design/push_pull_simulator_design.md` (Detailed Implementation Plan, line 642 to the end, plus the sections its contracts depend on)

**Source of findings:** `docs/reviews/implementation_readiness_report.md` (B1 to B6, R1 to R27) and `docs/reviews/intermediate_zoom_out_report.md` (Stage 8 Majors 1 to 12).

**Summary:** the blockers and majors are proposed for fixing as the nine bundles below, 4 points ESCALATE, 0 CONTEST. Nits are DECLINED, apart from those folded into a bundle. No checkable evidence stands against any finding.

**Status of the proposed values:** every number below is a starting choice for agents to build from. None has been tested, apart from the hand off results in Bundle 1.

## New result behind Bundle 1

A throwaway script ran the rules with **None** hand off, where every station finishes and moves first and then every station starts, at capacity 1:

| Method | Literal rules | None |
| --- | --- | --- |
| CONWIP, W cards | W/6, up to 1.0 at 6 cards | W/3, up to 1.0 at 3 cards |
| 1 card, slide cards (raw 3, 1, 2, 1) | 0.5 | 1.0 |
| 1 card, one card per loop | 0.5 | 1.0 |
| 2 card, slide cards | 0.5 | 1.0 |

So, with no randomness, **the half speed of kanban comes entirely from the turn order, not from a real card shortage.** W/3 also matches the textbook best case for three stations. The script must be added to `probe/`, since it is not in the repository yet. Random behavior has not been tested.

## Escalated: these need Sagar's answer

### E1. How hand play treats a wrong move (Stage 8 Major 6, B1)

* ***AI Suggestion:*** ESCALATE
* **Why it is yours:** it decides whether the first problem you described is solved, and both are defensible.
  * **Option A, free moves:** any move within physical limits is allowed, so wrong boards can happen, and "Check round" names the first station that is off. This mirrors the real class exercise and teaches through mistakes. The engine must represent wrong states in hand play. Fails if players get lost in wrong states before pressing the button.
  * **Option B, strict moves:** the app refuses a wrong move at once and says why. It is simpler, and the board can never be wrong, so "Check round" and rewind for errors are not needed. Fails if players click until something works, without learning why.

### E2. The path from hand play to the decision game (Stage 8 Major 5)

* ***AI Suggestion:*** ESCALATE
* **Why it is yours:** it sets the shape of the user's experience.
  * **Option A, CONWIP first:** hand play CONWIP is the required step, the other three are optional, and a short watched run introduces push before the decision game. This is a shorter path to the lesson, and the grader gets there sooner. Fails if the kanban lessons get skipped.
  * **Option B, all four first:** hand play all four, then decide. This matches the class exercise and takes longer. Fails if a lone grader stops before reaching the graded lesson.

### E3. Keep or drop the stepper (Stage 8 Major 12, R26)

* ***AI Suggestion:*** ESCALATE
* **Why it is yours:** "drop" removes a fallback from the slip plan.
  * **Option A, drop it:** the slip order goes straight from hand play on the table view to Alternative C. Less to build.
  * **Option B, keep it:** a full item with a spec, built before it is needed. This costs time that would otherwise go to hand play.

### E4. Rewind and commit in rooms (Stage 8 Major 11, R13)

* ***AI Suggestion:*** ESCALATE
* **Why it is yours:** this changes a rule you approved earlier, that a rewind needs a second member's agreement.
  * **Option A, simple rule:** any member can rewind before a commit, with a visible notice and no vote. A group of one commits and rewinds alone. No timers, which keeps replay exact.
  * **Option B, current rule:** a second member agrees, or it passes after 20 seconds. This needs a timer the server does not judge, and a separate rule for one player.

## Proposed fix bundles

Each ***AI Suggestion*** below is PROPOSE FIX.

### Bundle 1: Round order and hand off (B2, Stage 8 Major 2, R3)

* **Justification:** graded numbers depend on this, and the result above settles the definition.
* **Proposed Edit, new section "The round" in the Technical Plan:**
  1. Orders for the round arrive.
  2. **Literal, always used in hand play:** stations act in the order 3, 2, 1. Each station runs its steps from the slides in order: finish and move, start, then any step listed after the start.
  3. **None:** all stations finish and move, in the order 3, 2, 1. Then release fills Station 1. Then all stations start, in the same order. Cards return at once.
  4. Metrics are sampled at the end of the round. Timestamps use round numbers.
* **Contract:** `stationTurn` splits into `finish` and `start` entries, so the engine sequences them. Modules never see the setting.
* **Starting state:** hand play uses the slide setups. Batch runs start with every card holding a job in Station 1's inbound pile, or an empty line for push, followed by the warm up. The rule applies at any line length.
* **Results recorded:** T0 from start is 5 rounds under literal and 3 under None at capacity 1. Literal figures are W/6 and half speed. The on screen text says the half speed comes from the turn order, and the test tab shows both.
* **Probes:** add this script as `probe/hand_off.py`, make `conwip(cap)` in `probe/slide_rules.py` run below 7 cards, and state that the slide order governs and `probe/probe3.py` used another order. Item 25 drops "hand off settings".

### Bundle 2: Numbers and random values (Stage 8 Majors 3, 4, R2)

* **Justification:** these are fixed into every hash and fixture.
* **Proposed Edit:** rates are integers in parts per million. `plantValue` uses the published MurmurHash3 x86 32 bit function over the integer inputs, then takes the result modulo 1,000,000, and a station succeeds when that is below its capacity. Seeds are whole numbers from 0 to 4,294,967,295. The key includes `plantVersion` only, so a rule fix does not change machine luck. Item 40 adds a frequency check (success rate within a stated interval of capacity) and correlation checks across stations, rounds and replications. Each hidden capacity comes from its own stream, and uniformly within the stated error range. Random breakdowns are off by default, and settings are a gate output.

### Bundle 3: The gate (B5, R1, R6, Stage 8 Majors 1, 7, 8, 9)

* **Justification:** this is the work due first, and it decides the product.
* **Proposed Edit, the claim:** the candidate becomes a question of size: "Near 100% load with misjudged capacity, how many cards above the tightest workable cap recover most of the output, and how much floor WIP saving remains compared with a wrong release rate?" Arithmetic facts may still be taught, but do not count as evidence.
* **Proposed Edit, sweep table in item 6.** All runs use 200 replications and report means with 95% intervals. Replication seeds come from the hash. Default horizon is 5,000 rounds with a 1,000 round warm up, unless noted. Metrics are throughput, floor WIP, outside backlog, floor cycle time, customer wait and unfinished order ages. Each row runs under both hand off values.

| Sweep | Line | Factors and levels |
| --- | --- | --- |
| Course robustness | 5 stations, near exponential setting, longer horizon | Cap and rate at 20% steps either side of best value |
| E1 slack | 3 stations | Load 0.5, 0.7, 0.8, 0.9, 1.0 |
| E2b capacity error | 3 stations | Capacity error -20% to +20% in 5% steps. Load at plan 0.9, 1.0, 1.1. Fixed rate at plan and at plan -10% (margin planner). Cap fixed, and cap reset after error |
| Below plan demand, lumpy release | 3 stations | Load 0.7. Steady and random orders |
| E3 tight caps | 3 stations | Cap from 1 to 20 at load 0.8, 0.9, 1.0 |
| E4 cost ratio | Same as E2b | Ratio of floor cost to outside waiting cost, reported as one chart |
| E5 outage | 3 stations | Spare capacity 0%, 10%, 20%. Outage at one station, 8 and 20 rounds |
| Other lines | 5 stations, unbalanced 3 stations | Repeat E2b's main row, and with the bottleneck at each station |
| E6 kanban | 3 stations | Cards per loop 1 to 6, both hand off values |
| Push that replans | 3 stations | Replan every 10 and 50 rounds, gate only |

* **Provisional model forms:** a station needs k successes per job, so capacity is p/k and SCV is (1 - p)/k, which separates capacity from variability. Under orders, kanban's raw loop releases only when an order waits.
* **Process:** Sagar approves the recorded tests, which are committed before item 6 runs, and he calls go or no go. A new item copies the outputs into the design and reruns the Stage 9 audit before item 8.
* **Checklist:** split into lesson outputs, which hold Stage 3, and build settings, due Nov 15: reveal budget, simulation tolerance and first activity. The 22.32 item becomes a line of explanation: it is the course's push cycle time, 5 / (1 - 0.776).
* **Floor queue cost:** the decision game uses a floor WIP limit and a customer wait target. Cost appears only in E4, as a ratio of two rates, in one chart.
* **No go:** line 669 aligns with the mapping path. The map goes in item 23, shown from a static file generated from the frozen engine, with a button to rerun one cell.

### Bundle 4: Engine contract (B1)

* **Justification:** agents cannot start without it.
* **Proposed Edit:** the plan carries the TypeScript signatures for state, module entries and `runRound`, with `cell` renamed `plantDraw`. It also lists actions: `finish`, `move`, `start`, `release`, `breakdown`, `rewind`, `commit`, `checkRound`. Each action has a sequence number, a client identifier, and seat and round numbers. The state hash is FNV 1a over a canonical list of integers, excluding player move order and metrics. A log entry that fails during replay stops that client's game and offers a debug bundle. Item 3 needs Sagar's approval, added to the Nov 4 check.

### Bundle 5: Data model (B4)

* **Justification:** the polled row decides whether the free limits hold.
* **Proposed Edit, in the plan:**
  * `sessions`: id, class code, scenario copy, versions, admin token hash, created, expires, version.
  * `groups`: id, session id, group code, version, summary. **Clients poll their own group's version.** The admin polls a session version, bumped only when a group's summary changes, at most every 5 seconds.
  * `members`: id, group id, nickname, token hash, seat, expires.
  * `actions`: group id, sequence, client id, payload, created. Unique on group and sequence.
  * `chat_messages`, `codes` (code, kind, target, expires).
  * `scenarios`: code, settings, version, keep flag, expires null when kept.
  * `saved_results`: no expiry, deleted only by the instructor.
  * `settings`: a single row with the rooms switch and a session counter, so switching needs no redeploy, and is set by an instructor route.
  * `clearing_runs` and `failed_lookups` (keyed by hashed address, expiring within an hour).
  * Saved records have no expiry value. Foreign keys are declared and also deleted explicitly.

### Bundle 6: Server routes and Vercel limit (B3, R15, R17, R13, R14, R27)

* **Justification:** Vercel confirms a Hobby limit of 12 functions without a framework, and the plan needs more routes than that.
* **Proposed Edit:** two function files only: `api/index.ts`, a dispatcher for all routes, and `api/cron/clear.ts`. A route table in the plan gives each route's method, credential, request, response and refusals: create session, join, leave, action, poll, chat, commit, reveal, admin summary, remove player, end session, save results, lookup code, save and delete scenario, status. Whether a `vercel.json` rewrite reaches one dispatcher is unverified, and is checked in the hosting spike.
* **Reveal:** `reveal` publishes all decisions and the seed to the session's members, and each browser computes the comparison from them. The objective verdict shows only on a group's own screen, though another group could compute it. Tests cover decisions staying hidden until reveal.
* **Values:** seats for 2 players: Stations 1 and 2, then Station 3. Rate limits: 10 failed lookups a minute, 1 chat message a second, 500 characters. Player tokens last as long as the session, in the browser's local storage. Stuck flag: no action for 2 minutes on a group's turn. Polling backs off to 30 seconds. The admin reassigns a station, and automatic takeover is dropped. Security headers and the content security policy go in `vercel.json`, with fonts bundled locally.

### Bundle 7: Plan order and missing items (B6, R7 to R11, R16, Stage 8 Major 10)

* **Justification:** the solo track must not wait on multiplayer.
* **Proposed Edit:**
  * `transport.ts`, `localFake.ts` and `start.ts` move to the solo track, with server lookups added later.
  * Item 23 includes typed decisions.
  * New item for synced hand play: seat limited guidance, seat assignment, rewind notice, and a shared board.
  * New item in Stage 1 for provisioning: Vercel project, two Turso databases, environment settings, a script that applies the schema, and a small spike function so item 22 can measure CPU by Nov 12.
  * Check logic moves to `src/checks/`, with fixtures at `src/checks/fixtures/`, used by both the test tab and Vitest.
  * Tests get stages and dates: `tests/api` cases are tied to the route's stage, and item 42 is due Nov 15.
  * Multiplayer's Nov 15 check gets a bare test page. Nov 18 uses the moved `start.ts`.
  * Items list what they modify: `src/methods/index.ts`, `api/index.ts` and `src/entries/main.ts`.
  * `.gitignore` is marked Modify, keeping `references/`. `docs/rule_table.md` gains rows and rule ids for push and order rules, and line 943 allows it.

### Bundle 8: Tools and client (R18 to R25)

* **Justification:** the agent would otherwise choose. All versions are pinned at setup, and behaviors noted as unverified are checked then.
* **Proposed Edit:**
  * **Interface:** plain TypeScript and HTML with no framework, uPlot for charts, and hash based routing.
  * **Tools:** ESLint, `dependency-cruiser` for the import boundary, Vitest with its V8 coverage provider, and `tsx` for the load script. `@types/three` if needed.
  * **Config:** separate `tsconfig` files for core, browser and server. `npm test` runs only `tests/core`, `tests/methods` and `tests/oracle`. `test:e2e` and `test:api` use `vercel dev` with the development database. `test:load` needs a manual flag, and targets a preview deployment with the development database.
  * **Cross checks:** Python results are stored as `probe/results/gate_model.json` with their generating command, and Vitest reads the file. Tolerances: oracle checks must fall within the 95% interval, and Little's Law within 1%.
  * **Golden hashes:** stored in `src/checks/fixtures/hashes.json`, exposed on the test tab, and read by Playwright. Sagar compares them on real Safari and a phone. Item 44 covers CUJs 1 to 5, with polling failures injected.
  * **Performance:** a Playwright check covers frames per second, the 30 second cell and first load size. The phone is named in item 22.
  * **Board:** items 27 to 29 list the new work: ray casting, engine driven drawing, outbound piles, card boxes and a second card type, queues spreading flat before stacking, and a move input on the table view. The prototype path and Three.js version 0.187.0 are named, noting that it does not run as it stands.

### Bundle 9: Wording (R26, R27, plug in test, Stage 8 Major 12)

* **Justification:** an agent could misread each one.
* **Proposed Edit:**
  * "First stage" becomes "first activity". The import rule matches line 940, allowing `src/methods` to import `src/core` types.
  * Solo lines 784 and 880 gain the code lookup exception. The utilization warning and the dry run become two sentences. The server validator checks shape and limits, and the dry run runs only in the browser.
  * The plug in test uses `oneCard.ts`, and allows a new module, fixtures, one line in the method list and a new rule table row. Push that replans moves to Future Improvements and stays a gate sweep. CUJ 6 becomes a contract test.
  * `CLAUDE.md` matches the glossary, and adds that abstract cost and profit units are allowed.
  * The schedule table gains stage numbers, and method modules count as the frozen engine.

## Not proposed

The one night extension stays, because Sagar approved it. The Stage 8 nit suggesting a simpler rule is recorded only. All remaining nits stay in the reports.
