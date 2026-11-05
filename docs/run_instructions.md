# Run Instructions

Hold the Line is a browser game about push and pull production control on a three station line. Everything a solo player sees runs in the browser. Nothing is saved or sent anywhere.

## The hosted link

> **HOSTED LINK: not filled in yet.** Paste the Vercel address here after the deploy, for example `https://<project>.vercel.app`.

The repository is `sagardevaraju/ops-simulator` on GitHub. If the hosted link is down, build and run it locally as below. It needs no account and no settings.

## What each screen is for

| Screen | Route | What it is for |
| --- | --- | --- |
| Home | `#/` | Two copies of the same line on the same luck, push on top and pull below, with orders coming in faster than the line can finish. The push floor keeps filling while the pull floor holds at its 12 cards, and both ship about the same. One button leads to Play, and two cards lead to Plan and Watch |
| Play | `#/play` | Run the line by hand, one station at a time, in the order 3, 2, 1, as in the class exercise. Pick one of five methods: Push, CONWIP, 1 card kanban, 2 card kanban or MRP. Each round you finish, start, pass on, ship and bring in jobs by clicking the machines, racks, truck and card post. Check round compares your board with the rules and names the first step that differs. Rewind goes back to the start of the round. Any machine can be taken down and brought back up. About five minutes |
| Plan | `#/decide` | A five step decision game. Your planner's capacity figure may be off by up to 20% in either direction, and you are not told which way. Choose a release pace or a card cap, guess the result, run it, see what happened, try the other way on the same luck, then see what a 20% wrong guess costs on each lever. About ten minutes |
| Watch | `#/simulate` | The line runs by itself. Compare two methods side by side on the same luck, change the order rate and how often machines break down, take a machine down by hand, and read live charts of jobs shipped, jobs on the floor and time from start to finish. Built for an instructor to project |

Two more screens have routes but no link from the header. They are for a reader who wants to check the model:

| Screen | Route | What it is for |
| --- | --- | --- |
| Correctness checks | `#/_checks` | Runs the model's checks live in the browser: conservation, the best case bound, Little's Law, the course's equations, the exact chains on the course's line, seeds, replay hashes, and the traces from the Python references. Each check says what kind of evidence it is, and every trace and hand written list is marked "not yet checked by Sagar" |
| Experiments | `#/_experiments` | Runs any named setting in `src/experiments/settings.ts` at 10, 50 or the record's replications, in a background worker, with 95% intervals. A floor or wait level shows as a figure only when it has settled |

**Group play.** The server routes for rooms are in `api/` and `src/server/`, and are tested against a local database file. Group play screens are being built separately and are not part of this build, so `#/join` and `#/admin` are not routes here yet. Rooms need a database and the settings in `docs/deploy_your_own.md`. Solo play needs none of that.

## Build and run from a clean clone

You need Node 22.13 or later (`.nvmrc` pins 22, and 24 or 26 and up also work) and npm. You do not need Python, the course material in `references/`, an account, or any environment setting.

```bash
git clone https://github.com/sagardevaraju/ops-simulator.git
```

```bash
cd ops-simulator
```

```bash
npm ci
```

```bash
npm run trial
```

Then open http://localhost:4173 in a desktop browser. `npm run trial` type checks, builds the site into `dist/` and serves it on port 4173. Press Ctrl+C to stop it. The screens are designed for desktop windows 1280 pixels wide or more. Without WebGL, Play and the home page fall back to a flat board.

## Other commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site with live reload while you edit |
| `npm test` | Runs the core, method, oracle, experiment and interface tests |
| `npm run lint` | Runs ESLint and checks the import boundaries in `.dependency-cruiser.cjs` |
| `npm run test:e2e` | Runs the browser tests with Playwright |
| `npm run test:api` | Runs the server tests on a throwaway local database file in `.tmp/`, with no network |
| `python3 probe/slide_rules.py` | Prints the round by round traces of the class exercise's rules, for checking by hand |
| `python3 probe/round_contract.py` | Shows why kanban runs at half speed at the slides' card counts under the literal rules |

## Rebuilding the deck

The deck is `deck/hold_the_line.pptx`, built by `deck/build_deck.py` with `python-pptx`. Its app numbers come from `deck/numbers.json`, which `deck/numbers.ts` computes by running named settings through the project's own runner. The header of `deck/numbers.ts` gives the exact commands. Its recorded test numbers are read from `probe/results/gate_model.json` and `probe/results/guard_rail_tests.json`.

```bash
python3 deck/build_deck.py
```
