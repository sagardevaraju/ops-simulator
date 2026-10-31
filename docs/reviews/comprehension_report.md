**What this proposes**

Build a browser teaching game from Prof. Watson's Week 2 production control exercise, served from one free Vercel link. A user learns 2 card kanban, 1 card kanban, CONWIP and MRP by hand play with rewind and checking. The user then commits to a push release rate or a CONWIP card cap on a plant with hidden capacity, predicts the result, and compares it with baselines on the same machine luck. All solo features run in the browser with no server calls. Optional rooms add groups of 1 to 3, an admin and private chat, using only an action log and polling on the server. The lesson wording is not final. A Nov 10 gate, run on throwaway Python models, confirms, narrows or replaces it before interface and server feature work begins.

The reviewer could not paraphrase three things: what gets built after a no go, how hand play leads into the decision game, and whether hand play uses random machine behavior.

**How the existing system works, per this document**

No production software exists yet. The existing system is a classroom exercise where students move pennies and paper cards through three stations, acting in the order 3, 2, 1, with no record and no easy recovery from errors. Around it sit course slides, the professor's workbooks with a robustness tab, and Python probes. The probes suggest that CONWIP is not clearly better than push on customer wait, and that kanban runs at half speed under the literal rules. A Three.js prototype and an A/B test also exist, but only in passing mentions. The document does not describe the rules of any method beyond when jobs are released, so the reviewer's understanding of the card mechanics comes from docs/rule_table.md and not from this document.

# Stage 6: Comprehension Findings

**Target:** `docs/design/push_pull_simulator_design.md`, all 885 lines. FeatureRange 1 to 572, DetailedRange 573 to 885. No document standard applies.

**Reviewer:** `egm-comprehension`, completed. **Result:** 1 Blocker, 16 Major, 9 Nit. The overall outline paraphrases well. The gaps are in how the parts connect and in reliance on material outside the document.

## Blocker

**1. What happens after a no go**

* **Location:** lines 170 to 171 and 258 to 260. Lines 584, 600 and 614.
* **What is unclear:** line 171 says no Stage 3 interface work starts after a no go. Line 260 says the decision game stays and users see a map of where each method wins, which is interface work. Line 614 says the solo decision game is never cut. Read literally, a no go means no app and also a required app. The schedule has no no go branch, and nothing says whether multiplayer, hand play or the experiments continue. The document's own evidence (lines 32 and 455) makes this branch plausible.
* **Recommendation:** state what a no go stops and what continues, and add a short no go column or paragraph to the schedule. For example, say that interface work starts on the mapping version once its replacement claim is recorded.

## Major

**2. The methods and their domain terms are not explained**

* **Location:** lines 13 to 20, 46, 106, 200 to 202 and 229.
* **What is unclear:** the glossary defines job and card but not how the methods differ. CONWIP, MRP and SCV are never expanded. W in min(W/T0, 1), loop, stock, move card and "half speed" are not defined. `docs/rule_table.md` explains the cards and the half speed result, but line 558 describes that file too narrowly for a reader to know this.
* **Recommendation:** add one sentence per method to the glossary, define W, T0, SCV and loop, state that half speed means 0.5 jobs per round against 1.0, and point to the rule table.

**3. Hand play and the decision game do not visibly connect**

* **Location:** lines 22, 118, 130, 206, 361 and 380, and line 769.
* **What is unclear:** the Start screen offers a method choice and the decision menu offers only push or CONWIP. The document does not say whether the hand played method must match the decision, whether both use the same plant, whether the decision replaces further hand play, or who chooses the method in a room. It also does not say how a group's players see results computed in the admin's browser.
* **Recommendation:** add one end to end walkthrough for a solo user and one for a group, stating the method, plant and seed at each step and how results reach each player.

**4. Whether hand play is random**

* **Location:** lines 176 to 177, 326, 355 and 362, and line 791.
* **What is unclear:** hand play "keeps the slides' literal rules", yet stations succeed by comparing a random value to a threshold. The rule table shows literal traces with a whole number output and a breakdown at Machine 2, which suggests a deterministic game. Line 362 lists "machine breakdown" with no statement of who triggers it.
* **Recommendation:** state the capacity setting used in hand play and who or what causes breakdowns there. Also list the phases of a station's turn, which lines 96, 349 and 791 rely on but never name.

