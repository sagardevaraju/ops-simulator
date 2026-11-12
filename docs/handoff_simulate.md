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
  * How long a job takes. Time on the floor and order to shipping, which includes the wait outside the line, sit side by side at one size. A cap moves the queue outside, so it never looks faster for customers than it is.

  One plain sentence sits under each board. It reads what the engine did, and holds a trend for 10 rounds before it changes, so it never flickers. It says the floor keeps filling only when jobs went on over the last 100 rounds at least as fast as the line can finish them, by the engine's `stationCapacity`, and the floor really rose. No trend shows before 100 rounds of history. A line with cards is never said to fill past them.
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
2. **The starting values.** Orders 0.60 a round, breakdowns once every 50 rounds (Custom, since the named choices are Never, Rarely and Often) for 5 rounds, push at the slide's pace of 1.00, and CONWIP at 12 cards rather than the slide's 7. Measured on this plant over 4,000 rounds and 6 lucks: 7 cards finish only 0.58 jobs a round, so orders at 0.60 pile up outside without end. 12 cards ship 0.603 a round, as push does, with 9.3 jobs on the floor against push's 10.4. The contrast between push and pull shows when the instructor raises orders past what the line can finish. A unit test pins both facts.
3. **Take down and Bring up call the engine's `holdStation` between rounds**, rather than passing the press in the next `runRound` actions list. `runRound` applies its list with this same function once a round's work is done. So a press between rounds gives exactly the state the press would have given in the list of the round just played, and it takes effect at the next round's start, which is what "Goes down next round" says. Passing it in the next call's list would take the machine down one round later than the label says. `tests/ui/simModel.test.ts` checks that the two states hash equal.
4. **Smaller choices:**
   * A run stops at 10,000 rounds.
   * Switching between one line and compare starts the run over.
   * Compare opens on two different methods.
   * The card post on the 3D board has a slot for every card in its loop, up to CONWIP's 30. Up to eight cards it is two rows of full size cards, as before. Past eight it keeps one footprint, five full columns wide and two full rows tall, and only the card size changes. The count over it is always the cards standing in it, so a card still flying home is not counted until it lands.
   * Every card is drawn once, and a round's card moves finish inside the round, the card first and then its job. A shipped job's card lifts off as its crate leaves the line and flies home in 0.55 of a round. A card's hop between a box and a job takes 0.3 of a round. Neither is ever longer than before. A new job waits on the raw stock pallet until its card is on it, and a job taking a new card holds where it is until that card lands on it. Any card still moving when the next round comes lands at once. At Fast cards change in place.
   * A job counts as shipped the moment it leaves the line, as its card lifts off for home, so the board's Shipped number is the engine's at every round and every speed, and it always ticks before the free cards count rises for that job's card. The crate still slides out of the packer's open front, back onto the conveyor and along it into the truck, never through the packer's side wall. The truck settles on its springs as each crate lands, its wheels staying on the floor, and always comes back to its resting height, however fast crates arrive.
   * A card coming home goes straight from its job onto the painted return lane at the lane's nearest point, rides the lane's centre line round every corner to the lane's end in front of the post, and only then steps up into its slot. It rides at an even pace, speeding up and slowing only at its ends, so on the long lane it moves fast but never jumps. On its way it passes under the floor words that sit on the lane, the station names and the Waiting and orders counts, for a frame or two each, most on two lines. Kanban floors paint no lane, so their cards hop as before.
   * A job goes into a machine and out of it through the machine's open front, so it and its card never pass through a column, a wall or the ram. It stands a little forward in the press and the packer, so the ram and the packer's roof never hide its card. Play and the home page do the same on every board whose jobs carry cards. A kanban card, which stands taller, can still meet the press's ram at the very bottom of its stroke.
   * The racks hold their queue in snake order, every other row running the other way, and the queue steps up in turn from the front, so no crate passes through another. A crate on the top layer of a rack stacked two deep rises in place before the crate stepping in under it moves. A job arriving at a rack sets off at once, rises straight up until it is clear of everything in the rack, crosses high over it and comes straight down into its slot once the last step has freed it. No job's move takes longer than 0.85 of a round, so every move is quicker at Fast, and in a long queue that also takes a new job each step is quicker at Normal.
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

