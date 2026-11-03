# Open Review Findings, 2026-11-01

These are the fix lists that were in progress when work paused. Decisions here were made under Sagar's instruction of 2026-10-31 to assume approval. Mark them as assumed in the documents, not as decided by him. Each code fix needs a test that fails without it.

## A. Guard rail tests and design, on `gate/item-5-model`

The tests part was partly done and saved as a work in progress commit, so check the diff against this list. The design part had not started. Never run or estimate a guard rail cell beyond smoke level before the approval line is committed. Do not change `docs/gate_report.md` above the results marker or the hashed gate files.

**Tests**

1.  **Blocker:** accept a second approval form, "ASSUMED under Sagar's instruction of 2026-10-31, not read by him". Store which form applied in the result file and show it in what the deck may say. Do not use "APPROVED by Sagar".
2.  Test A's high side: state that it is one curve with different step lengths and a hard arithmetic bound. Report output gained beside WIP added in the decisive row. A is not independent of B.
3.  Test A can't really fail near output 0.75. Add a second stated reference near output 0.62, where the outcome is open. A pass at the first reference reads "replicated on a new seed". Reword "same size" to "no larger", and disclose that the percent yardstick depends on hand off.
4.  Test B: the lower bound alone decides "not a WIP saving", and the upper bound decides "same curve". Use 0.90 as the lower bound, and have the deck state the measured size. Require reach of at least 0.7617 for any game claim.
5.  Outcome table: add B straddling, B with too few counted cells, B failing under one hand off value, and an integrity failure. Keep a per clause evidence label in every state. The flood half is arithmetic too.
6.  Lesson conditions: add "around output 0.75" and "when orders exceed capacity", in the docs and game wording.
7.  Report mode allows only `--test all` and the default path, with no `--out` and no partial file blocking the full run. One interval method for settled growth. Reject a wrong warm up on any record and a file with one hand off value. Run `verdicts()` on the real file with invented records as a kept test. Make the model checks a condition, or run them, and hash them if the guard relies on them. Record the 8 seeds the mapping used, or say they can't be recovered. Label Test A's rate 0.78225 if B's settled rule would call it unsettled.
8.  Any change after the sweeps is a new exploratory test with both results reported, never a rerun.

**Design**

9.  The player must discover the guard rail. Before the panel, ask for a prediction of what 20% off costs on each lever, then offer one free rerun on the same hidden value with the other lever. Literal caps 8 to 15 may meet the objective in every row, so if a cap can't fail, change the objective or the menu so the choice is real, from measured cells only.
10. Use the planner sized cap (W0 plus 4) in the guard rail table, not cap 12. Label the flat line arithmetic, with one measured point.
11. Label the panel's charts exploratory in every state, name the cap, define the failed state. It stays exploratory after a pass unless it gets its own recorded test.
12. Score floor WIP only when settled, otherwise ask only "settles or keeps growing".
13. One wording on failure, "failed its test", everywhere.
14. Hidden capacity: adopt the plan form, as assumed. Update `docs/plant_spec.md` "Hidden capacity" and the data model fields (`capacityError`, `planCapacityPpm`, `orders.ratePpm` per attempt, `decisions.value` as a share of plan for rates). Fix "retry on a new plant" and "true capacity revealed" to a new plan figure and "the plan was x% off". Use `e2b_capacity_error` for the deck's robustness row. Fix the claim that labels do not depend on the form. Label "5% to 10%" as post hoc, with literal 1% to 7% from output 0.62 up. Drop `customerWaitTarget` from `decision.objective`. Add a sensitivity check for the 90% output bar, and use 41 of 45 if RT1's bound is meant. List what the engine must change in `plant.ts`, then change it.
15. `docs/goal.md` rows on engine review, access tests and guard rail approval: approvals are assumed and merging follows CI plus an independent Opus review. Each merge is recorded as not reviewed by him. Hand traces stay out of the deck's correctness list until he checks them.
16. Change `vercel dev` wording in the design to the local harness for `test:api`.
17. After these, a fresh reviewer checks the plan against the gate, as item 46 requires. `CLAUDE.md` in the repository still says the Nov 10 gate comes first.

## B. Server foundation, on `build/server`

None of these is fixed yet. The branch only merged the engine fixes.

**Blocker**

*   The class code can use up all 30 groups and nothing recovers them, `join.ts:39-42`, `limits.ts:27`. Count only groups with an active member and reuse an empty one. Cap class code joins per address in a way that lets a real classroom through. Return the code kind from `lookup` so the interface can confirm before starting a group.

**Major**

