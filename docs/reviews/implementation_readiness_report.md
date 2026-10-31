# Stage 9: Implementation Readiness Report

**Target:** `docs/design/push_pull_simulator_design.md`, "Detailed Implementation Plan", line 642 to the end. Line numbers refer to that version.

| Reviewer | Status | Raw result |
| --- | --- | --- |
| `egm-implementation-readiness` | Completed | 5 Blockers, 11 Major, 8 Nit |
| `egm-codebase-details` | Completed | 1 Blocker, 19 Major, 9 Nit |
| `egm-style` | Completed | 0 Blockers, 13 Major, 17 Nit |

**Verdict: fails the Zero Decision Rule.** An agent could not build this plan from the document without making impactful decisions. The phasing, cut rules, file names and human checks hold up. What is missing is the contracts between the parts: the engine contract, the round order, the HTTP API, the schema and the gate sweeps.

**What can start:** Stage 1 can start. Blockers B2 and B5 and Stage 8 Majors 1, 2 and 3 must be settled before item 5 is written. Item 3 can settle B1, B2 and B4 if it becomes an owner reviewed step with stated content.

**Consolidated:** 6 Blockers and 27 Majors, with duplicates merged. No reviewer ran code. Library and hosting behavior recalled from memory is unverified.

## Blockers

**B1. The engine contract and action vocabulary are left to the implementer** (lines 715, 744, 754, 764, with 369 to 382 and 409). Item 3 asks for "one page" with no required content, and the Nov 4 exit check does not cover it. Item 8 lists type names with no fields, and `cell` is undefined. `runRound` does not say how player actions relate to `release`, `stationTurn` and `endOfRound`. Nothing defines action types, payloads, the rewind record, what happens when replay meets a failed action, or the state hash's algorithm and canonical form. **Guidance:** put TypeScript signatures, the action union, the canonical hash input and the invalid action rule in the plan, and add owner approval of item 3 to the Nov 4 check.

**B2. The order of events inside a round is unspecified, and this changes graded numbers** (lines 727, 754, 764, 924). The contract has no call order for `release`, the station loop, order arrival or metric sampling. Item 5 starts from two sources that disagree: `probe/probe3.py` releases before Station 1 starts, giving a 5 round card cycle, and `probe/slide_rules.py` releases after, giving 6. Starting positions are undefined below 7 cards: `conwip(cap)` in `slide_rules.py` fails its assertion there. No checked code reproduces W/6, and the "measured" claim at line 188 cannot be reproduced from the repository. **Guidance:** add one numbered round sequence covering arrival, each station's turn, release, sampling and timestamps, one starting state rule per method and line length, and state that the slide order governs.

**B3. No HTTP contract exists for any server function** (lines 801, 838, 865, 870, 880, 887). No route has a method, request or response shape, status code, credential location or error mapping. The combined poll has no reply shape. Items 19 and 21 run in parallel and must agree on an undocumented interface. **Guidance:** add one route table, and have the transport interface and `tests/api` cite it.

**B4. The database schema has table names only** (lines 715, 791, 796, 806, 865). No columns, keys, foreign keys, cascades or retention values. The usage counter, clearing record, rate limits and rooms switch have no storage. The polled version row is not stated as per session or per group, which decides whether one group's action wakes every client, and so the free limit result. Every record has `expires_at`, while saved data must survive. An environment switch may need a redeploy, which is forbidden during class. **Guidance:** put the schema in the plan, name the polled row and decide where the switch lives.

**B5. Items 5 and 6 cannot produce a defensible gate** (lines 727, 732, 737). Item 6 points to Objections that exist only in `docs/design/concepts_brief.md`. No sweep has grid values, horizons, replications, seeds or interval methods. Item 5 must implement separate capacity and variability, and kanban with orders, yet those are gate outputs. The model has no line length setting or per station capacity, though the robustness test uses five stations. **Guidance:** add a sweep table with factors, levels, horizon, replications, seeds and metrics, and state the provisional model forms.

**B6. Synced hand play has no plan item, yet an exit check needs it** (lines 657, 681, items 26 and 30). "Two groups finish a guided game" is due Nov 21. No item owns guidance limited to a seat, seat assignment, idle takeover or rewind agreement. This holds only the multiplayer track. **Guidance:** add an item.

## Stage 8 Majors that block implementation

