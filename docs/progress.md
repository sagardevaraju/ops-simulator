# Progress

Newest first.

## 2026-11-03, review findings fixed in the guard rail tests and the design

Section A of `docs/reviews/open_findings_2026-11-01.md` (on `build/engine`), items 1 to 16. Values are assumed under Sagar's instruction of 2026-10-31, as relayed, and not decided by him. The tests accept an assumed approval line, and none is committed. No guard rail cell has run. The plant spec and data model now use the plan form, and the engine change list is in the design. The engine itself is unchanged. These merges are not reviewed by Sagar.

## 2026-11-01, paused by Sagar

No agent or loop is running. `docs/RESUME.md` says where each branch stands and how to restart, and `docs/reviews/open_findings_2026-11-01.md` holds the open fix lists.

## 2026-10-31, item 46 folded in and guard rail tests drafted

The gate outputs, the spec changes and the known changes below are in the design. "Plan check after the gate" there names what went stale. The classmate tests are cut. A fresh reviewer's check of the plan is still due before item 8.

`docs/guard_rail_tests.md` holds Tests A and B for the lesson, on a new seed, with no cell run. The lesson stays exploratory until they pass.

**Next, for Sagar:** approve the guard rail tests with his choices, and decide the hidden capacity form and the objective numbers in the design's "Gate outputs required before Stage 3".

## 2026-10-31, mapping path recorded

Sagar chose the guard rail as the game's lesson: buy a cap for its guard rail, not its WIP saving. The outputs are in `docs/mapping_outputs.md` and "Results" in `docs/gate_report.md`. Interface and server work can start. The lesson stays exploratory until its own recorded tests pass.

## 2026-10-31, gate result: no go by the recorded rule

The sweeps ran under the approved hash. RT1 and RT2 fail, so the single claim is dropped and the project takes the mapping path. See "Results" in `docs/gate_report.md`.

**Next:** record the mapping path's outputs, which interface work waits for. Engine work does not wait.

## 2026-10-31, build started on Sagar's go

**Decided by Sagar:** go ahead with building now, before seeing the gate results. Engine work and hand traces come to him as one batch review on `build/engine`, and his hand check happens there. The paper test and the classmate and group tests are cut, so nothing can claim classmate evidence.

**Running:** the reporting sweeps, on `gate/item-5-model`. Their verdict is still reported and may change the claim the deck can make.

**Next:** items 8 to 10 and 12 on `build/engine`, then the parallel items.

## 2026-10-31, gate tests approved

**Approved by Sagar:** the recorded tests, with all 19 choices accepted as proposed, including RT4's capture share of 0.75. He said to mark the pending items approved and go to the next phase.

**Not done, and not marked as done:** the hand check of the first 8 rounds. Stage 1's exit check and the Verification Plan require Sagar to have done it himself, and traces stay unmarked until he has. The sweeps do not depend on it.

**Next:** run the recorded sweeps and bring the results for his go or no go.

## 2026-10-31, gate test findings fixed

**Merged:** pull request 3, the specs, approved by Sagar with his six decisions marked in them. The design still needs these changes folded in at item 46, including per attempt secret seeds.

**Open:** pull request 4. The recorded tests are ready for Sagar to read and approve. 80 checks pass, and the guard still refuses a reporting run. Reviews of the fixes are in `docs/reviews/gate_tests_fix_reviews.md`.

**No reporting sweep has run, and no recorded test result is known.**

**Next:**

1.  Sagar reads `docs/gate_report.md`, makes his choices, and approves with the printed line. If he changes a number, run `--numbers --write`, reread and reword, then `--numbers --reworded`.
2.  After his approval, run the sweeps and bring the results for his go or no go.
3.  Interface and server feature work waits for that.

## 2026-10-31, loop stopped for Sagar

**Merged:** pull requests 1 and 2.

**Open:**

*   Pull request 3, item 3 specs, waiting on Sagar's approval and his calls on the listed decisions.
*   Pull request 4, gate model, sweeps and draft recorded tests. The model is reviewed and sound, with 72 checks passing. The recorded tests have five majors left, in `docs/reviews/gate_tests_final_review.md`.

**No reporting sweep has run, and no recorded test result is known.** Reviewers were told not to estimate any.

**Known changes to fold into the design at item 46:**

*   Literal raw time from release is 3/p + 3.
*   Replanning starts after the warm up.
*   Recorded tests move the planner's figure and hold SCV steady, and the cap is sized from the planner's figure at load 1.00.
*   Release pacing uses a fifth random stream.
*   The hidden capacity form for the decision game must say how it separates capacity and variability.
*   The five contradictions listed in pull request 3.

**Next:**

1.  Fix the five majors in the recorded tests if Sagar agrees, then bring them for his approval.
2.  After his approval, commit it, run the sweeps, and bring the results for his go or no go.
3.  Interface and server feature work waits for that.

## 2026-11-03, `build/foundation`, items 11, 13 and 14

*   **Every named setting in `src/experiments/settings.ts` uses the record's seed 20261110,** so it reproduces its recorded twin digit for digit. That seed runs about 2 standard errors low on CONWIP output in two cells, cap 10 literal and cap 8 none (mapping section 7), and item 42's cross check saw the same at cap 10 literal. A deck number from a named setting carries that luck.
*   **The course check** at 200,000 rounds runs only through `runBatch`, never as a scenario or a share link.
*   **Levels have three states:** growing, settled, or not yet settled. Only a settled level is shown as a figure.
