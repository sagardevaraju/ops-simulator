Status: resolved. All proposed fixes and listed nits applied by auto accept. Remaining nits are accepted tradeoffs. Stage 9 has used its one re-audit.

# Goldfish Annotated Review Report: Stage 9 Re-audit

**Target:** `docs/design/push_pull_simulator_design.md`

**Source of findings:** `docs/reviews/implementation_readiness_reaudit_report.md` (N1, N2, M1 to M15, nits).

**Summary:** every blocker and major has a PROPOSE FIX below. 0 ESCALATE, 0 CONTEST. Nits are DECLINED unless listed under "Nits worth fixing". No further audit follows this resolution, because the stage's re-audit is used.

**Status of the values:** numbers below are starting values, untested, except the contract test under N1. Sagar approves the gate settings when he signs off the recorded tests.

## Blockers

### [N1] Module contract

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** Tested. `probe/round_contract.py` runs CONWIP, 1 card, 2 card and MRP as modules with `finish`, `start`, `transfer` and `release`, driven by one engine that holds the setting. It matches `probe/slide_rules.py` round by round for 8 rounds for each traced method, and for 20 rounds for MRP. Output under each setting:

| Method | Literal | None |
| --- | --- | --- |
| CONWIP, W cards | W/6, 1.0 at 6 cards | W/3, 1.0 at 3 cards |
| 1 card, slide cards | 0.5 | 1.0 |
| 2 card, slide cards | 0.5 | 1.0 |

  The earlier second collect in `hand_off.py` is not needed, so it is dropped. The test covers capacity 1 with no randomness.
* ***Proposed Edit:*** in the `Module` type, add `transfer(state, station, emit)` for ship, collect and card return, and remove `endOfRound`. "The round" becomes: **Literal:** for each station 3, 2, 1: finish, start, transfer, then release after Station 1. **None:** all finish, all transfer, release, then all start, each in the order 3, 2, 1. Item 3's sketch covers all four methods under both values. `probe/round_contract.py` joins the repository as the reference.

### [N2] Item 42's date

* ***AI Suggestion:*** PROPOSE FIX
* ***Justification:*** A plain scheduling error.
* ***Proposed Edit:*** split item 42. By Nov 15: CONWIP and push cases, which the hard stop uses. Kanban cases are due with items 25 and 33.

## Majors

### Contract and engine

* **[M1] Batch start.** PROPOSE FIX. `initialState(params, lineLength, mode)`, with mode `slide` or `batch`. Slide uses the slide setups, and hand play uses slide card counts only. Batch starts with an empty line and every card free in its owner's box, so jobs enter only through `release`, after the warm up handles the transient. Every job then has an arrival time.
* **[M2] Types.** PROPOSE FIX. `Module`, `State` and the rest live in `src/core/types.ts`. `runRound` and `replay(settings, log, module)` receive the module as an argument, and `src/methods/contract.ts` is removed. The method list stays in `src/methods/index.ts`, and the interface passes modules in.
* **[M3] Turn model.** PROPOSE FIX. Add an `endTurn` action. A station's turn ends when its player presses "Done", a round ends after Station 1's, and the turn order is 3, 2, 1. The active turn is worked out from the log. A player's `finish` is allowed only if the station's plant value succeeds, or the app shows that the machine did not finish this round. Hand play uses capacity 1 by default, and the tutorial plant has no random failures.
* **[M4] Drift.** PROPOSE FIX. Each action carries the sender's state hash and a summary, stored in `actions`. Other clients compare their own hash at that sequence. A client that differs shows "out of sync, reload", and flags its next action. The health strip shows that flag.
* **[M5] Share links.** PROPOSE FIX. Move to `src/ui/shareLink.ts`, using the browser's `CompressionStream` and base64url (browser support to be checked at setup).

### Rooms and server

* **[M6] Room flow.** PROPOSE FIX.
  * Add a `propose` action, visible to the group through its poll. This carries the teamwork step.
  * `commit` is a route that stores the decision in a new `decisions` table (group, attempt, method, value, prediction), and logs a `committed` marker so rewind is blocked.
  * `sessions` gains `attempt`, `revealed_attempt`, `locked` and `guided_rounds`.
  * Reveal bumps every group's version, and `poll` then returns the revealed decisions.
  * A retry is a new attempt: solo at once, and in a room when the admin starts it through `admin/manage`.
  * Rooms use the slide setup and tutorial plant for hand play. The admin moves the session from guided play to the decision.
