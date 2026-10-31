# Second Review: Requirements Added to the Concept Brief

**Date:** 2026-10-31

**Target:** `concepts_brief.md`, mainly "Requirements added by Sagar after the review" (lines 38 to 82) and the stages (lines 290 to 302). Line numbers refer to that file.

## Reviewer Status

| Reviewer | Status | Attempts |
| --- | --- | --- |
| Design | Completed | 1 |
| Codebase details | Completed | 1 |
| Zoom out | Completed | 1 |
| Comprehension | Completed | 1 |
| Implementation readiness | Completed | 1 |
| Structural | Completed | 1 |

**What was checked directly:** all six reviewers read the brief, the assignment and the three probes. Nobody ran any code or read the slides. The synthesis checked the claims about `probe3.py` and `penny_probe.py` lines 36 to 65 against the code, and redid the arithmetic in this report by hand.

**What is an estimate:** every figure for hours, requests, rows, CPU and run time. Hosting limits come from brief lines 78 to 80 and were not checked again. Any other hosting behavior is marked unverified. Probe results quoted from the brief were not run again.

## Verdict

The added requirements can fit the free limits, and they can be built without dropping anything Sagar decided to keep. The plan as written has four main problems:

1. The Nov 21 stage holds an estimated 54 to 121 hours of work in 3 days.
2. The solo decision game, which is what a lone grader needs, has no stage.
3. The group decision round has no objective, and on the brief's current results its best answer is a very large cap or no cap. That could teach the opposite of the candidate lesson.
4. A limit hit on the Vercel account could take down a solo link hosted there, past Dec 7.

The main recommendation is to change the build order. Finish the lesson, the solo game, a simulated class and the deck as a package that needs no server and could be submitted on its own. Then add live rooms on top of the same screens.

**Answers to the seven questions**

| Question | Short answer | Findings |
| --- | --- | --- |
| 1. Conflicts | Yes, in several places. The worst are one method per session against the push and pull comparison, and solo independence against shared hosting. | B3, B4, M18 |
| 2. Free limits | One careful class uses about 8% to 12% of function invocations and under 1% of rows written. CPU per call is unmeasured and may be the first limit reached. Forgotten tabs, a missing index or a guessing script are the likely ways to hit a limit. | B6, M2, M3 |
| 3. Method modules | Not testable yet, and the fifth method test can be passed trivially. Plain functions with a fixed contract avoid over engineering. A rule language would not. | M5, M6 |
| 4. Seeds | Not as described. It can give the same luck by station and round if the table is redefined. It does not give the same luck per job, and it does not hold across engine versions without a version policy. | B5, M7, M8, M9 |
| 5. Admin and codes | Six characters are enough for a classroom. Quota exhaustion is a larger risk than a correct guess. The weak points are the undefined join model, the admin key and a deletion promise that rests on one cron job. | M1, M10, M11, M12 |
| 6. Group round | It can teach, but not as written. Live boards and chat add little to the lesson. The commit, the reveal and the comparison do the teaching, and none of them needs a server. | B2, B3, M16 |
| 7. Nov 21 stage | It does not work. A dated order and cut lines are in Proposed Change 12. | B1 |

## Findings: Blockers

### B1. The Nov 21 stage cannot be done

**Raised by:** all six.

Each reviewer sized the stage separately, and the totals ranged from 54 to 121 hours. Over the 3 days after the Nov 18 stage, that is 18 to 40 hours a day (estimates). The whole project came to about 100 to 205 hours (estimates).

| Finish date | Weeks from Oct 31 | Hours per week needed |
| --- | --- | --- |
| Nov 23 | 3.29 | 31 to 63 |
| Nov 27 | 3.86 | 26 to 53 |
| Dec 7 | 5.29 | 19 to 39 |

The stage has other faults:

* It puts the deck and six server features in one exit check, which conflicts with "the deck never waits on multiplayer" (line 302).
* It conflicts with line 18, which places rooms after the graded parts work.
* The decision round and the usage cap required by line 82 appear in no exit check.
* The admin demo is missing from the multiplayer build order, although it is what the grader will most likely see.
* Line 103 ("Yes after the cuts") no longer holds, because the cuts were reversed.

### B2. The graded decision game has no stage, cut rule or exit check

**Raised by:** Comprehension, Implementation readiness, Structural and Design as a blocker. Zoom out and Codebase details as a major finding on build order.

Objection 4 and the goal at line 236 serve the third grading criterion. The stages list only an "experiment screen". The only scheduled decision work is the group round, fourth in the multiplayer order. A lone grader may never see that round, so the feature that justifies multiplayer could stay invisible to him.

Build a solo version first: the player commits and predicts, then sees the result beside simulated groups on the same plant. The admin view can then reuse the same comparison screen.

### B3. The group decision round is undefined and points toward the wrong answer

**Raised by:** all six. This also makes Objection 1 worse, because the cost mechanism it requires is still missing and the round now depends on it.

