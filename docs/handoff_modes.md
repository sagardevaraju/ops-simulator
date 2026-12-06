# Handoff: game modes and taking machines down

Branch `build/modes`, made from `origin/build/ui` at `be384a8`. Built on 2026-11-04 in one cloud session. Nothing is merged and no pull request is open, as asked. Every choice below that the slides or Sagar did not make is ASSUMED under Sagar's instruction of 2026-10-31, not read by him. No trace has been checked by hand: every one says `checkedBySagar: false`.

## What was built

### Task 1: the engine modes

*   **Three modules** in `src/methods/`: `kanban1.ts` (1 card, slides 22, 30, 31), `kanban2.ts` (2 card, slides 26 to 28) and `mrp.ts` (slides 36, 37). They follow `docs/rule_table.md` and "The four methods" in `docs/module_contract.md`. Each works with literal and none hand off. Each is in `METHODS` and in `src/core/methodCatalog.ts` with its params:
    *   1 card: `cards`, one count per loop, raw loop first. The slide value is 3, 1, 2, 1.
    *   2 card: `production` (1, 2, 2) and `move` (4, 1, 2), one count per station.
    *   MRP: `schedule` (4, 2, 2, 1, 4, 4, 4, 4). This is a new list shape, `byRound`, and the validator checks its length. It also checks the length of `byLoop` lists.
*   **Independent checks,** in `tests/methods/modes.test.ts`:
    *   **Python traces.** `src/checks/fixtures/generate_mode_traces.py` imports `probe/slide_rules.py` and `probe/round_contract.py` read only. It records the board after every round into `src/checks/fixtures/traces/kanban1.json`, `kanban2.json` and `mrp.json`, and the TypeScript is compared column by column. The traces cover:
        *   12 round slide traces.
        *   300 round traces under both hand off values.
        *   Batch starts.
        *   The other card placements.
    *   **The throughput table** in `rule_table.md`, run on the TypeScript engine itself:
        *   1 card, slide cards: 0.5.
        *   1 card, one extra card at Station 1: 0.5.
        *   The 1, 2, 2, 2 placement: 1.0.
        *   2 cards at every station: 1.0.
        *   2 card, slide cards: 0.5.
        *   2 card, one Station 1 move card changed to a production card: 1.0.
        *   All six single moves from the slide's 1 card placement: 0.5.
        *   The full 27 cell "each station needs 2 cards" grid.
    *   **The Results table** and the paper sketch of 2 card in `module_contract.md`.
    *   **The shared contract test,** `tests/methods/contract.test.ts`, now runs on all five modules.
    *   **The hidden checks page,** `#/_checks`, has a new fast check with the same trace comparison.
*   **Push in hand play:** push gained a slide start, the slide 33 places with no cards, and the slide rate of one job a round. Its batch path, every push and CONWIP result, and every recorded hash are unchanged. Two existing tests changed as a result: the contract test that said push is batch only, and a validator test that refused a push hand game.
*   **Inferred readings** are recorded in `docs/rule_table.md` under "The engine modules for 1 card, 2 card and MRP" and "Check round in hand play".

### Task 2: modes in the hand play game at `#/play`

*   **The picker** opens the game: Push, CONWIP, 1 card Kanban, 2 card Kanban, MRP. CONWIP is chosen first, and its experience is otherwise unchanged. Each mode has:
    *   a one line pitch, a short plain intro, its rules as four plain lines and a goal;
    *   the slide's starting position;
    *   Check round, rewind, "Play the round" from round 4, and a level end that sums up what happened.
    The words are in `src/board/copy.ts` (`MODE_COPY`, `RULE_WORDS`, `outcomeWords`). The level end lessons are in `src/board/summary.ts` and say only what the player's own rounds show. The pause menu and the level end both lead back to the picker. 2 card's level runs 12 rounds, so its slowdown from round 10 shows. The others run 8.
*   **Every move goes through the engine.** `src/board/session.ts` takes a mode. 2 card's fetch is recorded as the free moves the log allows and must hash equal to the engine's own hand off.
*   **2 card's cards:** production cards are pink with a P and move cards are blue with an M, on crates, in each station's free card box and on the flat board. 1 card cards carry their owner's station number, and raw cards carry R. 2 card's finished piles stand behind the next rack, with a count.
*   **MRP's plan:** shown as one number under each round in the HUD, with this round's number highlighted.
*   **Push and MRP** have no card post and no card return lane, and the raw stock is the thing to click.

### Task 3: take down and bring up

*   **One panel, by Sagar's design direction of 2026-11-04.** Clicking a machine selects it and opens a single machine panel at the bottom left. It names the machine, says its state in words and holds the one Take down / Bring up button. Clicking elsewhere or pressing Escape closes it. Clicking the active machine still finishes its job first, and selects it once it has had its try. Keyboard users open the same panel from the hidden action list. On the flat board, clicking a station selects it, and the side panel is the one place.
*   **States:**
    *   Going down: a red outlined "Goes down next round" flag over the machine, and a "Cancel the take down" button.
    *   Down: a solid red "Down" flag. The machine goes dark and its name greys out and is struck through.
    *   Coming back up: "Down, back up next round", with the button disabled, since the engine cannot cancel a bring up.
*   **Rules:** a hold takes effect at the start of the next round, through the engine's `hold` action. Check round plays the same holds on its clean copy, so a hold is never blamed. A rewind to a round's start drops holds made in that round. The coach never asks a machine that is down to finish.

## Commits