1.  A reveal after minute 90 never reaches anyone, `poll.ts:110-112`, `polling.ts:193-195`. A poll keeps answering with the current phase until the session's expiry. The client must not stop for good while the session is live.
2.  Past the limit, refuse actions and joins, the same limit for both. Cap actions per group. Bound a session's total life from creation, so one action a night can't keep it alive. `action.ts:31-67`, `join.ts:101-121`.
3.  Throttle only `last_activity_at`. The session version moves every time a summary changes, `action.ts:63-65`, `limits.ts:11`.
4.  A correct code must never be refused by a limit that only counts failures, `limits.ts:27-39`.
5.  Make a join retriable with a client generated join id. A lost reply returns the same seat and token, and a reload resolves to the same seat, `join.ts:62-98`.
6.  Functions must load as plain ESM under Node, with a test that runs the built output with no loader. Whether Vercel accepts it stays unverified.

**Minor**

1.  `EXISTS` conditions so an action after leave or End session, and a join after End session, can't land.
2.  A join racing the nightly clear fails cleanly with no orphans.
3.  `takeSessionSlot` doesn't spend a slot on a failed create, `session.ts:85`.
4.  `failed_lookups` rows stop counting at expiry, `limits.ts:50`.
5.  End session on a session on its read extension still returns `ended`, `db.ts:133`.
6.  A stale player token can't override the admin cookie or stop the loop for good, `poll.ts:119`, `polling.ts:133-141`.
7.  Bound join and leave churn per group.
8.  A duplicate action id with different content returns a conflict, `action.ts:41-42`.
9.  A throw in `onUpdate` doesn't kill polling, `polling.ts:282`.
10. Rooms require exactly 3 stations, `session.ts:33-34`, `transport.ts:153`.
11. `ACTIONS_SQL` and `CHAT_SQL` get a `LIMIT` with paging. Size limits count bytes.
12. `groups.flagged` stores the flagging seat and clears only when that seat sends a clean action. A flag moves the session version.
13. Rooms off also stops joins and actions, keeping reads.
14. A later join doesn't overwrite an admin reassignment.

**Fake against real.** `localFake.ts`: two tabs share a token, same settings refusals, shared expiry and extension logic, JSON round trip of all objects, versions per client, and injectable lost replies, 500s and rate limits. Its header comment lists every remaining difference.

**Tests.** Add tests for these surviving mutants: a leave not bumping the group version, a leave keeping its stations, no flag or hash stored on the group, no body size limit, no admin expiry check on poll, no unique index on action ids, versions not sent on join, the fake showing every attempt's decisions, chat length, chat orphan check. Add `test:api` to CI. Replace direct writes in `access.test.ts:87-94` and `transport.test.ts:42` once the real routes exist.

**Known and accepted for now.** A session made the night before a morning class expires at 3 AM and has still spent a slot. Sagar should know. No alert exists if the nightly job fails.

## C. Spec wording owed after the engine review

*   `docs/module_contract.md`: the hash order (a param array is count then values, zones first then boxes), and the `State` fields `ordersIn`, `transient?` and `strayCards`.
*   `docs/plant_spec.md`: the sentence saying capacity with downtime is "used for validator warnings only", since metrics use it too.
*   `docs/rule_table.md`: rule ids, and push and order rows. Ids live only in the modules until this is done, which is not acceptable as the end state.
*   `docs/data_model.md`: a line for `server_failure`, a 500 that the client shows as `server_unreachable`.
*   Engine: `shared.changeBox(-1)` ignores `strayCards`, which the kanban modules (items 25 and 33) must handle. Item 42's five station named settings are still owed.

## D. Left open on `build/server` after Sagar chose to simplify, 2026-11-03

The server aims at an honest class with an instructor watching, not one that resists every abuse. The admin's remove group, lock joins and fresh class code are the recovery. These stay open, to refine later:

1.  **No limits by address.** One person can start many groups, up to the 30, or join and leave one group many times. The 20 groups per address and the 6 rows per address were removed with `groups.started_by` and `members.joined_from`.
2.  **No cap on member rows per group.** Join and leave churn is bounded only by the 500 group rows per session and the nightly clear.
3.  **The failed guess limit does not stop a guessing script,** since a correct code always passes. The free allowance and the dashboards are the real bound, as the design's risk table now says.
4.  **The fake has no addresses, no admin cookie and no nightly clear,** and `adminManage` answers `not_found` there. Its header lists all eight differences.
5.  **Unverified until real accounts exist:** Turso concurrency, Vercel loading the ESM functions, the rewrite to one dispatcher, and the cron time zone.
6.  **Tests still write commit, reveal, lock and reassign straight into the database,** until those routes exist.
7.  **No migrations.** `db/schema.sql` carries a version, the apply script rebuilds a local file from scratch, and it refuses a remote database built from another version.
8.  **`spike/sync_test.html` is not written.**