* **One method per session.** Line 48 sets one method per session, while line 46 has groups choose "a rate or card cap". Nobody can compare push with pull in the same round.
* **Push has no rate.** `probe3.py` line 25 releases every order at once. `penny_probe.py` has a rate but no order queue. No code has both, so the push decision in lines 18 and 46 has never been tested.
* **A loose cap is the safe answer.** In the brief's table a larger cap never gives a longer customer wait. At orders 0.60 and capacity 0.66, wait is 128.6 at cap 7, 18.7 at cap 12 and 16.6 for push. Line 36 says this holds by construction. A sensible group picks a very large cap and the class concludes that caps lose.
* **The choice is blind.** Nothing says what groups know before they commit. Two guided rounds give at most 6 draws, for a standard error of about sqrt(0.72 x 0.28 / 6) = 0.18. That is larger than the 0.14 gap between capacities 0.66 and 0.80.
* **Other gaps.** The objective, the horizon, the predicted quantity and who commits for the group are all unstated. Line 46 has one commit, while Objection 4 requires a retry on a new plant.

**A setup to test at the gate (a suggestion from the synthesis, not run):** set orders at or above planned capacity, for example orders 0.85, plan 0.80 and true capacity 0.72. A push rate of 0.80 then floods the floor, while a cap finds true capacity without being told it. Customer wait is poor for everyone, so the comparison rests on output and floor WIP. That matches the candidate lesson better than the current rows do.

### B4. "Solo is independent of both services" is false for a link on the same Vercel account

**Raised by:** Zoom out, Codebase details, Comprehension and Design as a blocker. Implementation readiness and Structural as major.

By line 78, most features pause for up to 30 days once a limit is exceeded. Any pause starting after Nov 7 could reach Dec 7 (Nov 7 + 30 days). Whether a pause stops static pages, and whether limits are per account, are unverified, so assume both. The share link fallback at line 66 fails the same way, and the cron job stops too, so student data stays undeleted.

### B5. A "table of outcomes" is the wrong thing to store

**Raised by:** Codebase details and Implementation readiness as a blocker. The other four as major.

* **Stored outcomes fix one capacity.** The hidden capacity game, the sweeps and per station capacities all change capacity. Store a random value and compare it with capacity when used. A plant at 0.72 is then the 0.80 plant with some successes removed, so capacities stay linked.
* **A fixed table fails without warning.** An out of range read in JavaScript gives `undefined`, and `undefined < p` is false. The station never finishes, WIP climbs, conservation still passes and the result looks like overload. Wrapping around silently repeats the plant.
* **Sequential filling shifts values.** Changing the horizon or the station count changes draws, and the course check needs five stations.
* **One channel is not enough.** In `penny_probe.py` a down station cannot start a job (line 49), while an unlucky station can. Random orders (Objection 9) have no stream at all. Seed breakdowns (line 61) and admin breakdowns (line 63) have no rule for combining.

The conversion itself is valid. Each probe draws at most once per station per round, and a station's busy state does not depend on its own draw for that round. Replacing the draw with a keyed value keeps the probabilities the same. Python and JavaScript will then match only statistically, unless both read a shared exported table.

### B6. Accidental traffic can use up a limit, and the cap is undefined

**Raised by:** Design and Zoom out as a blocker. The other four as major.

**Estimates for one class:** 40 students, which needs 14 groups (see Nits), plus 1 admin, for 5,400 seconds. Assumes 30 hand rounds per group, 3 station turns per round, 4 moves per turn and 20 chat messages per student. Writes are 5,040 moves, 800 chat messages, 55 setup rows and 28 decisions, for 5,923 in total.

| Measure | Arithmetic | Per class | Share of limit |
| --- | --- | --- | --- |
| Invocations, students poll every 3 s, admin every 5 s | 72,000 + 1,080 + 5,923 | 79,003 | 7.9% |
| Invocations, students poll every 2 s, admin every 5 s | 108,000 + 1,080 + 5,923 | 115,003 | 11.5% |
| Invocations, careless design: 1 s polling, a separate chat poll, admin polls each group | 432,000 + 37,800 + 5,923 | 475,723 | 47.6% |
| Active CPU, 2 s design at 10 ms per call | 115,003 x 0.01 s | 1,150 s | 8% of 4 hours |
| Active CPU, 2 s design at 50 ms per call | 115,003 x 0.05 s | 5,750 s | 40% |
| Active CPU, careless design at 50 ms per call | 475,723 x 0.05 s | 23,786 s | 165%, over in one class |
| Data transfer | 115,003 x 1 KB, plus 40 x 2 MB x 3 page loads | about 0.36 GB | 0.4% of 100 GB |
| Rows written: inserts, a summary update per move, night deletes, doubled in case index writes count (unverified) | (5,923 + 5,040 + 5,923) x 2 | 33,772 | 0.34% of 10M |
| Rows written if each 2 s poll writes "last seen" | adds 108,000 | about 142,000 | 1.4% |
| Rows written if batch outcomes are stored | 5,000 x 3 x 200 x 14 | 42,000,000 | 420%, database blocked |
| Rows read, indexed version check | about 109,080 x 5 | about 545,000 | 0.11% of 500M |
| Rows read, unindexed at 2 s, if scanned rows count (unverified) | 108,000 x 2,920 average rows | about 315M | 63% in one class |
| Rows read, unindexed at 1 s, same condition | 216,000 x 2,920 | about 631M | 126%, database blocked |

The brief gives no period for the Vercel limits, so calling them monthly is an assumption. At 11.5%, about 8 classes fit.

