# Progress

Newest first.

## 2026-12-06, `site/favicon`, a tab icon

**Merged:** pull request 34. The site had no tab icon, so Chrome asked for `/favicon.ico`, got a 404 and logged an error on every visit. `public/favicon.svg` and `public/favicon.ico` (16, 32 and 48 pixels) now draw three signal yellow stations on one line over the dark background. `public/apple-touch-icon.png` (180 pixels) gives iPhones and Safari bookmarks the same picture, and `index.html` links all three. `scripts/local_server.ts` serves `.ico` files as `image/x-icon`. The content security policy already allows images from the site itself. The live site shows the icon only after the next deploy. The independent review found no blocker or major issue. Its minor points are fixed: the `.ico` link now says `sizes="32x32"` so browsers prefer the SVG, the touch icon stops a 404 from Safari, and the stale favicon note in `docs/handoff_modes.md` is updated. Not reviewed by Sagar.

## 2026-12-05, `chore/repo-cleanup`, a lighter repository before it goes public

**Merged:** pull request 33. The repository drops from 125 MB to about 80 MB. `docs/design_screens` is no longer tracked, and git now ignores the folder. The browser tests and `spike/screenshot_showcase.mjs` still write their screenshots there on every run. Five older game screenshots have no script that writes them any more, and they stay in the history. The one screenshot the deck uses is copied to `deck/images`, and `deck/build_deck.py` points at the copy. The 24 slide previews in `deck/preview` and two review diffs in `docs/reviews` are removed, since nothing used them. No app code changed. History is not rewritten, so a full clone is still about 300 MB. Not reviewed by Sagar.

## 2026-12-05, `readme/webp-30fps`, smoother README animations

**Merged:** pull request 32. The eight README animations are now animated WebP at 30 frames a second in full color. They replace the GIFs from pull request 31, which ran at 10 to 12 frames a second and looked laggy to Sagar. Every frame is stored in full. The first build blended each frame onto the last, and the independent Opus review found ghosting from that in the Plan result and the MRP breakdown clip. A frame by frame check against the source frames now finds none in any file. The two Plan clips were recorded again frame by frame at an exact 30 frames a second on seed 275, and the results clip crossfades from the running screen. Same views, same end frames and same numbers as before. Every file is under 9 MB so GitHub serves it as an image. The JPG fallbacks for reduced motion are unchanged. Not reviewed by Sagar.

## 2026-12-05, `readme/animated-visuals`, animated README visuals

**Merged:** pull request 31. The README's eight still images are now looping GIFs of the same views, each with the original JPG as the reduced motion fallback. No code changed. Watch, the MRP and card lines, the Summary and both class screens are cut from the trailer and end on the frame of the still they replace, so the quoted numbers still match. The two Plan clips are recorded on seed 275, which reproduces the old screenshot's results. An independent Opus review found no blockers or major findings, and its minor findings are fixed: fade frames trimmed, the Summary clip starts at the zoom, the Plan result holds for 4.5 seconds, and the Play, Plan and Watch clips share one shape. Not reviewed by Sagar.

## 2026-11-05, `cloud/group-round`, group play: join, a shared call, chat and the reveal

Items 24, 26, 34 and 35, for the decision round only. Hand play in rooms, the scripted demo groups, saved results and the scenario builder are not built. A class joins at `#/join`, and the instructor runs it at `#/admin`. The home page has one quiet line to the join screen, and the header is unchanged. Any member suggests a call, any member commits the newest one, and the reveal runs Plan's comparison in each browser from the published seed. Chat goes through the combined poll. No schema change, so the database stays at version 2. `npm run room:local` serves the built site and the API on a throwaway local database. New choices are listed as items 8 to 12 under "Points for Sagar" in `docs/data_model.md`, inferred and not reviewed by him. Found in passing: Plan's own phone rules lose to its base rules in `styles.css`, so on a phone its lever cards stay side by side. The round works around it inside `.room` only, since Plan's look is locked.

## 2026-11-04, `build/modes`, five ways to run the line, and taking machines down

The engine has 1 card kanban, 2 card kanban and MRP, checked round by round against the Python traces and the rule table's throughput figures. Hand play at `#/play` opens on a picker of Push, CONWIP, 1 card, 2 card and MRP. Any machine can be taken down and brought back up from a single machine panel. Reviewed by an Opus playtest and a Fable UI review, and their blockers and majors are fixed. Details, commits, test lines and what is not done are in `docs/handoff_modes.md`. Every choice not on the slides is ASSUMED under Sagar's instruction of 2026-10-31, not read by him, and every trace stays `checkedBySagar: false`.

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

