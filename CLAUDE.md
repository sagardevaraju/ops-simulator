# Push and Pull Production Control Simulator

Final project for Operations Excellence (Northwestern MEM, Prof. Michael Watson). Due Dec 7, 2026 at 4 PM, with a Nov 27 target. The design is `docs/design/push_pull_simulator_design.md`. Read it before any work. The lesson gate ran on 2026-10-31 with a no go by the recorded rule, so the single claim is dropped. The mapping path and the guard rail lesson, "buy a cap for its guard rail, not its WIP saving", are in force, and the guard rail lesson stays exploratory until its recorded tests in `docs/guard_rail_tests.md` pass. See "Results" in `docs/gate_report.md`.

## What the words mean

* **Job:** one unit of work moving through a production line. The classroom exercise represented a job with a penny. Nothing here makes, counts or models coins or money.
* **Penny:** only the classroom's name for a job token. Use "job" in code, schemas and interface text. Use "penny" only when citing the slides.
* **Plant:** the simulated production line and its random machine behavior for one game, set by a seed and settings. Hand play always has three stations, and batch experiments may use other line lengths.
* **Station:** one machine in the line. **Card:** a work authorization token that limits work in process. **Method:** a set of rules for releasing and moving jobs.

## Rules for every agent

* The goal is a fun, interactive game that builds intuition and teamwork. It never overrides model correctness.
* Abstract cost and profit units in the model are allowed.
* Grading puts the operations lesson and model correctness far above the software. Lead with those.
* `src/core` imports only itself, and `src/methods` imports only itself and types from `src/core`. Neither imports third party packages.
* Every rule cites a slide or is marked inferred, using `docs/rule_table.md`. A passing test written by the same agent is not evidence of correctness. The independent checks are hand traces, course numbers and limiting cases.
* Never show negative WIP. Flag utilization at or above 100%. Keep all times and rates in one unit.
* Code writing agents use Sonnet or above, never Haiku. Review uses Opus.
* Do not test against the production database. Do not deploy during a class.
* Everything is served from one Vercel link and hosting must stay free. There is no second host or standalone file.

## Working with Sagar

* Senior ML engineer, comfortable with code. Understanding the operations mechanism well enough to defend it is the bottleneck, and he learns best through an intuitive analogy before the formal version.
* Prefers short, focused replies and one step at a time.
* Never use hyphens or em dashes in prose written for him or on his behalf. Use commas, colons or separate sentences. No semicolons in assignment writing.

## Working loop

`docs/goal.md` defines done, how work proceeds automatically, and the steps only Sagar can do. `docs/progress.md` records where things stand. Read both first.

## Commands

* `npm run build`, `npm test` and `npm run lint` must pass before any commit that touches code.
* Boundaries are enforced by `.dependency-cruiser.cjs`, and banned calls in `src/core` and `src/methods` by `eslint.config.js`.
* Never run a load test or automated tests against production.
* Work on a branch and merge through a pull request. Keep real settings out of git.

## Where things are

* `docs/design/`: the design, the concept brief and the second review.
* `docs/rule_table.md`: card ownership, the slide 37 reading and literal rule results.
* `probe/`: Python models. `slide_rules.py` holds the traces Sagar checks by hand, and `round_contract.py` tests the module contract and shows why kanban runs at half speed at slide card counts.
* `prototype/`: look and feel tests of the 3D board.
* `prototype/` does not run as it stands, so adapt it and do not depend on it.
* `references/`: the assignment, course slides, the professor's workbooks, notes and the textbook. Start with `references/README.md`, and read `references/text/` for plain text versions. Course material, ignored by git, so never publish it.
