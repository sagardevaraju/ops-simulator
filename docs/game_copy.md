# Game copy

Every word a player sees on the start screen and in the decision game, in one place so it can be read and changed before it reaches the code. Words in braces are filled in from the run. The voice is a friendly instructor talking out loud: short sentences, "you", everyday words. The copy was checked with the humanizer skill. A real term appears only when the game is teaching it, and it is explained the first time.

Words used throughout:

* **Job:** one piece of work moving down the line.
* **Jobs waiting on the floor:** every job that has started and not yet shipped. Never "floor WIP".
* **Ship each round:** how many jobs leave the line each round. Never "throughput".
* **Pace:** how fast you let new jobs onto the floor. **Cards:** the passes that cap the floor.
* **The plan:** what your planner says the line can make. The line itself never changes. The plan is what may be off.

## Start screen

* Small label: Push and Pull Production Control Simulator
* Heading: Run a small factory line and see how many jobs you can ship.
* Line under it: Your planner tells you how much the line can make. The planner might be wrong. You choose how to feed the line, then you see what happens.
* Button: Start playing
* Note: About five minutes.
* Footer: Everything runs in your browser. Nothing is saved or sent anywhere. For instructors.
* Start playing opens hand play. Its level end leads on with: Next: plan a real shift.

## Step 1: Here's your line

* Three machines in a row. Every job goes through all three, then ships.
* Your planner says how many jobs the line can make each round. We'll call that 100%.
* But the planner can be off by up to 20%, too high or too low. You won't find out which until the end.
* Customers order a little more than the plan, 110% of it. So there's always more work waiting than the plan says the line can handle.
* A round is one tick of the clock. Each run lasts 5,000 rounds.
* **Your goal:** ship at least 90% of what the line could really ship, and keep 12 jobs or fewer waiting on the floor.
* Button: Make your call

## Step 2: Make your call

* You can feed the line in one of two ways. Pick one.
* **Set a pace.** New jobs go onto the floor at a steady pace. You choose how fast, as a share of the plan.
* **Cap the floor.** You hand out a fixed number of cards. A job needs a card to start and gives it back when it ships. So the floor never holds more jobs than you have cards.
* Pace slider: Pace, {90%} of the plan
* Cards slider: Cards, {12}
* Now guess what will happen. Your guesses don't change the run. They're just for you.
* How much will you ship each round, as a share of the plan? {%}
* Will the pile of jobs on the floor level off, or keep climbing? Levels off. Keeps climbing.
* About how many jobs will be waiting on the floor? {jobs}
* Hint with cards: With {12} cards it can't be more than {12}.
* Button: Run the line
* While it runs: Running your line 200 times with different luck, plus four other ways to feed it. {12} of {25} done.
* Button while running: Stop

## Step 3: What happened

* Big line: The plan was {12%} too high. / The plan was {12%} too low. / The plan was right on.
* Under it: So the line could really do less than the plan said. / So the line could really do more than the plan said.
* Shipped each round: {95%} of the plan. That's {94%} of what the line could really ship. Most runs landed between {94%} and {96%}. You guessed {100%} of the plan.
* Jobs waiting on the floor: {11.8}, and it leveled off. You guessed {12}.
* Jobs waiting on the floor: still climbing, about {20} more every 100 rounds. Any count would only tell you how long we ran it.
* Jobs waiting on the floor: we couldn't tell. After 5,000 rounds it hadn't clearly leveled off or kept climbing.
* Customers waited {15} rounds on average, from order to shipping. / Customers waited longer and longer. The wait is still climbing.
* Goal met: You hit the goal.
* Goal missed: You missed the goal. {reasons}
  * You shipped {85%} of what the line could really ship, short of 90%.
  * The floor kept filling up.
  * More than 12 jobs were waiting on the floor.
  * Orders piled up outside the line.
  * Too close to call, so it doesn't count as met.
* Your guesses scored {82} out of 100.
* Note: These are averages over 200 runs of this same line, each with different luck. The range shows where most runs landed.
* Heading: How other choices did on this same line
* Rows: A pace at the plan. Let every order straight in. 7 cards. 12 cards.
* Columns: Shipped each round. Jobs waiting on the floor. Customer wait.
* Button: Try the other way on this line

