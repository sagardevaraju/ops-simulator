# Stage 9: Implementation Readiness Re-audit Report

**Target:** `docs/design/push_pull_simulator_design.md`, "Detailed Implementation Plan", line 714 to the end, plus the contracts in the Technical Plan. Line numbers refer to that version. This is the one re-audit this stage allows.

| Reviewer | Status | Raw result |
| --- | --- | --- |
| `egm-implementation-readiness` | Completed | 1 Blocker, 12 Major, 10 Nit |
| `egm-codebase-details` | Completed | 1 Blocker, 12 Major, about 20 Nit |
| `egm-style` | Completed | 1 Blocker, 7 Major, 6 Nit |

**Verdict: fails the Zero Decision Rule, but narrowly.** The six earlier blockers are resolved in substance. One new contract fault remains, and one scheduling error was rated a blocker by one reviewer. Stages 1 and 2 can start, since item 5 is Python written apart from the contract. Items 8, 10 and 12 must wait for the fixes below.

No reviewer ran code. All traces are by hand, and all Vercel, Turso, npm, Vite and Playwright behavior is unverified.

## Status of the earlier blockers

| Blocker | Status |
| --- | --- |
| B1 engine contract | Largely resolved, with N1, M3 and M5 remaining |
| B2 round order | Partly resolved. The literal sequence matches `slide_rules.py`. None omits steps (N1) |
| B3 HTTP contract | Resolved at blocker level, with M6 and M7 remaining |
| B4 schema | Polled row and rooms switch resolved, with M6 remaining |
| B5 gate | Resolved at blocker level, with M9 remaining |
| B6 synced hand play | Resolved by item 47 |

## Blockers

**N1. The module contract cannot produce both hand off values** (lines 386 to 389, 406 to 408, 420, 919, 1010; raised by two reviewers; keeps Stage 8 Major 2 open). The contract has `finish`, `start`, `release` and `endOfRound`. Station 3 frees its card after its start under literal, and before all starts under none. A hand trace shows each placement fails somewhere:

| Where shipping goes | Literal | None |
| --- | --- | --- |
| `endOfRound`, as line 389 suggests | CONWIP gives W/7, not W/6 | 1 card gives 0.5, not 1.0, and CONWIP gives W/4 |
| Inside `finish` | 1 card breaks at round 1, because Station 3 reuses its card in the same turn | Correct |
| After the start, inside `start` | Correct | CONWIP gives W/4 |

2 card fits only by packing its collect step into `start`, and `hand_off.py` runs collect both before and after the starts. "Cards return at once" names no mechanism, because the engine does not know a module's cards. Item 3's paper sketch tests only 2 card. **Guidance:** add a hook such as `transfer(state, station, emit)` for ship, collect and card return. Literal per station is finish, start, transfer, with release last at Station 1. None is all finish, all transfer in the order 3, 2, 1, release, then all start. Require item 3 to sketch all four methods under both values, and decide whether the second collect stays.

**N2. Item 42 cannot pass on its date, and the hard stop depends on it** (lines 416, 727, 739, 919, 961, 1010; raised by all three). Half speed and full speed kanban need 1 card (Nov 18) and 2 card (Nov 21), but item 42 is due Nov 15. Items 26, 31, 32, 34, 35 and 47 cannot start until it passes, yet item 26 is due Nov 18. **Guidance:** split it, with a CONWIP and push part for Nov 15 that the hard stop uses, and tie the kanban cases to items 25 and 33.

## Major

**Contract and engine**

* **M1. Batch starting state does not work for kanban** (lines 385, 410, 817). A job in Station 1's pile holding a Station 3 card or a P card breaks card ownership. `initialState` has no hand play or batch input. Hand play at other card counts has no setup, and starting jobs have no order arrival time.
* **M2. Core cannot import what the engine needs** (lines 398, 764, 840, 847). `runRound` in `src/core` takes a `Module`, but the contract sits in `src/methods/contract.ts`, and the import rule forbids that. `replay` has no module input. Item 8 omits `State` and `Module`. **Guidance:** move the types to `src/core/types.ts` and pass the module in.
* **M3. Hand play has no round advance or turn model** (lines 393 to 398, 414, 445, 491, 788). No end of turn or end of round action, no rule for how a player's `finish` uses a plant value below capacity 1, and "active turn" and "group's turn" are undefined though the poll rate and stuck flag depend on them.
* **M4. Drift detection cannot work as described** (lines 401, 442, 443, 492, 508, 914). Hashes after different sequence numbers cannot be compared, and `actions` has no summary or hash column.
* **M5. Share links conflict with the core rule** (lines 315, 764, 845). `src/core/shareLink.ts` must compress JSON, but core may not use packages or page features. **Guidance:** move it out of core and name the method.