On `build/simulate`, oldest first, after `be384a8`:

| Commit | What |
| --- | --- |
| `16a0822` | The simulation model, one line run round by round through `runRound`, with unit tests and the rule table rows |
| `0bdaa4e` | A live running chart, `liveChart` in `src/ui/charts.ts` |
| `5f7b4df` | Run a simulation at `#/simulate`, and the experiments moved to `#/_experiments` |
| `9faec9c` | Browser tests for the simulation mode |
| `d6b73ba` | The experiments and home tests pointed at the moved routes |
| `0a15b03` | This handoff, started |
| `b3e4a65` | The sentence made true and steady, and CONWIP started at 12 cards, from the instructor review |
| `528a143` | The screen's review findings fixed, from both reviews |
| `67a9a20`, `67b64e1`, `9996372` | Screenshots retaken |
| `55efbfc` | Filling said only when jobs go on as fast as the line finishes, and order to ship at full size |
| `6ed5a31` | The reviews recorded here |
| `4eb6cf0` | Filling no longer said once orders drop, and the cards at cap sentence held 10 rounds |

The last commit adds this file's final text and the screenshots from the final run.

## Test lines

From the final run on `4eb6cf0`:

* `npm run build`: "built in 871ms".
* `npm run lint`: "no dependency violations found (80 modules, 225 dependencies cruised)".
* `npm test`, Vitest with the repository as root: "Test Files 16 passed (16)", "Tests 619 passed (619)".
* `npx playwright test`: "45 passed (6.2m)". Chromium only, since WebKit is not installed here. The Playwright project wants browser build 1248, and this machine has 1243, so `/opt/pw-browsers` got a link from the 1248 folders to 1243, as on earlier branches. Nothing in the repository changed for it.

## What the reviews found and what was fixed

Two independent reviews ran on commit `5f7b4df`, each in its own worktree, and each rechecked the fixes afterwards.

**Fable, as a UI and UX designer, at 1440 and 1280.** It found six majors, and all six were fixed, as its recheck at `528a143` confirmed.

1. The board was too small to read from the back of a room. The stage is now `clamp(340px, 46vh, 600px)` tall, and the floor words have larger minimums.
2. Hide settings only widened the board. It now grows the board as well.
3. Compare pushed the lesson below the fold. With the settings hidden, the two lines now sit side by side, each sentence sits under its own board, and the big numbers fit a 900 pixel screen. With the settings shown, the boards still stack and the numbers sit below the fold. So hide the settings before projecting compare.
4. The number tiles were half empty. The live chart box no longer reserves the sweep chart's 230 pixels.
5. Space on "Show as table" started the run. It now opens the table.
6. Bring up dropped keyboard focus. It now uses `aria-disabled`, so focus stays on the button.

Minors also taken:

* The restart button is no longer a second primary.
* Compare opens on two different methods.
* The tile units sit on their own line.
* The readout strip stays blank until hover.
* One round shows its arrow key.
* The hold controls sit higher over the machines.

Minors not taken:

* The two compare sentences can match word for word. Each now sits under its own board, so they are no longer ambiguous.
* The flat board's own text is about 9 pixels.

**Opus, as an instructor running a class.** It found these majors:

* **M1:** the sentence called a flooding push line "keeping up", and flickered.
* **M2:** it claimed a capacity fact from 40 rounds, and called a CONWIP line at its cap "filling".
* **T1:** the default compare made CONWIP lose output. The slide's 7 cards are too few on this plant.
* **T2:** "Start to finish" hid the wait outside the line, so CONWIP looked faster for customers.
* **C1:** Reset and "Try different luck" quietly dropped a waiting card change.
* **C2:** cards cannot change mid run.

