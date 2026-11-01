# Plan to a Local Formal Trial

**Status: in force, assumed approved.** Sagar said on 2026-10-31 that he can't approve when asked, and to assume approved and continue. This plan carries the working loop in `docs/goal.md` to one stopping point: the whole product runs on this machine, ready for a formal trial. It does not replace the design. Item numbers are from `docs/design/push_pull_simulator_design.md`.

## What "ready for formal trial locally" means

All of these hold on one command, `npm run trial`, with no accounts and nothing hosted:

1. **Solo:** a new user learns by hand play, watches push, commits to a rate or a cap against a hidden capacity, predicts, sees the reveal and retries.
2. **Methods:** CONWIP, 1 card, 2 card, MRP and push all work and pass their traces and oracle checks.
3. **Group play:** an admin and 2 groups, in separate browser windows or on phones on the same network, join by code, play, commit, reveal and chat, using a local server and a local database file.
4. **Correctness is visible:** the test tab shows live checks, and each lesson number can be rerun from a named setting.
5. **Graphics:** the graphics gate has no open blockers or majors.
6. **Lesson wording:** the game says only what the evidence supports. See "Guard rail tests" below.
7. **Checks:** build, lint, unit, oracle, API and browser tests all pass in Chromium and WebKit, and an independent Opus review has no open blockers or majors.

## Not part of this plan

Hosting and accounts (items 22 and 45), the load test (item 36), deployment documents and the deck (items 37 to 39). They follow the trial. Classmate tests are cut. Anything that only real Vercel or Turso can confirm stays listed as unverified.

## How it runs

The loop in `docs/goal.md`, restarted with `/loop` and the prompt below. Each pass takes every item whose dependencies are met, builds independent items in parallel on separate branches with Opus or Sonnet, and has a fresh Opus agent review the result. No agent uses Haiku. Work stays inside this project.

> Continue the ops-simulator project toward "ready for formal trial locally" in docs/local_trial_plan.md. Read that file, docs/goal.md and docs/progress.md first and follow the loop they define. Assume approval at Sagar's points as the plan says, and never record a check he must do himself as done. Stop and ask him when a check fails twice for the same reason, when a step would leave this project or host anything, or when nothing can proceed without him, and then end the loop and say exactly what is needed.

## Phases

| Phase | Items | Done when |
| --- | --- | --- |
| 0. In progress now | Engine review and fixes. Item 46 and the guard rail test drafts. Server items 17 to 21 | Review has no open blockers or majors. Design matches the gate result |
| 1. Foundation | Merge the gate branch (PR 4). Items 11, 13, 14, 15, 16, and a local server and `npm run trial` | The site starts locally and shows live checks and experiment charts |
| 2. Decision game | Items 23, 48, 24 and 25, then 26 and 47 | A new user finishes a decision round alone, and 2 groups commit and reveal locally |
| 3. Hand play | Items 27 to 30, and 33 | All methods play by hand. Hand traces pass. Item 42's kanban checks pass |
| 4. Finishing features | Items 31, 32, 34 and 35, the rest of 43 and 44, and local run instructions | Scenarios, admin, results and chat work. All tests pass |
| 5. Trial readiness | Graphics gate, full independent review, one rehearsal of a whole trial by an agent in a browser | The definition above holds, with evidence recorded in `docs/progress.md` |

Phases 1 to 4 overlap where dependencies allow. The engine and method modules freeze when phase 3 ends, and after that they change only through a correctness fix.

## Sagar's points

The loop doesn't stop at these. It takes the recommended option, records it as assumed under his instruction, and tells him. Merging needs CI and an independent Opus review with no open blockers or majors.

| Point | What the loop does | What stays owed by Sagar |
| --- | --- | --- |
| Guard rail tests | Records the approval as assumed, then runs the sweeps | He may change them. A change after the sweeps needs a new seed |
| Engine batch | Merges once CI and the review pass | The hand check. Traces stay `checkedBySagar: false` until he does it |
| Server access tests | Merges once CI and the review pass | Reading them |
| Trial readiness | Records the evidence and stops the loop | His judgment of look and feel, and what the trial covers |

The loop still stops for anything outside this project, hosting or deploys, accounts, or making the repository public, and when a check fails twice for the same reason.

## Guard rail tests

The lesson is exploratory until these pass. If they fail, the game teaches only what the recorded data shows, with the lesson labelled as exploratory, and the loop stops to ask him.

## Risks

*   **Stacked branches:** engine and server changes sit outside `main` until his reviews, so later work builds on unreviewed code. A correctness finding in his review can force rework in later phases. His engine batch is most useful early in phase 2.
*   **Local is not hosted:** a local database file doesn't prove Turso's behavior or free limits. Passing here doesn't prove the hosted game works.
*   **Slow push flood runs:** long flooded push runs are slow in the engine, and item 13 must measure this before the experiment screen relies on them.
*   **Fun is unproven:** with classmate tests cut, only Sagar's own judgment at the trial tests it.