* **[M7] Routes.** PROPOSE FIX.
  * `join` returns the scenario, versions, hand play seed and token.
  * The decision seed and hidden capacity stay on the server until reveal, because nothing needs them earlier. This closes the replay leak for that seed.
  * Add `admin/login` for the token exchange. `chat` from an admin names a group.
  * Tokens travel in the `Authorization` header, and the cookie is for the admin only.
  * Item 3 lists error codes and `transport.ts` methods.

### Plan order

* **[M8] Provisioning.** PROPOSE FIX. Item 45 creates the project, databases and settings only. The schema is applied in item 17, by `scripts/apply_schema.ts`. The spike uses a temporary `api/spike.ts` and a minimal `vercel.json` with the rewrite, which items 19 and 20 replace. If the rewrite fails, routes merge into up to 11 grouped function files. Item 22 moves to a Stage 2 heading.
* **[M9] Nov 18 check.** PROPOSE FIX. `admin/login`, `lookup`, `join` wiring and `reveal` move into items 19 and 26. Item 32 keeps management and boards. The bare test page becomes `spike/sync_test.html`.
* **[M10] Test dates.** PROPOSE FIX. Item 41 is due with each module. Item 44 is split: `tests/e2e/hash.spec.ts` by Nov 15, solo journeys by Nov 18 and Nov 21, and room journeys with their items.
* **[M11] Wording.** PROPOSE FIX. "Rerun the Stage 9 audit" becomes "have a fresh reviewer check the plan against the gate outputs".
* **[M12] Order.** PROPOSE FIX. State that this is player order. Before hand play exists, the game opens directly, with the Nov 18 check run that way.

### Gate and game

* **[M13] Base plant.** PROPOSE FIX, with this base row for all sweeps:
  * Three stations, k = 1, success chance 0.80, so plan capacity is 0.80 per round.
  * Even release pacing and steady orders, with random orders as their own row.
  * E2b caps are 7 and 12. Load is measured against true capacity.
  * E5 outage is at Station 2, from round 2,000.
  * Unbalanced line: Station 2 at 0.70. A replanning planner resets to its last measured output.
  * Course robustness: five stations, success chance 0.05, so one job takes 20 rounds on average and rates scale by 0.05, with 10% steps and a horizon of 200,000 rounds.
  * Fractional caps appear only in the equation check, and simulation rounds to the nearest card.
  * Add a pairing row and a stock note. Explore at 50 replications, and report at 200, using vectorized Python to keep runtime workable.
* **[M14] Cross check.** PROPOSE FIX. Deterministic and equation cases must match exactly. For 5 named cells, the 99% interval of the difference between TypeScript and Python means must include zero. `probe/results/gate_model.json` lists cell, settings, means and standard errors. Course figures run only on the five station line. Little's Law holds within 1% on stable runs.
* **[M15] Game loop.** PROPOSE FIX. New item 48, `src/ui/pushDemo.ts`: a 30 round auto played run of push at the plan rate, on the same board, with play, pause and a one line takeaway, by Nov 21, and on the table view if the board is late. Prediction score: 100 minus the mean absolute percent error across predicted quantities, floored at 0.

## Nits worth fixing

FNV 1a is 32 bit over little endian 32 bit integers. `npm run test:load -- --confirm`. Add `dev` and `preview` scripts. Line 497 says preview, not production. Item 4 adds a minimal `index.html`. `results` gets read and delete. Joins are limited to 10 a minute per address. The poll route ends a session past its 90 minutes. `clientId` becomes `actionId`, and "wrong version" becomes "wrong app version". The Nov 27 row reads "Submit". Items 27 and 28 list the Three.js addons and fonts. Reads treat a session as active through the extension, so a session is not cut off before the job runs. "Half speed" in item 42 says "at slide cards".

## Recorded and left open

The remaining nits in the re-audit report stay open as accepted tradeoffs.
