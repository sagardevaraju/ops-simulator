# Push and Pull Production Control Simulator

A browser game that teaches production control by letting you run a small factory line. You play the rules of CONWIP, kanban and MRP by hand, commit to a release rate or card cap without knowing the plant's true capacity, predict the result, and see what happens. Groups can play together, arguing out one shared decision.

It is the final project for Operations Excellence at Northwestern (MEM program, Prof. Michael Watson), built from the class exercise that used coins and paper cards. A "penny" there is only a token for one job. This project has nothing to do with coins or money.

**Status:** design reviewed, build not started. The first milestone is the Nov 10 lesson gate. No interface or server feature work starts before it. Due Dec 7, 2026, with a Nov 27 target.

## Goal

A fun, interactive game that builds intuition and teamwork. Grading weights the operations lesson and the correctness of the model far above the software, so the game serves that lesson and never replaces it.

## Where things are

| Path | What it holds |
| --- | --- |
| `CLAUDE.md`, `AGENTS.md` | Definitions and rules for AI agents working here |
| `docs/design/push_pull_simulator_design.md` | The design. Start here |
| `docs/design/concepts_brief.md` | How the plan got here |
| `docs/reviews/` | Design review reports |
| `docs/rule_table.md` | The exercise's rules, each citing a slide or marked inferred |
| `probe/` | Python models behind the design's early results |
| `prototype/` | Look and feel tests of the 3D board. They do not run as they stand |
| `references/` | Course material, not in git. Available only on Sagar's machine |

## Getting started

You need Node 20 or later, and Python 3 for the probes.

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
| `npm run build` | Type checks and builds the site |
| `npm run preview` | Serves the built site |
| `npm test` | Runs core, method and oracle tests |
| `npm run lint` | Runs ESLint and checks import boundaries |
| `npm run test:e2e` | Runs browser tests, after `npx playwright install` |
| `npm run test:api` | Runs server tests against a development database, once the server exists |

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

These show that under the slide rules CONWIP's output is W/6 up to 6 cards, and that kanban's half speed comes from the game's turn order, not a real card shortage. They cover capacity 1 with no randomness.

## Settings

Copy `.env.example` to `.env.local` once the server work starts. Never commit real values.
