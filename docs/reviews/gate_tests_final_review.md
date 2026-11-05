# Gate Tests: Final Review

**Target:** `docs/gate_report.md`, `probe/recorded_tests.json` and `probe/gate_sweeps.py`, at commit `03a3f9a`. No reporting sweep ran, and no recorded test result is known.

**Verdict:** not ready for approval. No blockers and five majors, each small. All 72 model checks pass.

1. **RT1's 90% and most of RT4 cannot affect the outcome.** All three errors at load 1.00 read one CONWIP record, so RT2's output match needs at least 0.762, which is 95.2% of capacity. The 90% then never decides go, and RT4 can barely fail under a go. In effect go asks three things: the growth bound holds in stable cells, the cap ships at least 0.762, and push at e 20% holds at least the cap divided by 0.70 on the floor. The report should say so, and RT4 needs rewording.
2. **The stable half of the claim can pass with a cap that does nothing.** Its wording says the cap "keeps the backlog from growing", yet release on arrival has no outside backlog. Reword to "does not create a growing backlog", and report the held fraction in RT1.
3. **Approval covers only the numbers file.** A committed change that makes go always true still counts as approved. Include a hash of the code and report body, and write the commit into each result.
4. **Using the owner's choices breaks the model checks.** Tests hard code the proposed numbers, and prose goes stale when K changes.
5. **"Hand off" is never defined in the report**, though go requires both values.

Also: `--settings` lets through a CONWIP cell with `release_pattern` set to random, which is probably the same plant.