## Step 4: Try the other way

* Same line, same plan, same luck. This time feed it the other way. You don't need to guess this round.
* Button: Run it
* Heading when done: Your two tries, side by side
* Button: See what a wrong guess costs

## Step 5: What a wrong guess costs

* While it runs: Running both ways with a 20% mistake, on this same line.
* Intro: Nobody knows their line exactly. So we took a sensible starting point for each way, a pace at the plan and {10 cards}, and made it 20% wrong, once too low and once too high. Same line, same luck.
* Each row: {20% too few, 8 cards}. Ships {91%} of what the line could. {8.0} jobs waiting, leveled off. / Jobs waiting: still climbing, about {20} more every 100 rounds.
* Cap summary: Off by 20% either way, the cap moved your output by {3} points at most, and the floor always leveled off.
* Pace summary, from what the runs showed: 20% too fast, and the floor never stopped filling. / This time 20% too fast didn't flood the floor, because orders were light and the line had room to spare. Then: 20% too slow cost you {18} points of output. / 20% too slow happened to land near the right pace, because the plan itself was too high. The pace at the plan was already flooding the floor. / 20% too slow cost you almost nothing this time.
* Big line: A card cap is a guard rail.
* Under it: When you're not sure what your line can do, a cap keeps a bad guess small. Too few cards cost you a little output, and too many add a few jobs before the cap stops them. A pace has nothing like that. The right pace depends on what the line can really do, which is the very thing you don't know. Too slow and you give up output. Too fast and the floor just keeps filling.
* When this plan didn't show a flood: Try a new plan. When the plan runs high, you'll likely see a fast pace flood the floor.
* Note: We tested this idea on 200 fresh runs, for a busy line like this one that ships about three quarters of a job each round and has more orders than it can make. On a quieter line the gap is smaller.
* Button: Try a new plan

## Your tries so far

* Heading: Your tries
* Each: Plan {12%} high, {12 cards}, goal met. / goal missed.
* Before the first: Your tries will show up here.

## When something goes wrong

* Heading: The run stopped before it finished
* Nothing is lost. Your tries so far are still here. Try again, and if it keeps happening, reload the page.
* Button: Try again
* Stopped by you: You stopped the run. Nothing from it is shown. Run it again when you're ready.

## Hand play: the five ways to run the line

Added 2026-11-04. The words live in `MODE_COPY`, `RULE_WORDS`, `outcomeWords` and `HOLD_WORDS` in `src/board/copy.ts`, and the level end lessons in `src/board/summary.ts`. The `humanizer` skill was not available, so the copy had a manual pass and the reviewers' read. ASSUMED under Sagar's instruction of 2026-10-31, not read by him.

* Picker heading: Pick how to run the line
* **Push:** New jobs go in at a steady pace, whatever is on the floor. Intro: Station 1 brings in one new job every round, no matter what. Nobody checks whether the line can keep up. That's push: the plan sets the pace, and the floor takes whatever comes.
* **CONWIP:** A fixed number of cards caps how many jobs are on the floor. Intro unchanged from before.
* **1 card Kanban:** Each station has its own cards, and starts a job only with one of them. Intro: Every station keeps its own cards. To start a job, a station puts one of its own cards on it. That card comes home when the next station takes the job. Station 1 also has raw cards. Each free raw card brings one new job in from raw stock.
* **2 card Kanban:** Production cards let a station make a job. Move cards let it fetch one. Intro: Each station has two kinds of cards. A pink production card lets it start a job. A blue move card lets it fetch a finished job from the station before it.
* **MRP:** A plan made in advance says how many jobs to start each round. Intro: There are no cards here. A plan made in advance tells Station 1 how many new jobs to bring in each round: 4, 2, 2, 1, 4, 4, 4 and 4. The plan doesn't look at the floor.
* Each mode lists its rules under "Each turn, in order", four plain lines, and its goal.
* Take down switch: Take down, Keep it up (a hold still waiting), Bring up, Back up next round. Flag over the machine: Goes down next round, Down, Down, back up next round.
* Level end lessons, said only when the player's own rounds show them: 1 card's half pace and why, 2 card's slow down from round 10 and Station 1's one production card, MRP's pile in front of Station 1, push's pile behind a machine taken down.
