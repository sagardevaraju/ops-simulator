# Handoff: the simulation mode, `build/simulate`

Branch `build/simulate`, made from `origin/build/ui` at `be384a8`. No pull request was opened and nothing was merged into another branch, as asked.

## What was built

**Run a simulation at `#/simulate`.** An instructor puts it on a projector and the class watches the line run itself.

* **Routes.** "Run a simulation" sits in the header next to "Learn the line" and "Plan a shift", and the footer's "For instructors" points at it. The old experiments screen moved to the unlinked `#/_experiments`, like `#/_checks`, and its tests pass there. An old `#/experiments` link lands on `#/simulate`.
* **Setup.** The methods come from the engine's `METHODS`, keeping those that can run a whole line. Each method's controls come from its own params. A param that the catalog marks as required "unless" another param has a value drops out of play then: push's pace while every order goes straight in. The shared controls are how fast orders come in, how often a machine breaks down, and how long a breakdown lasts. A note under them gives what the line can finish, from the engine's `stationCapacity`, and an amber flag appears when orders reach or pass it.
* **Running.**
  * Play, Pause, One round, four speeds, Reset, and Hide settings.
  * Space plays and pauses. The right arrow runs one round.
  * Every round is the engine's `runRound`, through `src/ui/simModel.ts`.
  * The board is hand play's 3D stage, dark only. The flat board takes over without WebGL, or with `?flat`. Reduced motion makes every move a jump.
* **Live numbers.** There are three tiles, each with a big number and a running uPlot chart from the new `liveChart` in `src/ui/charts.ts`:
  * Jobs shipped each round, the average over the last 50 rounds.
  * Jobs on the floor right now.
  * Start to finish, with order to shipping beside it, which includes the wait outside the line.

  One plain sentence sits under each board. It reads what the engine did, and holds a trend for 10 rounds before it changes, so it never flickers.
* **Take down and Bring up.** Each machine has a button over it.
  * The tag reads "Goes down next round", then "Down", then "Back up next round".
  * A random breakdown reads "Broken down, N more rounds".
  * In compare a press acts on both lines, and the settings say so.
* **Changing settings mid run.** Orders and breakdowns apply from the next round, where the engine reads them, and a note says from which round. A change to the method or its params offers "Restart with these settings" or "Keep the current run". Reset and "Try different luck" also start over with what the settings panel shows, so a waiting change is never lost.
* **Compare.** Two lines run on the same luck, with chips, numbers and chart lines side by side. With the settings hidden, the two boards sit side by side, so both boards, both sentences and the big numbers fit a 1440 by 900 screen.

## ASSUMED under Sagar's instruction of 2026-10-31, not read by him

These are in `docs/rule_table.md` under "The simulation mode" where they touch the model.

1. **The plant.**
   * Three stations, each finishing its job in a round 8 times in 10, as on the decision game's base plant.
   * Orders arrive at random, at most one a round, from 0.30 to 1.00 a round.
   * The literal hand off, as in hand play.
   * Breakdowns come in four plain steps, from never to about once every 20 rounds a machine, lasting 1 to 20 rounds.
2. **The starting values.** Orders 0.60 a round, breakdowns "Sometimes" for 5 rounds, push at the slide's pace of 1.00, and CONWIP at 12 cards rather than the slide's 7. Measured on this plant over 4,000 rounds and 6 lucks: 7 cards finish only 0.58 jobs a round, so orders at 0.60 pile up outside without end. 12 cards ship 0.603 a round, as push does, with 9.3 jobs on the floor against push's 10.4. The contrast between push and pull shows when the instructor raises orders past what the line can finish. A unit test pins both facts.
3. **Take down and Bring up call the engine's `holdStation` between rounds**, rather than passing the press in the next `runRound` actions list. `runRound` applies its list with this same function once a round's work is done. So a press between rounds gives exactly the state the press would have given in the list of the round just played, and it takes effect at the next round's start, which is what "Goes down next round" says. Passing it in the next call's list would take the machine down one round later than the label says. `tests/ui/simModel.test.ts` checks that the two states hash equal.
4. **Smaller choices:**
   * A run stops at 10,000 rounds.
   * Switching between one line and compare starts the run over.
   * Compare opens on two different methods.
   * The card post on the 3D board has seven slots, so it shows at most seven cards, and the count beside it gives the real number.
   * Push's post reads "No cards in Push".

## Notes for the merge with `build/modes`

* Kanban and MRP arrive through `METHODS` with no change here. Until someone adds words for them in `METHOD_WORDS` and `PARAM_WORDS` in `src/ui/simModel.ts`:
  * They show under their own id.
  * Their params show under the labels in their own `ParamSpec`.
  * Their hue comes from the id's prefix, `kanban` or `mrp`.
* A `byLoop` param renders one slider per loop. No real `byLoop` param existed to test it against, so check it once Kanban lands.
* **Coupling to the other branch:**
  * This branch did not edit `src/board/three/`, `src/board/session.ts`, `src/methods/` or `src/ui/handPlay.ts`.
  * The screen uses the stage through `Stage`, `webglAvailable` and `BoardView` only.
  * `viewOf` in `src/ui/simulate.ts` builds a `BoardView`. If `build/modes` changes that type, `viewOf` needs the same change.
* The default CONWIP start of 12 cards lives in `PARAM_WORDS`, not in the module, so the module and catalog are unchanged.

## Commits

To be filled in with the final list.

## Test lines

To be filled in with the final run.

## What the reviews found and what was fixed

To be filled in.

## Not done

* The `humanizer` skill is not installed in this session, so the copy had a manual pass instead. No on screen prose has a dash or a semicolon, which a browser test checks.
* Only Chromium ran. WebKit is not installed here, and no real GPU or projector was tried. Headless rendering runs at about 3 rounds a second at the fastest speed.
* Cards cannot change partway through a run. The engine keeps them in the state, so the screen offers a restart instead, as asked.
* The painted "Card return" lane shows on push's board too, since it is part of the stage's floor texture, which this branch does not edit.
* Hand traces of these runs by Sagar have not been done.