**CPU is the unknown.** 14,400 s / 1,000,000 calls = 14.4 ms. Above that average per call, CPU runs out before invocations do.

**The realistic failures are accidents:**

* One forgotten tab at 2 s makes 43,200 calls a day, which reaches 1,000,000 in about 23 days.
* Forty tabs left open at 3 s make 13.3 calls a second, which reaches 1,000,000 in about 21 hours. At 50 ms per call they use the 4 hours of CPU in about 6 hours. A class ending in the evening could pause the account by morning. Browsers may slow hidden tabs (unverified), but that is not protection.
* A script guessing codes at 10 requests a second makes 864,000 calls a day.
* Rehearsals and automated tests against production use the same allowance. A full rehearsal costs as much as a class.

## Findings: Major

### M1. The join model is undefined, so chat privacy cannot be tested

**Raised by:** all six. Implementation readiness rated it a blocker.

The brief does not say what 40 students type, how they form groups, or whether a code belongs to a session, a group or a scenario. Line 299 has two groups finishing "from one scenario code", yet a group is one room. If one projected code lets a student enter any group, the check "one group cannot read the other's chat" means little. Who may create a session is also undefined, and open creation lets anyone spend the free limits.

### M2. Choose polling and rule out WebSockets

**Raised by:** all six.

By line 79, connections close at the function's maximum duration and shared state needs outside storage. Each instance would still read Turso, so the database work remains and reconnects are added. A 90 minute class may cross the maximum duration and cause a mass reconnect (Hobby duration limit unverified). Turn based play tolerates a delay of 2 to 3 seconds.

### M3. Behavior at a limit is undefined

**Raised by:** all six.

| Event | During class | During grading |
| --- | --- | --- |
| Vercel limit exceeded | Rooms, chat and the admin view stop with no warning, possibly for up to 30 days. | Rooms are down through Dec 7. The grader is unaffected only if solo and the demo live elsewhere. The cron job stops. |
| Turso limit exceeded | Rooms and codes fail. How the block clears is unverified. | Saved codes fail. Clearing may fail too (unverified), which breaks the deletion promise. |
| No limit hit, grader alone | Not applicable | About 900 calls for 30 minutes of polling at 2 s, if he uses rooms at all. The demo uses none. |

A network failure must not show "this code has expired". The seed gives a cheap classroom fallback: every group runs the same plant in the solo file, and the admin types decisions into the local comparison screen, so the comparison stays valid with no server.

### M4. Nothing says what runs where

**Raised by:** Structural and Zoom out directly. The other four through related proposals.

Most of the risks above depend on the server's role. "The app runs each group's choice" (line 46) does not say where. One choice is 5,000 x 3 x 200 = 3 million station steps per group, which must never use server CPU. The server also has to handle moves that arrive together and retried requests, because serverless functions share no memory.

Reviewers agree that a small transport interface should have two versions, live polling and a local fake. The fake powers the admin demo, the tests and the fallback, which is what makes "the demo ships inside the app" true.

### M5. The module contract is not testable yet

**Raised by:** all six.

Line 42 leaves out things its readers need: tunable settings and ranges, the decision setting, release behavior from the order queue, metric boundaries, and rule identifiers for first appearance prompts. The probes show that a rigid template will not fit. `penny_probe.py` lines 57 to 60 let station 1 start again after the station loop, so "the end of each station's turn" does not cover all the logic. `probe3.py` adds orders before any station acts. Declaring legal moves and end states separately also states each rule twice, which is the second rule engine Objection 13 warned about.

### M6. The over engineering risk is real, and the acceptance test is weak

**Raised by:** all six.

* A "small fifth method" could be CONWIP renamed.
* Four modules plus a fifth by Nov 14 is 4 days after the gate. It conflicts with Objection 11, with "one or two systems" on Nov 18 and with cutting 2 card first.
* Slide 30 is unresolved, so the 1 card module may be rewritten.
* "No interface change" conflicts with custom art unless the board is drawn from data and unknown tokens have a generic look.
* The folder is not a git repository, so a "no engine change" test has no diff to show.
* Speed: 5,000 rounds x 3 stations x 200 replications is 3 million station turns per result cell. At 10 microseconds per turn with an event object per move, that is 30 seconds per cell and 13.5 minutes for the 27 cell `probe3.py` grid (estimates). Batch runs should skip event objects.

### M7. "Same plant" overstates what seeds give, and capacity is still tied to variability

**Raised by:** all six. This makes Objections 5 and 10 worse.

* **Same draws, not same luck.** A good draw on an idle station is wasted, so methods use the plant differently. Start states also differ: `probe3.py` starts empty, and the `penny_probe.py` systems start loaded. The honest claim is "same machine luck at each station and round". Measure at the gate whether pairing reduces noise.
* **A seed is one sample.** All groups share its luck, so a ranking may reflect that seed alone.
* **Capacity and variability move together.** Bernoulli service has a squared coefficient of variation of 1 minus p, so p = 0.80 gives 0.20 and p = 0.66 gives 0.34. Objection 5 needs them separate, and the builder at line 63 has no variability setting. Requiring k successes per job gives capacity p / k and a coefficient of (1 minus p) / k, which lowers variability. Outages raise it. Both keep the table indexed by round (arithmetic, not run).
* **The course check may not fit.** Objection 9 requires about 22.32 for push. By inference from the brief's figures, 5 / (1 minus 0.776) = 22.32 is a five station exponential line. A Bernoulli station at capacity 1 is deterministic, so it cannot produce this. Matching needs small p, scaled time and no hand off wait. At p = 0.1, the hand off rounds make it about 8% high (estimate). Slides and notes were not read for this.