| Finding | Blocks | Why it must close first |
| --- | --- | --- |
| Major 1 | Item 7 | The test of the claim may be unable to produce a real go |
| Major 2 | Items 3, 5, 25 | "None" cannot be built under the contract |
| Major 3 | Items 8, 9, 42 | The unit choice is fixed into every hash and fixture |
| Major 4 | Items 9, 40 | No hash function is named |
| Major 5 | Items 23, 30 | No plant, seed or hand off value for hand play and the link to the game |
| Major 6 | Items 3, 30 | Part of B1 |
| Major 7 | Items 13, 23 | A no go has no item to build the map |
| Major 10 | Item 32 | The Nov 18 solo check needs `start.ts`, which arrives later |
| Major 11 | Item 26 | A group of one cannot commit |
| Major 12 | Line 943 | The plug in check cannot run if `pushReplan.ts` is not built |

## Major: gate and model

* **R1. The gate has no decision owner or freeze mechanism** (lines 653, 737, 669). Name Sagar as approver, require a commit before item 6, and add an item that copies outputs into the design and reruns this audit before item 8.
* **R2. Plant and scenario values are undefined** (lines 744, 749, 759). No scenario field list, seed range, breakdown frequency, hidden capacity derivation, validator limits or share link encoding. If rule versions enter the hash, a correctness fix changes all machine luck.
* **R3. `gate_model.py` is called throwaway, but a permanent test depends on it** (lines 726, 727, 924, 939). Vitest cannot call Python without a stated method. A stored JSON result with its generating command would keep `npm test` free of Python.
* **R4. Oracle tests lack expected values and tolerances** (lines 914, 919, 924, 941). The course figures are not listed, limiting cases are not enumerated, and traces have no schema, round count or authorship process. Item 40's seed checks state setups and no assertion.
* **R5. `docs/rule_table.md` cannot support "every method module cites this table"** (lines 705, 764, 943). It has no row for fixed rate push, release on arrival or order rules, and no rule ids. Editing it also breaks the empty diff at line 943.
* **R6. No gate path after a no go in the rule text** (line 669 against 165, 181). Line 669 stops all feature work "before a go", which conflicts with the mapping path.

## Major: dependencies and order

* **R7. The solo track depends on multiplayer item 21** (lines 666, 784, 808 to 811, 828). `transport.ts` and `localFake.ts` should move to the solo track, with `polling.ts` staying.
* **R8. Multiplayer exit checks come before any screen that could run them** (lines 655, 656, 801, 811, 867 to 870). "Two devices stay in sync" is due Nov 15 with no screen. A session from a saved scenario needs `api/scenario.ts`, due Nov 21.
* **R9. The test tab has no place for its check logic** (lines 771 to 774, 916 to 924). The logic lives only in `tests/`, which cannot ship in the site. Name a shared folder under `src/` and a fixture path.
* **R10. Test items have no dates, and some Nov 15 checks need later routes** (lines 655, 667, 909 to 934). Item 42 gates server work with no stage. Item 43 needs `api/admin.ts` (Nov 21) and `api/chat.ts` (Nov 24).
* **R11. Later items change earlier files but list only Create** (lines 830 to 833, 872 to 875, 884 to 887). `src/methods/index.ts`, `api/poll.ts` and `src/entries/main.ts`.
* **R12. Item 4 says Create for `.gitignore`, which exists and protects course material** (line 717). A template could drop `references/`. Mark it Modify and state which lines stay.

## Major: server and hosting

* **R13. Room behavior rules are named but not stated** (lines 796, 801, 811, 828, 838, 887). The machine assignment rule, idle takeover, health strip, stuck flag, rate limit values, chat length, backoff and token storage.
* **R14. How reveal results reach players is undefined** (line 838). Results are computed in the admin's browser, the class sees each group's result, and the objective verdict is private. This is also an untested access rule.
* **R15. Requirements with no owning item** (lines 429, 434, 415, 153, 454, 436, 394, 870). Content security policy, admin summary route, code lookup route, wrong version refusal, replay link, session counting.
* **R16. Deployment and provisioning have no steps** (lines 644, 720, 784, 791, 806, 816, 942). No item creates the Vercel project, Turso databases or environment settings, or applies the schema. Item 22 must measure CPU per call by Nov 12, but nothing it could measure exists until Nov 15.
* **R17. The function count sits at a limit recalled for Hobby** (items 19, 20, 26, 31, 32, 34, 35). The plan has exactly 12 function files, and the reviewers recall a limit of 12. See the note under "Checked after the review". Decide whether to use one dispatching route.

## Major: tools and client