| Commit | What |
| --- | --- |
| `3715287` | Add 1 card kanban, 2 card kanban and MRP engine modules |
| `8e3a770` | Run the hand play session in all five modes |
| `eba8f37` | Add the mode picker and take down switches to hand play |
| `bbc4b81` | Show the 1 card, 2 card and MRP traces on the hidden checks page |
| `4f7ac84` | Screenshots from the browser tests |
| `4162d65` | Take machines down from one panel, and keep the coach in the slide order |
| `023ff67` | A skipped step the rules called for stays due, the flat board's empty button, test fixes, this handoff and the screenshots |

## Test lines

*   `npm run build`: "built in 3.34s".
*   `npm run lint`: exit 0, "no dependency violations found (82 modules, 227 dependencies cruised)".
*   `npm test` (Vitest, root is the repo): "Test Files 17 passed (17)", "Tests 782 passed (782)" on `4162d65`. After the last change, `tests/ui` gives "Tests 80 passed (80)". The final full run's line is in "Last full unit run" below.
*   **Playwright, Chromium only,** since WebKit is not installed here. The full suite ran with all 50 tests: 43 passed and 7 failed.
    *   Five of the failures were real, and each is fixed:
        *   two stale test expectations;
        *   a test query that matched hidden labels;
        *   the flat board's empty button;
        *   a CONWIP skipped start that the coach stopped flagging.
    *   Two were timeouts while the full unit suite ran at the same time.
    *   The rerun of `handPlay.spec.ts`, `modes.spec.ts` and `experiments.spec.ts` gave 35 passed and 1 failed. That failure was a wrong expectation, and once fixed it gives "1 passed". `home`, `game` and `checks` passed in the full run.
*   **New tests:**
    *   `tests/methods/modes.test.ts`: the traces, the throughput table and the Results table.
    *   `tests/ui/modes.test.ts`: every mode against the engine's rounds, a coach follower in every mode, holds, and Check round.
    *   `tests/e2e/modes.spec.ts`: the picker, each mode played to its level end, 2 card's cards, MRP's plan, 1 card's own cards, take down and bring up from the panel, CONWIP with a machine down, layout at 1440 and 1280, and the flat board.
    *   `src/checks/modeTraces.ts`: the fast check on the hidden checks page.

## What the reviews found and what was fixed

**Opus game designer playtest of every mode.** It found the model correct in all five modes, with shipped totals matching the course.
*   **Blocker, fixed:** in both kanban modes the coach told the player to start a job after shipping or fetching had freed a card. That broke the slide order, so Check round then flagged the player for doing what the coach said, and End turn nagged players who had played correctly. The fix:
    *   The coach now follows the literal order.
    *   A step the player skipped while the rules called for it stays due, as a skipped CONWIP start does.
    *   A step that was not possible when the player moved on has passed, as a 1 card start whose card only came free by shipping.
    A test plays every mode as a player who does exactly what the coach says: each game is clean and ships the course table.
*   **Majors, fixed:**
    *   The coach no longer asks a machine that is down to finish.
    *   The CONWIP level end names a down machine as the reason no job shipped, and drops "The line is flowing" after downtime.
    *   Check round cites the start rule when a machine holds a job the rules did not start.
*   **Minors, fixed:**
    *   MRP says 21 jobs at Station 1, 20 waiting and 1 in its machine.
    *   The kanban downtime lines say only what the board shows.
    *   The flat board gives the real reason a start cannot happen.
    *   The cancel button reads as an action.
*   **Not fixed:** fetch and ship are one click at Station 3 under 2 card, because they are one engine hook.

**Fable UI and UX review, two passes.** Both passes found the coach blocker above, now fixed.
*   **Fixed:**
    *   The toast is centred again. Its centring was lost in the build, which was a bug before this branch too.
    *   Status colours sit on the flag, not the button.
    *   A held machine is dark with its name struck through.
    *   Keyboard order reaches the moves before End turn.
    *   The picker dialog is labelled "Pick how to run the line" and its tiles show a focus ring.
    *   Copy changes: "Back to the home screen", "Fetch and ship" and "Free move cards".
    *   "R" is explained in the 1 card key, and kanban card marks stand larger.
    *   The flat board shows one intro line, with the rest behind a disclosure, and its legend fits the mode.
    *   The coach plate may move further down to clear the counts.
    *   The per machine switches were replaced by the single panel above.
*   **Not fixed, by choice:**
    *   Check round reports the earliest turn off the rules. That is Sagar's decision of 2026-10-31.
    *   The amber bars for rounds with no shipment are the existing CONWIP level end.
    *   The flat board's segmented control uses the shared component's style.
    *   Inbound racks draw at most 15 crates, and the count shows the rest. MRP's pile goes past that.

## What is not done

*   Sagar's hand check of the new traces, and his reading of every ASSUMED item above.
*   The `humanizer` skill is not available in this account, so the copy had a manual pass and both reviewers' reads. No dashes or semicolons appear in on screen prose.
*   **Environment:** the container's Chromium is the full browser at `/opt/pw-browsers/chromium`, while the project's Playwright pins a headless shell build that is not installed. So the browser tests ran with an uncommitted local config. It points at that binary and serves an empty `favicon.ico`, which the full browser requests. The site has had a real `favicon.ico` since pull request 34. Nothing in the repository depends on it.
*   **Timing under load:** while the two reviewers' browsers were running, some long play through tests, including untouched CONWIP ones, hit their 3 minute limit. The long new tests have a longer limit.
*   The design system document is not updated for the pink production card token or the machine panel.

## Last full unit run

On the final tree, `npm test` gives "Test Files 17 passed (17)" and "Tests 784 passed (784)".