### M8. Several things can break exact replay

**Raised by:** all six.

| What breaks | Fix |
| --- | --- |
| `Math.random` in a module or animation | The engine owns all draws, and a test fails on any other use |
| `Math.log`, `Math.pow` and similar functions may differ by browser (unverified) | Use integer math and comparisons only |
| Float accumulators. By hand, not run, `probe3.py` line 13 at d = 0.6 reaches 0.99999999999999989 at round 5, so the third order slips to round 6 and a hand trace disagrees | Store rates as integers, such as parts per 1,000 |
| Long seeds lose precision, and "007" and "7" are ambiguous | Normalize the seed and display the normalized form |
| Nearby replication seeds such as `1000 + i` can correlate with weak generators | Derive replication seeds by hash |
| JavaScript orders numeric object keys ascending, which turns 3, 2, 1 into 1, 2, 3 | Use explicit station arrays |
| A deploy during class leaves clients on different code | Pin versions per session, refuse mismatches, no deploys during class |
| An engine fix silently changes deck numbers | Separate plant and rule versions, stored in every scenario, link and saved result |
| A replay test in one browser cannot catch differences between browsers | Golden hashes checked in Chrome, Safari, a phone and Node |
| Round numbering differs: `penny_probe.py` starts at 1 and `probe3.py` at 0 | Fix one convention for test fixtures |

### M9. Rewind and visible seeds undermine the commitment

**Raised by:** Design, Codebase details, Zoom out, Comprehension, Implementation readiness. Structural raised a related point on shared plant cells.

With a fixed table, rewind shows future luck. A seed shown before the commit lets an ordinary student replay it in solo mode, which goes beyond the "determined student" accepted at line 68. Line 135 also needs a new plant on retry, but one session seed gives the same plant.

### M10. Admin access needs specific rules

**Raised by:** all six.

A key in a URL can leak through browser history, logs, shared links and the projector. A projected admin screen would also show private chats and group codes. Names and chat are shown in the admin view, so a stored script there could steal the key. The clearing route is public unless it checks a secret (Vercel details unverified).

### M11. Guessing is the smaller risk, but the shared box has a real ambiguity

**Raised by:** all six.

With 32 characters, 32^6 = 1,073,741,824 codes. With 35 live codes, each guess has about a 1 in 31 million chance. Spending the whole 1,000,000 invocations on guessing gives about a 3.2% chance of one hit, so quota runs out long before a likely hit (estimate). A classmate reading a code off a nearby screen is more likely.

Reviewers' alphabets disagree: removing 0, O, 1, I and L leaves 31 characters, not 32. Remove only 0, O, 1 and I, and accept lower case.

The ambiguity is that the box accepts both codes and numeric seeds (lines 63 and 66), and with the server down a six digit entry cannot be resolved. Requiring every code to hold a letter removes only 8^6 = 262,144 codes. Do not reserve a character for the code type, since that would shrink the space by a factor of 32.

Limit failed lookups only, and set the limit generously, because a whole class may share one campus address (unverified).

### M12. The deletion promise depends on one job and can fail without notice

**Raised by:** all six.

* Cron can run late, fail, or stop during a pause.
* If polls count as "active" (line 70), a forgotten tab keeps a session and its names and chat alive indefinitely.
* Lines 56 and 70 disagree on when deletion happens, and no action ends a session.
* After deletion the server cannot tell an expired code from a mistyped one, so the message at line 70 cannot work as written.
* Line 63 says saving creates a code, and line 72 says saving protects data, so the status of a scenario with a code is unclear.
* Free text group labels can hold names, and labels survive in saved results (line 72).
* Function logs, browser storage, deck screenshots and database backups can all keep copies (backup retention unverified).
* SQLite foreign keys may be off by default, so chat rows could outlive their session (unverified for Turso).
* Whether privacy rules such as FERPA apply is an unverified legal question, so collect as little as possible.

### M13. Share links and the utilization flag need one shared validator

**Raised by:** all six on the flag. Zoom out, Codebase details, Comprehension, Implementation readiness and Structural on links.

A share link is untrusted input, and a link asking for 1 billion rounds can freeze a browser.

The flag at line 67 misses the brief's own case. Orders 0.60 against capacity 0.66 are 91%, yet cap 7 limits output to about 0.57, so the true load is about 105%. The check must also count breakdown time. A hard block would prevent the overload scenarios the lesson needs, including the brief's own 0.72 against 0.72 row.

Module and scenario ownership also overlap. Line 42 has modules declare cards, while line 63 has scenarios set card counts. `TwoCard` counts are hard coded in the probe (reported by reviewers, not rechecked).

### M14. Guidance does not fit the group flow or the cut order

**Raised by:** all six.