Its first recheck found M1, M2, T1 and C1 fixed, and C2 accepted as answered by a restart. T2 was partly fixed, and it raised a new major:

* **N1:** at a push pace below the orders, the sentence said the floor fills while orders piled up outside.

Both are now fixed: the sentence compares the rate jobs went onto the floor with capacity, and order to ship sits at full size. Its second recheck, at `55efbfc`, confirmed both fixed.

That recheck raised one more major. After orders were lowered partway through, the sentence kept saying the floor fills for about 57 rounds while the floor drained, because the 100 round window still held the old pace. Now "filling" also needs the floor to have risen over the window, and a unit test drops orders mid run to check it. This last fix had no independent recheck.

The same recheck raised minors:

* The cards at cap sentence flipped with "keeping up". It now holds for 10 rounds like the trend sentences.
* "First jobs" came back after round 15. It now reads "still warming up" until 100 rounds of history exist.
* Push at 0.70 orders, just under its capacity of 0.73, still shows "keeps filling up" in some stretches, when jobs went on that fast and the floor rose.

Minors also taken:

* Averages now run over 50 rounds.
* The "change from round N" note clears after 15 rounds.
* The table caption is fixed.
* The compare note says a machine taken down goes down on both lines.

Minors not taken:

* Space does nothing while a slider has focus. That is deliberate, so a slider keeps the arrow keys and Space.
* No marker on the charts shows where settings changed.
* At the default settings, push and CONWIP run the same. The difference shows once orders pass what the line can finish, so a class script should raise orders.

## Not done

* The `humanizer` skill is not installed in this session, so the copy had a manual pass instead. No on screen prose has a dash or a semicolon, which a browser test checks.
* Only Chromium ran. WebKit is not installed here, and no real GPU or projector was tried. Headless rendering runs at about 3 rounds a second at the fastest speed.
* Cards cannot change partway through a run. The engine keeps them in the state, so the screen offers a restart instead, as asked.
* The painted "Card return" lane shows on push's board too, since it is part of the stage's floor texture, which this branch does not edit.
* Hand traces of these runs by Sagar have not been done.
* When projecting compare, hide the settings first. With them shown, the two boards stack and the numbers sit below a 900 pixel fold.

## After the merge with `build/modes`, at `d0bcb0c`

* **All five methods run in the simulation.** The setup lists them from `METHODS` as one row each. 1 card, 2 card and MRP have their own words in `METHOD_WORDS` and `PARAM_WORDS`.
* **List params get small number boxes, one per entry.** These are 1 card's cards in each loop, raw loop first, 2 card's production and move cards at each station, and MRP's plan for 8 rounds. A value out of range snaps back to the nearest one allowed.
* **The board follows the method.** The card post holds the release loop's cards: raw cards under 1 card, Station 1's move cards under 2 card. Push and MRP have no post, and MRP shows its plan for the next round. Under kanban each station shows its own free cards, and 2 card shows its finished piles. 2 card's crates carry pink P and blue M cards. The flat board gets the same setup.
* **ASSUMED, in `docs/rule_table.md`:**
  * 1 card starts at 3 raw cards and 5 at each station.
  * 2 card starts at 2, 3 and 3 of each kind.
  * On this plant the slide's cards finish only about 0.35 and 0.39 jobs a round against orders of 0.60.
  * MRP's 8 round plan repeats up to round 200, the catalog's limit. After that the engine lets nothing new in, and the sentence says the plan ran out.
* **Fixed along the way:**
  * On the flat board, a crate in a machine caught the click meant for its station.
  * The floor chart labelled a small range 0, 1, 1.
  * Two browser tests now wait two frames: one after a resize, and one that ends while a 3D board is still starting. Headless Chromium otherwise failed the next page's screenshot.
