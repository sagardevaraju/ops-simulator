# Resume Here

**Paused by Sagar on 2026-11-01. No agent or loop is running.** Read this first, then `docs/local_trial_plan.md`, `docs/goal.md` and `docs/reviews/open_findings_2026-11-01.md`.

## To restart

Open a session in `.claude/worktrees/build-engine` and paste:

> Resume the ops-simulator project from docs/RESUME.md, then continue with /loop toward "ready for formal trial locally" in docs/local_trial_plan.md. Run at most two agents at a time. Assume approval at Sagar's points as the plan says, and never record a check he must do himself as done. Stop and ask him when a check fails twice for the same reason, when a step would leave this project or host anything, or when nothing can proceed without him.

## Where things stand

The goal is phase 5 of `docs/local_trial_plan.md`: the whole product running locally, ready for a formal trial, at its quality bar. Work is in phase 0 and phase 1.

**The gate:** no go by the recorded rule, on 2026-10-31. RT1 and RT2 failed. Results are in `docs/gate_report.md`, and the data in `probe/results/gate_model.json`. Sagar gave the go to build before seeing the results, and chose the lesson: buy a cap for its guard rail, not its WIP saving. It's in `docs/mapping_outputs.md`, and stays exploratory until the guard rail tests pass.

## Branches

All are in `.claude/worktrees/`, and all are pushed. Nothing here is merged to `main`, which is at PR 3's merge. Test results were measured when pausing, on each branch's commit before any work in progress commit. The two WIP branches were not rerun on their final state, apart from the guard rail tests.

| Worktree, branch | Contents | State | Next |
| --- | --- | --- | --- |
| `build-engine`, `build/engine` | Reviewed engine, push and CONWIP (items 8, 9, 10, 12) and the plan. This is the integration base | 370 tests pass. Review findings fixed, with no second independent review | Merge the other branches here as they finish |
| `agent-a2f74a0410def5bc6`, `gate/item-5-model` (PR 4) | Gate model, results, map, item 46 design update, guard rail test drafts | Gate checks 80 passed. Guard rail checks 48 passed. Report mode refuses, as it should. **WIP commit**: section A's test fixes are partly done and its design fixes have not started | Finish section A |
| `build-server`, `build/server` | Server foundation (items 17 to 21) | 370 and 176 API tests pass. **None of section B is fixed.** Only the engine fixes were merged | Fix section B, starting with the blocker |
| `build-foundation`, `build/foundation` | Validator and share links (item 11), experiments (item 13), cross check cells chosen before any run | 447 tests pass. **Item 14 and the cross check are not done.** `src/checks/` holds only fixtures, and there is no `src/ui/testTab.ts` adapter | Finish items 14 and 42's cross check. Picks up the plan form when section A settles it |
| `build-design`, `build/design-system` | Visual direction, in `src/ui/styles.css` and fonts | **WIP commit.** The build passes, and the showcase, screenshots and possibly `docs/design_system.md` are missing or unfinished. Nobody has judged the look | Finish the brief below |

## Order to continue

1.  Finish section A, because it settles hidden capacity. Then change `plant.ts`, record the approval as assumed, run the guard rail sweeps, and report the outcome plainly.
2.  Fix section B and re-review the server.
3.  Finish the design system: `docs/design_system.md`, `spike/style_showcase.html`, screenshots at 1440 and 390 wide in light and dark in `docs/design_screens/`, with fonts bundled and licenses noted. The title is "Push and Pull Production Control Simulator". Job is the term, never coin or penny. Sample numbers are labelled as sample, and the guard rail as exploratory. Then have independent Fable designers review it.
4.  Finish item 14 and the cross check. Merge everything into `build/engine`, then merge PR 4 and the rest to `main` per the plan.
5.  Continue the plan's phases 1 to 5.

## Rules that must hold

*   **Assumed approvals:** Sagar said on 2026-10-31 that he can't approve when asked, so assume approved and continue. Record them as assumed, with the guard rail form "ASSUMED under Sagar's instruction of 2026-10-31, not read by him". Tell him afterward.
*   **His checks stay owed:** he has not hand checked any trace. Traces stay `checkedBySagar: false` and out of the deck's correctness list. He also owes the look and feel judgment, explaining the lesson without notes, and the real device checks.
*   **Scope:** all files and actions stay in this project. No hosting, deploy, accounts or public release without him. Vercel and Turso accounts are due Nov 10, and anything needing them stays listed as unverified. Classmate tests are cut.
*   **Models:** never Haiku. Sonnet or above for code, Opus for review, Fable for design reviews.
*   **Writing:** no dashes in prose, no semicolons, short replies, and an analogy before formal terms. Pull request text never lists what is left for him to do.

## What interrupted this

*   **Usage limits:** four agents at once hit the session limit on 2026-11-01. Run at most two at a time.
*   **Sleep:** a closed lid or manual sleep kills agents. Ask for keep awake at the start of a run.