* Step by step guidance needs a next step, and Objection 13 found that move level steps are poorly defined when pennies are identical. It also comes close to the non goal at line 255.
* The cut order can replace hand play with a stepper (line 302), which would leave guided players with nothing to do. Decision 2 at line 282 is still open.
* After the guided rounds the app runs the plant, so no hand rounds follow and the "first appearance" prompt may never fire.
* Two random rounds may not show a breakdown or a card rule. If they use the decision plant, they also shift it and leak draws from it.

### M15. Rooms can stall when people leave

**Raised by:** Design, Codebase details, Zoom out, Comprehension, Implementation readiness, Structural.

Stations act in order, so one sleeping phone stops a group. The brief does not cover a dropped player, how 2 players divide 3 machines, how a rewind proposal is decided, late joiners, or two players committing at once.

### M16. The round needs a class run sheet, a fixed horizon and a paper test

**Raised by:** Zoom out, Comprehension, Structural, Design, Codebase details.

* **Horizon.** When the queue grows, customer wait depends on run length. Cap 7 at orders 0.60 and capacity 0.66 estimates as (7 + 75) / 0.57 = 144 at 5,000 rounds, against 128.6 reported, so the method runs about 12% high here. The same method gives (7 + 7.5) / 0.57 = 25 at 500 rounds. The gap in class could be far smaller than the table suggests. `probe3.py` line 45 also computes 500 round rows that the brief does not report.
* **Noise.** One always busy machine at 0.72 over 200 rounds has a standard deviation of 6.35 jobs, or about 4.4% of output (estimate).
* **Copying.** Groups will copy each other unless choices stay hidden until a reveal the admin controls. "Groups will choose differently" is an assumption, so always draw baseline points.
* **Value of groups.** The claim that a solo player "cannot get" this (line 46) is only partly true, since a solo player can see a whole sweep. Groups add public commitment and argument.
* **Time.** Sequential play takes about 3 to 5 minutes per hand round (estimate). Most of a 90 minute class should go to two decision rounds and discussion.

### M17. "Unfinished work can follow" assumes an update is allowed

**Raised by:** Zoom out, Codebase details, Comprehension, Implementation readiness, Design, Structural.

The assignment does not say a later update will be looked at. Grading could start the same week, and later changes could break the deck's numbers.

### M18. The brief contradicts itself in places that affect decisions

**Raised by:** all six.

| Lines | Conflict |
| --- | --- |
| 101 and 46 | "Multiplayer does not" serve the lesson, against "must teach the lesson" |
| 263, 264 and 42 to 82 | Option A was rejected for a server and four validators, and Option B is listed as "No server". The current plan has both |
| 42 and 193 to 195, 302 | All four methods are required, against building push and CONWIP first and cutting 2 card first |
| 46 and 193 to 195 | 2 card has no tunable setting for the decision round |
| 42 and 123, 143 | Rooms have exactly 3 machines, and the sweeps need other line lengths. Batch runs and rooms need different station limits |
| 18 and 299 | Rooms come after the graded parts, against alongside the deck |

### M19. Nobody can diagnose a failure in the middle of a class

**Raised by:** Codebase details, with parts in Implementation readiness and Comprehension.

A lost sync, a stalled group, a failed clearing job or a quota problem all look like "the game is stuck". The only person present is the admin, in front of a class.

## Findings: Nits

* **Class size.** 13 groups of 3 hold 39 students, so 40 students need 14 groups (5 reviewers).
* **Stale text.** Line 92 says the slides were not read while line 36 says slides 24 to 38 were. Line 14 says "appears" while line 22 says confirmed. Line 11 says "all six reviewers" although these requirements came later (Design, Structural).
* **Cron time.** Daylight time ends on Nov 1, 2026, so 3 AM Central is 09:00 UTC during the project. If schedules use UTC (unverified), line 78's variation gives a run between 3:00 and 3:59 AM (Zoom out, Comprehension, Implementation readiness, Design, Structural).
* **Local file.** A file opened locally has a null origin. Make the file solo only and link to the hosted rooms page, with no server calls from the file (Codebase details, Design, Implementation readiness, Zoom out).
* **Hobby terms.** "Non commercial, personal use" may not cover reuse by the professor (assignment line 89, unverified). Document how he could deploy his own copy, and do not promise a permanent service (5 reviewers).
* **Demo honesty.** The simulated demo cannot prove server side chat protection. Label it simulated, and report the real access tests in the test tab or deck (Zoom out, Comprehension, Structural, Design).
* **Art.** Attach art by token type, use tap to move as well as drag, and test numbers at phone width. A growing push line needs a stack with a count. Limit the first pass to about 6 to 10 hours (Zoom out, Comprehension, Implementation readiness, Structural).
* **Scoring.** Show prediction error beside the result with no leaderboard, which fits slide 27 (Zoom out, Design, Implementation readiness, Structural).
* **Admin overview.** Define "overall level" as a table of round, WIP, shipped, last activity and a stuck flag, with a click for the board (Comprehension).
* **Other limits.** Hobby may also meter edge requests and memory, and Turso may idle databases (unverified). Check these in the hosting spike (Codebase details, Implementation readiness, Structural, Design).

## Where Reviewers Differed