* **R18. Packages and scripts are not named** (lines 644, 717 to 720, 938 to 942). No linter, boundary check, coverage provider, load test runner, or handler style. Item 4's scripts do not match the verification commands.
* **R19. The test setup does not fit the Vite and Vercel split** (lines 717, 931 to 934, 939, 942). `vite` does not serve `api/` (unverified). Choose among `vercel dev`, a preview deployment and direct handler imports. `vitest.config.ts` must limit what `npm test` runs.
* **R20. Sharing `src/core` with `api/` and one `tsconfig.json` is undecided** (lines 717, 759, 793 to 801). DOM code, workers, Node functions and a pure core need a config split and an import rule. ESM relative imports may fail in Vercel functions (unverified).
* **R21. The interface approach and routing are open** (lines 460, 779, 776). Plain HTML is implied, not chosen, and there is no routing scheme or chart decision.
* **R22. The prototype covers less of the board than items 27 and 28 imply** (lines 842 to 850). The models exist, but there is no ray casting, `Board` reads global `Sim` and `UI`, the layout has no outbound pile, card box or second card type, jobs past 27 are hidden, and it stacks after 9 while line 465 asks for flat first. It has no Three.js version or addon path in the plan.
* **R23. The table view cannot carry hand play** (lines 676, 852 to 855). Item 29 has no move input.
* **R24. Stated requirements have no test** (lines 934, 944, 614, 616, 617). 30 frames per second, the 30 second cell, the 5 MB first load, a phone in the hash check, CUJ 6 in a browser, failure injection for CUJ 5, and "readable at phone width".
* **R25. The hash claim is wider than its tests** (lines 655, 720, 916 to 919, 934, 949). Line 614 requires Chrome, Safari, a phone and Node. Item 44 uses Chromium and WebKit, and Playwright's WebKit is not shipped Safari (unverified). No file holds golden hashes.

## Major: wording an implementer could misread

* **R26. Slip rules are ambiguous** (lines 657, 118, 676, 678, 680, 683, 860). "First stage" reads as schedule Stage 1. "Not passing by Nov 20" names no test. The stepper is built only if the gate keeps it, but slip steps assume it exists. Alternative C ships "with hand play following", yet has "no hand play to rewind".
* **R27. Rule statements disagree** (lines 692 against 940, 759 against 694, 784 and 880 against 345 and 394, 943 against 679 and 875). The import rule differs between agents and the check. Utilization and the dry run are joined in one sentence. Solo "no function calls" omits the code lookup exception. The plug in check names a module that may not exist.

## Nits

* Line 940: "import nothing outside themselves" conflicts with methods importing core types, and float sums cannot be linted. State where non integer math is allowed.
* Line 683: "the demand queue" is undefined. "Each system" at lines 669 and 945 breaks the vocabulary.
* Line 860: "a stated number of rounds" is not stated, and the tutorial plant has no spec. Line 828: the number of scripted groups is not stated.
* Lines 654, 946: no item produces the paper round materials. Lines 658, 907: "final art" has no item, and no step links deck numbers to settings. Deck format has no owner or date.
* `CLAUDE.md` line 9 calls a plant a three station line, against design line 17.
* `.gitignore` has no entry for `coverage/`, `test-results/` or `playwright-report/` (unverified).
* Prototype fonts come from Google Fonts, which affects the content security policy and license records.
* `plantVersion` and `versions` differ, and `cell` also means an experiment cell.
* Lines 659, 670: two freezes. Line 667: items 34 and 36 are not in the hard stop list. Line 681: "first to slip first" is garbled, and "chat extras" and "synced hand play" match no item.
* Line 691: "models coins or money" could conflict with cost and profit units. Add that abstract cost and profit units are allowed.
* Lines 705, 693, 710, 732, 737, 791, 796, 850, 870, 914 and 934 have smaller wording issues, recorded in the reviewer's report: unclear citation rules, "a stated concern", "Brief Objections", a garden path in item 7, list attachment in item 17, off switch against rooms switch, "the counting test", "click through boards" and "six user journeys".
* Lines 650 to 660, 786, 815: the schedule table has no stage numbers, and item 22 is due Nov 12 under a Nov 15 heading.

## Checked and accurate

The repository remote, that course material is not tracked (weak evidence), the seven deck parts against the assignment, the robustness inputs and optima against the workbook dump, 22.32 in the notes, the models in item 28 against the prototype, and item numbers 1 to 39 each appearing once in the schedule.

## Checked after the review

* **Function limit, R17:** confirmed in Vercel's runtime docs (updated 2026-08-12). Without a framework, every file in `api/` is one function, and Hobby allows 12 per deployment. The plan has exactly 12, and R15 needs more routes, so the plan needs one dispatching route or merged routes. Whether `api/_lib/` files count was not confirmed.
* **W/6:** the figure came from a throwaway script run in this session, which is not in the repository. `probe/slide_rules.py` cannot reproduce it. The reviewers' hand traces agree with it. B2's fix must add it to the repository.

## Not checked

All Vercel and Turso behavior unless noted above, Vitest, Vite and Playwright defaults, `@libsql/client`, the need for `@types/three`, all simulated results, `probe/penny_probe.py` and `probe/probe2.py` beyond searches, the original `.pptx` and `.xls` files, and the textbook.
