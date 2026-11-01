# Gate Tests: Reviews of the Fixes

**Target:** the fixes to the five findings in `gate_tests_final_review.md`. Two fresh Opus reviewers. No reporting sweep ran, and no recorded test result is known.

**First review:** no blockers and four majors. "What go really asks" was not equivalent to the go rule, `capture_live` used `all` where it needed `any`, changed numbers could make sentences false, and nothing exercised the real file. All four were fixed.

**Second review:** no blockers and three majors, all about changed numbers. Sentences went false at other values, inconsistent files passed load, and `capture_live` ignored RT1's floor. At the proposed numbers the report was correct. In 150 made up worlds there was no mismatch with the section's conditions, excluding worlds within 2% of the push floor WIP requirement, and RT4 failed in 17 of 22 go worlds.

**Fixes after the second review:** any change to the numbers now blocks the approval line until the report is reread and that is declared. Inconsistent files are refused on load. `capture_live` now counts RT1's floor. These were checked by the suite and by their own new tests. **They had no third independent review.**

**Left as is:** the code can check only that a rereading was declared, not that it happened. A new committed file in `probe/` that shadows an imported module is not covered by the approval hash. The verdict path has run only on made up records, so a crash that only real records would trigger is not excluded.