| Topic | Positions | Used here |
| --- | --- | --- |
| Codes | One session code with group choice and a lock (Zoom out, Comprehension). One code per group (Design, Implementation readiness). Class code plus group code (Structural). Three kinds (Codebase details). | Class code plus group code, because it keeps the decided room code and gives chat privacy with no projected list |
| Does the server validate moves? | The server runs the engine (Design). The server checks seat and sequence only, and clients replay (the others). | Seat and sequence only. The threat is curious classmates, and running the engine would spend CPU |
| Legal moves in the module | Keep them (Design, Zoom out). Derive from the canonical turn (the others). | Derive them, because of Objection 13 |
| Fifth method | Rope or drum buffer rope (Zoom out, Design, Implementation readiness). Partial cap (Codebase details). Push that replans (Comprehension, Structural). | Push that replans, since Objection 6 needs it anyway. 1 card serves first as the test of structural difference |
| Expired code message | Keep a record of old codes (Codebase details, Structural). One message for both cases (the others). | One message, which keeps no leftover record and tells a guesser less |
| Hosting spike date | Nov 8 (Design), by Nov 10 (Structural), Nov 12 (Codebase details). | Nov 12, so it takes no time from the gate |
| Session life | 36, 48 or 72 hours. | 36 hours, the closest to the nightly clearing promise |
| Submission | All features by Nov 27 (Design, Structural). Core first, features into December (the others). | Depends on the professor's answer and weekly hours. See Proposed Change 12 |

## Concrete Proposed Changes to the Brief

The brief was not changed. These are proposals only.

**1. Add a "current design" section at the top.** State what supersedes lines 18, 101, 103, 263 and 264. Add the current plan as a row in Alternatives Weighed with its true cost. Add polling against WebSockets as a weighed choice.

**2. State the architecture.**

* The browser runs the engine, and the admin's browser computes all comparisons from seed, settings and decisions.
* The server is an ordered action log with membership checks. It does not load method modules. It shares only the scenario validator.
* Each action has a client generated identifier, and (group, sequence) is unique. A conflict makes the client reload.
* All database access goes through server functions. No Turso token reaches the browser, the file or the repository.
* A transport interface has two versions, live polling and a local fake with simulated groups.

**3. Replace the hosting statement at line 82.** "The grader has three routes in this order: the submitted file, a solo copy on a separate static host, and the Vercel link for rooms only." GitHub Pages is one option, with terms unverified. Change the submission exit check to: "With the rooms deployment and database unavailable, the file and static link reach the lesson, the test tab and the admin demo."

**4. Add a transport and quota section.**

* One combined poll endpoint with a version check on one indexed row, and a short reply when nothing changed.
* 2 s on the group's active turn, 5 s otherwise, 5 s for one admin summary call. No WebSockets.
* Stop polling when the tab is hidden, after 10 minutes without input, and when the server says a session is over. Use growing delays after errors.
* No write on a poll. Presence comes from the last action.
* Never store batch outcomes. Store seed and decisions only.
* Cap one session at 3 hours of polling and 30 groups. A stored counter refuses sessions beyond 4 a month. Add a `ROOMS_ENABLED` switch and a creator key.
* Check the usage dashboard by hand before each class. Do not start above 50% of any limit. Use a separate development database and no tests against production.
* On Nov 12, run a 2 hour spike that measures CPU per call. Later run one 10 minute test with simulated clients: 40 x 300 s / 2 s = 6,000 calls. Replace the estimates here with the measured figures.

**5. Add failure behavior.** After 3 failed polls, show "Rooms are unavailable. Your game is safe on this device" and keep the local log. Offer "continue on this device" and a copy of the replay link. Stop new sessions with a clear message. The admin screen accepts typed decisions, so a class can finish the round from the seed.

**6. Replace line 61 with this plant definition.**

"A plant is the seed plus plant settings. Each random value is computed on demand as `hash(plantVersion, seed, attempt, replication, stream, station, round)` using integer math, and nothing is stored. Streams are separate for service, random breakdowns and orders. A station succeeds when its value is below its capacity threshold. Admin breakdown windows are added to the random ones. Hidden capacity comes from its own stream. A bad index throws an error. Runs stop by round count and report unfinished orders and their ages."

Add test tab checks for a longer run sharing its start with a shorter one, a 5 station plant leaving stations 1 to 3 unchanged, and golden hashes in Chrome, Safari, a phone and Node. Change "same plant" in the text to "same machine luck at each station and round".

**7. Add these to the Nov 10 gate output.**

* The way capacity and variability are separated, chosen from k successes per job, an outage layer, or job indexed draws.
* A named setting for the course's 22.32 check, with its tolerance.
* How much pairing reduces noise, measured over 200 replications.
* A one page decision round spec: the objective, the mechanism that gives a floor queue a cost, what a release rate does against the order stream, the horizon, the stated plan figure and error range, what is predicted, and two plants. Show that no setting wins on every metric. If none can be found, say the round teaches only the cost of tight caps, or map where each system wins.

Write no decision round scoring before this. Add "release rate separate from order rate" to the Objection 6 sweeps, and check the unreported 500 round rows.

**8. Rewrite the decision round at line 46.**

