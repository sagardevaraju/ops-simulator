# Push and Pull Production Control Simulator

A browser game that teaches production control by letting you run a small factory line. You play the rules of CONWIP, kanban and MRP by hand, commit to a release rate or card cap without knowing the plant's true capacity, predict the result, and see what happens. Groups can play together, arguing out one shared decision.

It is the final project for Operations Excellence at Northwestern (MEM program, Prof. Michael Watson), built from the class exercise that used coins and paper cards. A "penny" there is only a token for one job. This project has nothing to do with coins or money.

**Status:** the lesson gate came back no go on 2026-10-31, so the project is on the mapping path, and interface and server work may start. The lesson, buy a cap for its guard rail and not its WIP saving, stays exploratory until its recorded tests in `docs/guard_rail_tests.md` pass. Due Dec 7, 2026, with a Nov 27 target.

## Goal

A fun, interactive game that builds intuition and teamwork. Grading weights the operations lesson and the correctness of the model far above the software, so the game serves that lesson and never replaces it.

## Where things are

| Path | What it holds |
| --- | --- |
| `CLAUDE.md`, `AGENTS.md` | Definitions and rules for AI agents working here |
| `docs/goal.md`, `docs/progress.md` | What done means, how work proceeds, and where it stands |
| `docs/design/push_pull_simulator_design.md` | The design. Start here |
| `docs/design/concepts_brief.md` | How the plan got here |
| `docs/reviews/` | Design review reports |
| `docs/rule_table.md` | The exercise's rules, each citing a slide or marked inferred |
| `probe/` | Python models behind the design's early results |
| `prototype/` | Look and feel tests of the 3D board. They do not run as they stand |
| `references/` | Course material, not in git. Available only on Sagar's machine |

## Getting started

You need Node 22.13 or later, or 24, or 26 and up (`.nvmrc` pins 22), and Python 3 for the probes.

```bash
npm install
```

```bash
npm run dev
```

The page is a placeholder until the build starts.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site locally |
| `npm run typecheck` | Type checks all code, tests and config files |
| `npm run build` | Type checks and builds the site, then compiles the two function files to `.tmp/functions` as plain ESM. `npm run test:api` compiles them again and loads the output under Node |
| `npm run preview` | Serves the built site |
| `npm test` | Runs core, method and oracle tests |
| `npm run test:coverage` | The same, with the 90% branch coverage check on core and methods |
| `npm run lint` | Runs ESLint and checks import boundaries |
| `npm run test:e2e` | Runs browser tests, after `npx playwright install`. It reports no tests until the first ones exist |
| `npm run test:api` | Runs server tests through a local harness, on a throwaway libSQL file in `.tmp/`, with no server, account or network. Real hosting behavior waits for the hosting spike |
| `npm run db:apply -- file:.tmp/dev.db` | Rebuilds a local database from `db/schema.sql`, deleting the old file, since there are no migrations yet. The target must be named, and a remote one also needs `--remote` and the same schema version |

The load test script arrives with its item in the plan, and runs by hand only.

## Early results you can reproduce

```bash
python3 probe/slide_rules.py
```

```bash
python3 probe/hand_off.py
```

```bash
python3 probe/round_contract.py
```

These show that under the slide rules CONWIP's output is W/6 up to 6 cards. In 1 card at the slide's placement, Stations 1 and 3 hold output to half speed, for different reasons: the turn order, and starting before a card is freed. More cards at those stations fixes it, and so does changing the sequence as a whole. These cover capacity 1 with no randomness.

## Deployment

`vercel.json` turns off automatic deployment. The game is not hosted until it passes the graphics gate in `docs/goal.md`.

## Settings

Copy `.env.example` to `.env.local` once the server work starts. Never commit real values.

## Licence

Copyright © 2026 Sagar Devaraju. All rights reserved. See `LICENSE`. The bundled fonts and libraries keep their own licences: the fonts are under the SIL Open Font License, with their texts in `src/ui/fonts/`.