**5. "Round" and "stage" each carry two meanings**

* **Location:** lines 63, 105, 108, 143, 175 and 450, and lines 585, 588 and 769.
* **What is unclear:** a round is the unit of simulated time, but "decision round" and "finish the round" mean a whole game event. "Guided rounds" defaults to 2, while T0 is 5 rounds, so a released job could not ship during guidance. "Stage" means a schedule phase in most places and a product step in "first stage". The length of a hand played game is never stated.
* **Recommendation:** rename the event meanings, for example "decision event" and "first activity". Define guided rounds and state a hand play length.

**6. Room, group, session, class and seat are not defined or related**

* **Location:** lines 22, 62, 91, 379, 402, 522 and 533, and lines 732 and 860.
* **What is unclear:** "room" appears to equal a group, and "rooms" also names the whole server feature. Session and seat are used as if known. The access model rests on these words.
* **Recommendation:** add these terms to the glossary with their hierarchy, and use one word for each.

**7. Who the admin is, and how scenario codes reach groups**

* **Location:** lines 70, 117 to 118, 135 to 137, 388 to 392 and 402.
* **What is unclear:** CUJ 4 has the admin share a scenario code so every group faces the same breakdowns, yet line 388 says a scenario code never joins a group. The creator key belongs to Sagar, so a reader cannot tell how anyone else, such as Prof. Watson, becomes an admin.
* **Recommendation:** rewrite CUJ 4 with the actual code path, and add the steps by which a person becomes an admin.

**8. A group of one cannot complete the two member rules**

* **Location:** lines 62, 125 and 378, and line 769.
* **What is unclear:** a room can have one player, yet a commit needs "a second confirming". Rewind in CUJ 2 needs a second member's agreement with no timeout mentioned, while line 378 lets it pass after 20 seconds.
* **Recommendation:** state the commit and rewind rules for one player and align CUJ 2 with line 378.

**9. The push family and the method count do not add up**

* **Location:** lines 20, 32, 74, 95, 197 to 198, 206 and 351, and lines 663, 692 to 695, 761, 803 to 806 and 874.
* **What is unclear:** line 20 already lists five methods, yet push that replans is called the fifth. Push appears as push, fixed rate push, pure push, release on arrival, margin planner and replanning planner. Release on arrival is a required baseline but has no module or file in the plan. Line 32 says "push" without saying which kind was tested.
* **Recommendation:** add a short table of push variants, stating whether each is a module, a parameter or gate code only, and count methods one way.

**10. Evidence is stated with inconsistent confidence and is not shown**

* **Location:** lines 32, 164, 219 to 225 and 455.
* **What is unclear:** line 32 presents findings as fact, while line 164 calls the first probe "unchecked". "Tested row", "one probe row", "early tests" and "probe" are never defined, and no results table or pointer is given.
* **Recommendation:** give a small results table or a precise link, name each probe file, and use the same confidence language in the Problem and operations sections.

**11. Capacity is not pinned down**

* **Location:** lines 107, 177, 207, 325 to 327 and 330.
* **What is unclear:** capacity is said to include downtime, but the threshold example treats capacity as the chance of success in a round. Breakdowns are a separate stream. Hidden capacity is also a stream, with no explanation of what it produces. Line 107 says "the current model changes both together" without naming that model or explaining the link.
* **Recommendation:** give one formula linking threshold, breakdowns and capacity, and explain the capacity and variability link in one or two sentences.

**12. Hand off delay is named but not specified**

* **Location:** lines 106, 177, 225 and 353 to 355, and lines 761 and 855.
* **What is unclear:** the wait already exists through the turn order, so the setting would presumably need to remove it. Its values, the value that equals the literal rules, and its effect on T0 are not stated.
* **Recommendation:** define the setting, its range and its effect on T0, with a small example.

**13. "The app must match these figures" has no clear meaning**

* **Location:** lines 229 to 239, and lines 668, 705 and 855.
* **What is unclear:** the table uses closed form equations, five stations and fractional caps such as 12.8. The app uses integer arithmetic, whole cards, three station hand play and random success per round. A reader cannot tell if the test simulates these figures, which needs a setting and a tolerance, or evaluates the same equations, which would prove little. "The course's 22.32 figure" is never explained.
* **Recommendation:** state the check method, setting and tolerance for each figure, how fractional caps are handled, and what 22.32 is.