* It has its own menu of push with a rate or CONWIP with a cap, whatever method was used for hand play. The admin may restrict the menu.
* Any member proposes and a second confirms, and a solo player confirms alone. Commits are final, with no rewind.
* Choices stay hidden until the admin reveals them all at once. The seed is shown only after the reveal.
* Each attempt uses a new seed and a new hidden capacity, derived from the session seed plus the attempt number.
* The reveal plots each group on floor WIP against customer wait or output, with no winner ranking. Baselines for push, cap 7 and cap 12 are always drawn.
* Each point shows the shared seed run and an interval over many seeds.
* The score covers prediction accuracy only.

Add a class run sheet: join and guided practice 15 minutes, commit 5, reveal and discussion 15, then a second plant, reveal and discussion. Test the round on paper with 3 classmates by Nov 12, using probe results.

**9. Replace line 42 with a contract and tests.** Modules are plain static objects with no rule language and no plugin loader.

```
id, version, supports: { batch, handPlay, guided }
params          names, ranges, validator, and which one is the decision
zones, tokens   layout and art keys, with a generic fallback
initialState(params)
release(state, orders)
stationTurn(state, station, cell, emit)    pure canonical turn
endOfRound(state, cell, emit)              optional, for steps after the station loop
invariant(state)
rules           rule id, text, slide citation or "inferred"
```

* The engine owns the round order, order stream, plant values, job timestamps, metrics and action log.
* Guidance, "Check round" and first appearance prompts all come from `emit` events. Physical limits and the end state check replace a separate list of legal moves.
* Modules have no network, page, clock or random number access. `emit` is empty in batch runs.
* One test suite runs on every module: conservation, purity, an 8 round hand trace, replay hash, and every rule having text and firing in a test trace. Set a speed budget per in app cell.
* Reword the requirement to "every method that ships uses this form". Every shipped method runs in batch at any station count. Hand play and guidance are required only for a named subset, at exactly 3 stations.
* Order: push and CONWIP, then 1 card as the first real plug in test. Push that replans every N rounds is the named fifth method, with a 2 hour limit. 2 card comes last if it teaches something distinct. Check the contract against a paper sketch of 2 card anyway.
* Start a git repository now, so "no engine change" means an empty diff.

**10. Replace lines 48 and 63 with an object and code model.**

* A **scenario** is one versioned settings object, and a saved code is a stored name for it. A scenario code starts a solo game, or an admin uses it to create a session. It never joins a group and gives no chat access.
* A **session** copies one scenario when created and needs the creator key.
* A **class code** goes on the projector. It lets a student start a new group and gives no access to existing groups.
* A **group code** is shown to the group's starter and shared with teammates. It admits up to 3 players and never appears on the projected screen.
* Joining returns a random token of at least 128 bits, stored hashed. The server takes group and role from the token only.
* Admins can lock joining and remove a player. Member lists are visible, and new members see chat only from their join onward.
* All codes share one table with a `kind` column. They are generated with a secure random source from 32 characters, with no 0, O, 1 or I, and each contains a letter. All digit entries are seeds and are handled locally.
* The box has separate messages for server unreachable, group full, wrong format, and "This code is not active. It may have expired."
* Scenarios have an explicit `keep` flag, an owner key and a delete action.

**11. Add the remaining rules.**

* **Admin.** The creator key lives in an environment variable. Each session has a random admin token, passed in the link fragment, exchanged for an HttpOnly cookie and removed from the address bar. Add a projector mode with no chat or group codes. Mark authenticated replies as not cacheable. Render all text as plain text and add a content security policy. Cap message length and rate. Protect the clearing route with a secret.
* **Tests.** Call the API directly, not through the interface, and expect refusal for group A reading B's board or chat, a player on admin routes, an expired token, a fourth seat, and a cron call without the secret.
* **Deletion.** Every record has `expires_at`, checked on every read, and cron only reclaims rows. Active means an action or chat write, never a poll. Sessions have an absolute life of 36 hours. "End session" deletes names and chat at once, and the nightly job is a backstop. Saving copies an allow list to a separate table with generated labels such as "Group 7", numeric predictions and no action log. Delete child rows explicitly and assert that none remain. Use nicknames, and show a notice: "Your group and the admin can read this chat. It is deleted after the session." Show the last clearing run and its counts in the admin view. Word the promise to match backup behavior once that is known.
* **Validator.** One versioned validator runs in the builder, on share links and on the server, with limits on horizon and counts. Utilization is orders divided by the lowest of capacity x available share. At or above 100% gives a warning the admin acknowledges. Impossible values are rejected, including capacity above 1 and capacity 0. A short seeded dry run warns when backlog rises, which catches tight caps.
* **Guidance.** Guide by ordered phases such as finish, pass card and start next, never by single drags. Accept any sequence that reaches the same phase end state. If hand play becomes a stepper, each player predicts their own station's next state. Each module ships a tutorial plant, with a test that every rule fires within a stated number of rounds. Decision runs start at round 1 of their own plant. Add one guided question that links to the decision, such as "where is the queue now, and what would a cap change?"
* **Rooms.** Machines are assigned by a fixed rule per player count. A teammate can take a station idle for about 30 seconds, and the admin can reassign. A rewind needs a second member's agreement, or passes after 20 seconds without objection. It applies only before commit and is stored as a record, not a deletion. Lost tokens need the admin to release the seat.
* **Admin health strip.** Show each group's last sequence number, age of last action, engine version and state hash match. Add a "copy debug bundle" button holding seed, settings, versions and action log, with no names or chat. Log only event type, status and duration. Keep a one page checklist to use before each class.