**Rooms and server**

* **M6. The room flow has no state or storage** (lines 77, 393 to 397, 446, 463, 505 to 509, 924, 1037). No action or route carries a proposal, no column holds hidden decisions, reveal state or lock, and nothing says a reveal bumps every group's version. The guided round count has no field. `commit` is both an action and a route. A second commit is refused, while a retry is promised.
* **M7. Route shapes and credentials are incomplete** (lines 452, 458, 461, 462, 483, 894 to 897, 956). `join` returns no scenario, seed or versions, so a joining client cannot replay. The seed is published at reveal, yet replay needs it earlier. No route exchanges the admin token, and an admin's `chat` names no group. `transport.ts` has no method list.

**Plan order**

* **M8. Stage 1 provisioning depends on Stage 3 files** (lines 724, 877, 892, 902, 1024 to 1027). Item 45 applies a schema item 17 creates later. Item 22 tests a rewrite by Nov 12, but `vercel.json` arrives in item 20. `spike/spike_function.ts` sits outside `api/`, so it may not deploy (unverified).
* **M9. The Nov 18 multiplayer check depends on Nov 21 work** (lines 728, 924, 956). It needs the admin token exchange and server lookups in item 32. The "bare test page" has no file.
* **M10. Test items are missing from the stage table** (lines 727, 1000, 1005, 1015, 1020). Items 41 and 44 have no date, though a Nov 15 check needs browser hashes.
* **M11. "Rerun the Stage 9 audit" has no referent** in the plan's own stages (line 1032). **M12.** "It follows CONWIP hand play" can read as a build dependency, while hand play arrives after the game's check (lines 909, 728, 943, 752).

**Gate and game**

* **M13. The sweeps have no base plant** (lines 805 to 818, 254, 266, 226, 302). No capacity or k per row, no value for "near exponential" or "longer horizon", no E2b cap values, no outage station, no rate reset rule for replanning, and no sweep for pairing, pacing or stock. E2b alone is about 216 cells, or over 200 million rounds, with no speed plan (estimate). Line 188 reduces the risk, since Sagar approves settings in the recorded tests. "20% steps" conflicts with the table's 10% steps, and 12.8 cards conflicts with whole cards.
* **M14. The Python cross check is not sound as written** (lines 800, 1010). Deterministic and equation cases have no interval. A correct TypeScript mean falls inside an independent Python 95% interval only about 83% of the time, so correct code would fail across many cells (reviewer's calculation, not a run). `gate_model.json` has no stated contents. **Guidance:** compare the interval of the difference, name the cells, and account for multiple checks. Course figures apply only to the five station line.
* **M15. Parts of the core game loop have no owner** (lines 29, 93, 909). No item builds the watched push run, and push has no hand play. The prediction score has no formula. Both shape the fun and the lesson.

## Nits

Recorded and left open: the load test target at line 497, `npm run test:load -- --confirm` at line 1045, no `dev` or `preview` script, the minimal page having no file, FNV 1a width and byte encoding, no route for reading saved results, no join rate limit value, the 90 minute limit having no enforcing side, reads expiring a session before the cron extends it, no fallback if the rewrite fails, `clientId` and "wrong version" each having two meanings, no owner for the debug bundle and stuck flag, addon imports and local fonts in items 27 and 28, no human check of phone frame rate, the Nov 27 "freeze" wording, item 22 under a Stage 3 heading, and the `start.ts` revision wording in item 23.

## Checked and accurate

W/6, W/3, the 6 round release to ship and 3/p + 2 by hand trace. Slide setups and the MRP schedule against the Class 02 text. Week 06 slides 47 and 49. The profit table and 22.32 recalculated. Capacity p/k and SCV (1 - p)/k. Three.js 0.187.0 against `prototype/three_bundle_entry.js`. The prototype's models. The remote URL and `.gitignore`. Every server route has an owning item.

## Not checked

Results of any probe or sweep, repository privacy, all tool and hosting behavior, the workbooks, the textbook and original slide files, `probe/penny_probe.py` and `probe/probe2.py`.