**14. The floor queue mechanism and "by construction" are left implicit**

* **Location:** lines 166, 168 and 243 to 247.
* **What is unclear:** "the mechanism" at line 243 has no earlier referent. The reader is not told why push wins on customer wait by construction, or whether the mechanism is a cost in the objective or a behavior in the model. Line 166 does not say which parts of the claim hold by construction, and those are what the go or no go test must exclude.
* **Recommendation:** introduce the mechanism by name with one sentence of reasoning, and list the parts of the claim that do not count as evidence.

**15. Three statements conflict with the core architecture**

* **Location:** lines 57, 272, 306, 361, 374 and 403, and lines 575, 690 and 811.
* **What is unclear:** line 575 uses "a single file plugin" while line 306 rules out a standalone file. The validator is used by the server and includes "a short seeded dry run", yet the server does not run the engine or load modules. A status route tells screens to hide room options, yet solo screens make no function calls. Also, line 403 says batch outcomes are never stored, while saved results hold outcomes.
* **Recommendation:** remove or justify the plugin, state which validation runs where, and say which screens call the status route and when.

**16. The plan depends on names that this document does not resolve**

* **Location:** lines 616, 663, 668, 775 and 781, and lines 328, 450, 466, 484 and 538.
* **What is unclear:** "Brief Objections 1, 2, 5, 6, 7 and 8" gives the scope of item 6, but its content is not stated. "Brief" has two meanings. "Margin push planner", "the review", "second review" and "six first reviewers" are unexplained. "The prototype" has no path. The A/B test is cited only through a hosted link.
* **Recommendation:** name each sweep inline, link each brief and review by path, and give the prototype path.

**17. The named subset of hand play methods is never named**

* **Location:** lines 22, 97, 149 and 199.
* **What is unclear:** line 97 promises a named subset, but no list appears. Line 22 implies the four classroom methods, but push is never ruled in or out.
* **Recommendation:** add a method table with columns for batch, hand play and guidance.

## Nit

* **18. Gate used before it is explained** (lines 44 and 105, explained at 155 and 584). Add it to the opening glossary, with a pointer to where Stage numbers are defined.
* **19. Gate outputs are listed in two places that differ** (lines 264 and 668). Keep one list.
* **20. Queue names vary** (lines 185, 243 and 614). "Outside backlog", "queue outside the line" and "demand queue" seem the same. Use one term.
* **21. Replay link and comparison screen have no home** (lines 143, 359 to 368 and 419, items 10, 11 and 23). Assign both to items and add the screen to the table.
* **22. Interface and data terms are undefined** (lines 137, 211, 368, 379 and 796, items 30 and 33). Stuck flag rule, health strip, reveal time budget, tutorial plant, `keep` flag, owner key, "2 hour limit", the rule for dividing machines and the prediction scoring formula each need one line.
* **23. Versions are not defined, and the plant formula differs** (lines 322, 330, 337, 551 and 680). `plantVersion` and `versions` differ, and attempt is both a seed input and a hash input. Define the version set and the seed derivation once.
* **24. The extensibility test has two definitions** (lines 74 and 874). Use the line 874 wording in both.
* **25. Citations may not survive a clone** (lines 229, 555 to 563 and 575). Git ignores the references folder. State where the references live, and how Week 2 maps to Class 02.
* **26. Small leftovers** (lines 625, 641, 823, 842 to 865 and 885). The reason behind "never show negative WIP", the owner of "a stated concern", "the estimates in the design", dates for items 40 to 44, and the undefined "EGM".

## What the reviewer checked

**Checked directly:** `references/README.md` and `docs/rule_table.md` in full, line 285 of the quiz notes, lines 24 and 39 of the assignment by text search, file listings, and the robustness table recalculated by hand from the stated equations. All rows reproduce within rounding. This is an arithmetic check only, not compared with the workbook.

**Unverified:** the slide decks and workbooks, the textbook, the hosted A/B link, the prototype and probe contents, whether `references` is in `.gitignore`, all probe results, all Vercel and Turso claims, and the two brief files beyond search matches.