**12. Replace lines 292 to 302 with this order.** Dates are a judgment that assumes about 25 to 35 hours a week, which is an estimate. Sagar's real number should replace it.

| By | Work | Exit check |
| --- | --- | --- |
| Nov 4 (Wed) | Rule table, hand traces, questions to Prof. Watson including updates. One page specs for the plant, module contract and data model. Weekly hours stated. Git repository started | Each rule cited or marked inferred |
| Nov 10 (Tue) | Sweeps and gate, with the outputs in Proposed Change 7 | Lesson, plant and round frozen |
| Nov 12 (Thu) | Paper decision round. 2 hour hosting spike | Reactions recorded. CPU per call measured |
| Nov 15 (Sun) | Engine, plant function, push and CONWIP, demand queue, test tab, experiment screen, one file | Oracle checks pass. Golden hashes match in Chrome and Safari. Could be submitted |
| Nov 18 (Wed) | Solo hidden capacity game, comparison screen, simulated groups and admin demo on the local transport, share link, validator, 1 card plug in test | A new user commits, predicts, sees the reveal and retries. One person runs all of it with the network off |
| Nov 20 (Fri) | Hand play with rewind and "Check round" on one system, or the stepper. Tutorial guidance. First art pass, limited to 6 to 10 hours | Hand traces pass. Numbers readable on a phone |
| Nov 22 (Sun) | Deck complete, engine rules frozen and tagged, static host live | **Release A.** A classmate explains the lesson from the link and deck alone. Works with the server blocked |
| Nov 25 (Wed) | Rooms foundation: action log, codes, tokens, expiry, clearing, polling limits, switch | Two devices stay in sync. Direct API refusals pass. Clearing test passes |
| Nov 26 | Thanksgiving, buffer | |
| Nov 28 (Sat) | Live decision round, admin comparison and summary overview | Two groups commit, lock, reveal and compare |
| Nov 30 (Mon) | Scenario builder and scenario codes | A saved code survives clearing. Invalid and expired cases give the right messages |
| Dec 2 (Wed) | Synced hand play, live guidance, leave and rejoin rules, admin boards | Two groups finish a guided game. A dropped player does not stall it |
| Dec 4 (Fri) | Chat last. 10 minute load test. Freeze | Direct chat refusal passes. Measured usage recorded |
| Dec 5 to 7 | Buffer only. No features, engine or plant changes | Final link check. Deadline Dec 7, 4 PM |

**What this means for the Thanksgiving target (estimates).** The server work is about 39 to 83 hours. Fitting it into the 5 days from Nov 22 to Nov 27 needs 8 to 17 hours a day. Spreading it over the 12 days from Nov 22 to Dec 4 needs about 3 to 7 hours a day. So there are three paths, and Sagar has to choose:

* **If updates are allowed:** submit Release A in the Nov 23 to 27 window, then offer the rest as a labeled update at a separate link, leaving the submitted version unchanged.
* **If updates are not allowed:** either submit Release A plus whatever has passed its checks by Nov 27, or submit once by Dec 4, later than the professor prefers.
* **If he has about 60 hours a week or more (estimate):** server work can run in parallel from Nov 15, but it never moves ahead of the deck.

**Cut lines.** These change the order and form of features. They do not reopen the decisions.

1. **Nov 13, sweeps unfinished:** stop all interface work until the lesson is settled.
2. **Nov 15, engine late:** build only push and CONWIP until Release A. 2 card comes last.
3. **Nov 18, solo game not working:** stop other work until it does.
4. **Nov 20, hand play late:** use the stepper with guidance.
5. **Nov 22, deck not complete:** no server work starts until it is.
6. **Nov 25, two device test fails:** keep the demo in the app and leave rooms out of the instructions for now.
7. **Slip order within multiplayer, first to slip:** art beyond the first pass, chat extras, the builder screen (share links and a few built in scenarios remain), board detail in the admin view (the comparison remains), synced hand play (rooms carry the decision round, and hand play stays solo).
8. **Dec 4, freeze:** anything failing its privacy or solo check stays off. Never ship a chat that failed its access test. Seeds, the test tab, the demand queue, the solo decision game and the deck are never cut.

**13. Add these questions.**

For Sagar:

1. What are your realistic weekly hours?
2. Is a real 40 student class planned before grading, or is it only possible future use? If it is future use only, two real groups plus a scripted load test are enough for the acceptance check.

For Prof. Watson, added to lines 285 to 288:

3. Will you look at an update after a Nov 23 to 27 submission, and may a hosted link change during grading?
4. Do any school privacy rules apply if a real class uses names and chat?

**14. Correct smaller items.** Change the class example to 14 groups. Update the stale text listed under Nits. Add a review status row showing that this second review covered lines 38 to 82. Record the hosting limits still to confirm: the pause scope, the limit period, how active CPU is counted, how scanned rows and index writes are counted, backup retention, the cron time zone, and how a Turso block clears.