## 2026-11-03, `build/ui`, items 14, 15 and 16, the first real screens

*   **Merged** `origin/build/foundation` and `origin/build/design-system` into `build/ui`, made from `origin/build/engine`. Neither merge had a conflict. `build/server` is not merged. The guard rail results in `docs/guard_rail_tests.md` came over from `origin/gate/item-5-model` as the document only, without its 445,000 line result file.
*   **Desktop first,** set by Sagar on 2026-11-03: screens are built and tested at 1440 and 1280 pixels wide in both themes. Phone and device checks are set aside until he brings them back.
*   **The site:** `npm run trial` builds and serves it at `http://localhost:4173`. Routes are `#/`, `#/experiments/<setting>` and `#/checks`. Screens that are not built have no route and no link.
*   **The experiment screen** runs each named setting in slices, by hand off and, for E2b and E3, by orders over plan, at 10, 50 or the record's replications, in a worker with progress and cancel. A floor or wait level shows as a figure only when the runner calls it settled. A growing floor shows its growth rate, and a level not yet settled shows those words and no number. Each figure is tagged measured or arithmetic, and each reading is tagged by its evidence. The planner's error on screen is the design system's (plan minus capacity) over plan, which is minus the record's e.
*   **The lesson text** follows the recorded guard rail results: the guard rail is replicated on a new seed around output 0.75 when orders exceed capacity. The claim about floor work at equal output failed its test, and the game makes no claim from that test.
*   **The test tab** runs the 8 quick checks on open and the 3 longer ones on request, in a worker. Every trace and hand list is marked not yet checked by Sagar. The course check's first run is shown as it ran, 29 of 30, with push WIP at 0.8536 failing.

## 2026-11-03, `build/hand-play`, item 30, hand play of CONWIP

*   **Built** on `origin/build/ui`: the hand play screen at `#/play`, linked from a new "Start playing" button on the home screen. The board is 2D SVG from the showcase's floor drawing, in `src/board/floor.ts`, with three stations, inbound piles in rows of five with a count badge, the finished pile, the dock, the free card tray and the path a card rides back on. Jobs slide between zones, a shipped job's card rides back to the tray, and under reduced motion a job appears in its new place with a brief ring.
*   **The engine decides every outcome.** `src/board/session.ts` sends finish, start, release, Done, breakdown presses and rewind through `applyAction` in `src/core/replay.ts`. The hand off step runs the module's own transfer hook and records the result as the contract's free moves, and the result must hash equal to the engine's. The next step marked on screen is the first one the engine says would change the board. Every step stays pressable, so a player can still go wrong.
*   **Check round** is in `src/board/checkRound.ts`, as the contract describes: a clean copy on the same plant and presses, compared turn by turn by counts and card mix, reporting the first zone in the order machine, outbound, inbound, boxes. One inferred addition: when Station 1 brought in the wrong number of jobs, the release rule is cited rather than start. The finding is ringed on the board and said in plain words.
*   **Rewind** goes to the start of this round, or of the one before when this round has not begun. **Play this turn** and **Play the round** step through the same engine calls with a short pause.
*   **Independent checks:** played by hand in the browser and by the session in Vitest, 8 rounds ship 1, 2, 3, 3, 4, 5, 6, 7, the CONWIP literal row of the course table in `docs/module_contract.md`, and Check round finds the contract's own example. These are not yet checked by Sagar.
*   **Final test lines:** `npm run build` "built in 981ms". `npm run lint` "no dependency violations found (59 modules, 173 dependencies cruised)". `npm test` "Test Files 13 passed (13)" and "Tests 567 passed (567)". `npm run test:e2e` "31 passed (5.0m)", Chromium only, since WebKit is not installed here. Vitest's root was already set inside the repository on `build/ui`.
*   **Environment note:** the installed Playwright browser is build 1243 and the project's Playwright wants 1248, so this machine got a link from the 1248 folder to 1243 under `/opt/pw-browsers`. Nothing in the repository changed for it.
*   **Not finished:** the `humanizer` skill was not available in this session, so the copy got a manual pass instead. There are no free drag moves, so a player cannot move a job by hand to the wrong pile, only skip steps or release too many. Machine luck is off, as the tutorial plant runs at capacity 1, so "didn't finish" never happens yet. Only CONWIP has hand play. Check round lives in `src/board` for now and could move to `src/core` once `build/ui` settles. No independent Opus or designer review has run on this screen.

## 2026-11-03, `build/hand-play`, a game screen mockup for Sagar's approval

