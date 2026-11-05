# Hold the Line

A browser game about push and pull production control. You run a three station line by hand, plan a shift against a capacity figure that may be 20% off, and watch two methods run side by side on the same luck. The final project for Operations Excellence at Northwestern (MEM program, Prof. Michael Watson).

![The home page: the same line on the same luck, fed by push on top and by a 12 card pull cap below](docs/design_screens/home-1440x900-dark.png)

## What it teaches

Think of two kitchens with the same cooks and the same stove. One starts every order the moment it arrives. The other starts a dish only when a plate frees up. On a busy night the first kitchen's counter fills with half made dishes, and it serves no more meals than the second.

That is push against pull. Push releases work at a pace you set. Pull, here CONWIP, caps the jobs on the floor with cards, and a job starts only when a card is free. Little's Law (WIP = throughput × cycle time) ties the two together: at the same output, more jobs on the floor means each job waits longer.

The game's lesson is **buy a cap for its guard rail, not its WIP saving**, around an output of 0.75 jobs a round and when orders exceed capacity. A planner never knows capacity exactly. A wrong card count costs a few percent of output, or holds exactly that many extra jobs. A wrong release pace costs its full size in output when low, and floods the floor when high. At equal output a cap holds only slightly less floor work than an evenly paced release.

How far that is tested is stated plainly in [the deck](deck/hold_the_line.pptx) and in `docs/guard_rail_tests.md`. In short: the guard rail half was replicated on a new seed in a test written after looking at the data. The "not its WIP saving" half failed its test under one of the two hand off rules, so at equal output a cap holds 1% to 11% less floor work. The thresholds were set under a standing instruction and not read by the owner before the run.

## The three screens

| Screen | Route | What you do |
| --- | --- | --- |
| Play | `#/play` | Run the line by hand in the class exercise's turn order, in one of five methods: Push, CONWIP, 1 card kanban, 2 card kanban or MRP. Check round tells you the first step that broke the rules, and Rewind lets you fix it |
| Plan | `#/decide` | Choose a release pace or a card cap against a hidden capacity error, guess the result, run it, try the other way on the same luck, then see what a 20% wrong guess costs on each lever |
| Watch | `#/simulate` | Two lines run by themselves on the same luck. Change orders and breakdowns, take machines down, and read the live charts. Built for an instructor to project |

Two unlinked routes let a reader check the model: `#/_checks` runs the correctness checks live, and `#/_experiments` reruns any named setting. Group play has server routes in `api/` but no screen in this build yet. Details are in `docs/run_instructions.md`.

## How the model was checked

The engine is a round by round simulation in TypeScript, `src/core/`, with each method a separate module in `src/methods/`. Every rule cites a course slide or is marked inferred in `docs/rule_table.md`. A passing test written by the same author is not treated as evidence that a rule is right, so the checks lean on things the code cannot fake:

* **Limiting cases with known answers.** At capacity 1 with no randomness, CONWIP ships exactly W/6 a round under the slides' turn order and W/3 with no hand off delay. One card holds exactly 1 job and takes exactly the raw time. Zero load makes nothing and shows nothing negative.
* **Bounds and laws.** Output never beats the best case min(W/T0, p) beyond sampling noise. Little's Law holds within 1% against measured job times on runs that settle. Jobs and cards are conserved every round.
* **Independent references.** The engine agrees with exact Markov chains, derived separately from both models, on the course's five station line.
* **Agreement with the Python model.** The engine matches `probe/gate_model.py` round by round, and on five cells chosen before any run. The TypeScript was built to match that model, so this shows the two agree and the record reproduces, not that either is right.
* **Replay.** A game replayed from its action log reproduces every state hash.

The round by round hand traces have not yet been checked by hand by the owner, so they are listed in the app as "not yet checked" and are not counted as evidence.

The experiments are recorded tests with their thresholds fixed before the run. The first, the gate in `docs/gate_report.md`, tested whether a cap holds at most 70% of push's floor work at the same output, and it failed by its own rule. That result is reported, not hidden, and the lesson was rebuilt from what the data did show.

## Run it

You need Node 22.13 or later and npm. No account or environment setting is needed for solo play.

```bash
npm ci
```

```bash
npm run trial
```

Then open http://localhost:4173. To host your own copy with group play, see `docs/deploy_your_own.md`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site with live reload |
| `npm run build` | Type checks, builds the site into `dist/` and compiles the server functions |
| `npm test` | Core, method, oracle, experiment and interface tests |
| `npm run lint` | ESLint, plus the import boundaries in `.dependency-cruiser.cjs` |
| `npm run test:e2e` | Browser tests with Playwright |
| `npm run test:api` | Server tests on a throwaway local database file, with no network |

## Repository layout

| Path | What it holds |
| --- | --- |
| `src/core/` | The engine: plant, random streams, rounds, metrics, replay and validation. It imports nothing outside itself |
| `src/methods/` | Push, CONWIP, 1 card kanban, 2 card kanban and MRP, each a module that imports only types from the core |
| `src/experiments/` | The named settings every deck number comes from, and the batch runner with 95% intervals |
| `src/checks/` | The correctness checks the `#/_checks` screen runs, with their fixtures |
| `src/board/`, `src/ui/` | The 3D and flat boards, and the screens |
| `src/server/`, `src/transport/`, `api/`, `db/` | Group play: routes, polling, codes, limits and the database schema |
| `tests/` | Unit, oracle, method contract, experiment, interface, server and browser tests |
| `probe/` | The Python models, recorded test scripts and their results in `probe/results/` |
| `deck/` | The slide deck, its build script, its number script and slide previews |
| `docs/` | The design, rule table, recorded tests and their results, run instructions and reviews |
| `prototype/`, `spike/` | Early look and feel tests. They are not part of the site |

Course material in `references/` is ignored by git and is not published. Fonts and packages and their licences are in `docs/asset_licenses.md`.