*   **Why:** Sagar rejected the first hand play screen as a web page with a game in it. He set quality over time and chose the Three.js board. Nothing is wired to the engine yet: this is one still mockup of the opening moment, round 1, Station 3's turn, from the slide start.
*   **Built:** the 3D board in `src/board/three/` (`kit.ts`, `models.ts`, `stage.ts`), shown by `spike/game_mockup.html` with `npm run dev` at `/spike/game_mockup.html`, `?theme=dark` for night. The line stands on a floor slab, seen from a fixed three quarter view. The HUD is dark signage plates over the stage. The coach sits above the line with a leader to the active machine. Turn order is laid out in station order. Counts sit on the floor, and signs sit on the card post and the truck.
*   **Reviewed twice** by fresh Opus design agents, and their blockers and majors were fixed. The cards stand on each crate as tall flags. Raw stock is grey wrapped stock, so kraft only ever means a job. Jobs flow right along the walkway and cards return left along the blue lane. Yellow is kept to the active machine's outline, its floor ring, its name and the turn token. Two suggestions were not taken: the coach does not mention chance, since the tutorial plant runs at capacity 1, and racks keep rows of five, as the design system requires.
*   **Screenshots:** `docs/design_screens/game-mockup-*.png` at 1280, 1440 and 1920. They are rendered with `?still=1`, because ambient occlusion and outlines are too slow for this machine's software renderer to animate.
*   **Design system changes not yet written into `docs/design_system.md`:** the walkway paint is warm grey, not yellow, and the machine hazard stripe is muted, so yellow stays the signal. These wait for Sagar's approval of the mockup.
*   **Test lines for this commit:** `npm run build` built. `npm run lint` "no dependency violations found (71 modules, 187 dependencies cruised)". `npm test` "Test Files 13 passed (13)" and "Tests 567 passed (567)".
*   **Next, after approval:** wire the board to `src/board/session.ts` with clicks on the machines and piles, animate each move, add the round summary and level end, and replace the 2D board at `#/play`.

## 2026-11-04, `build/hand-play`, the playable 3D game and its playtest

*   **Built:** `#/play` is now the 3D game, `src/ui/handPlay.ts` over `src/board/three/`. The flat board moved to `src/ui/handPlayFlat.ts` and opens when WebGL is missing. The spike mockup is gone. The player clicks the line itself: a machine finishes, a rack starts the next job, the truck ships and the card post brings in a job. Every move goes through `src/board/session.ts`, so the engine decides every outcome.
*   **Animation:** crates are keyed by job and travel between zones with a small hop. A new job comes off the raw stock, a shipped job rides into the truck and the truck dips, and its card flies home along the card return lane. The free card and shipped counts change when the card or crate arrives. Rewind jumps, and reduced motion jumps every move. `?slow=N` slows every move for review, `?quality=lite` drops post processing (automated tests use it), and `?quality=full&still=1` renders full quality only on change, for screenshots on a software renderer.
*   **Labels:** every word and count is HTML over the canvas, scaled with the board through `--u`, in sentence case: a numeral over "Waiting", "Free cards" or "Shipped".
*   **The cap moment, from the playtest:** in round 4 Station 1 has no free card. The coach says so, the step shows "No card", and the floor gauge reads 7 of 7 in amber. A first click on the empty post is refused, and a second click pushes a job in without a card. Wrong moves stay allowed, as approved for hand play. The gauge then turns red, "Play the round" waits for a rewind, and Check round cites the release rule.
*   **Two Check round refinements, both inferred. Sagar approved them on 2026-11-04, and they are in `docs/rule_table.md` under "Check round in hand play":**
    1.  When the rules bring in no job and the player brings one in, no release event fires, so Check round cites the method's own release rule. Before this it cited start, which taught the wrong rule.
    2.  A job brought in beyond what the rules allow counts as a mistake on the turn it happens, rather than "still to do", since no later step can undo it.
    There is a unit test for each, in `tests/ui/handPlay.test.ts`.
*   **Other playtest fixes:**
    *   End turn asks once when a step is still due.
    *   The level end shows total shipped, explains any round where nothing shipped, and gives a clean run line that says how many rounds were played for you.
    *   Check round offers "Rewind to round N to fix it".
    *   Hit boxes cover machines, racks, the truck and the post.
    *   What a move did shows in a toast that stays up long enough to read.
*   **Reviews:**
    *   Two Opus design reviews of the mockup.
    *   An Opus game designer playtest, which checked every move with slow motion frames and confirmed each works.
    *   A second pass by the same playtester, whose remaining blocker was the Check round citation above, now fixed.
    No review has run since that last fix.
*   **Screenshots:** `docs/design_screens/game-*.png` at full quality, and `play-*.png` from the browser tests in lite mode.
