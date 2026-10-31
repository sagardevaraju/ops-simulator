# Gate Report

**Status: DRAFT, awaiting Sagar's approval**

This is item 7 of the design, first part only: the recorded tests of the claim. They are written and committed before any reporting sweep runs. The sections for results, the final claim, and the checklist in "Gate outputs required before Stage 3" are not written yet and come after the sweeps. No test below has been run on the plant. Only mechanics and model checks have been run.

The reporting mode of `probe/gate_sweeps.py` refuses to run while the status line above says the tests await approval. Exploration mode also refuses the `recorded_tests` sweep, and any cell whose settings match a recorded test cell, until then. To approve, Sagar edits this file, changes the numbers he wants changed, replaces the status line with his approval and the date, and commits. After that commit the numbers here are fixed. A claim chosen after looking at the data is not tested by that data, so any new claim needs its own test recorded first.

This draft replaces the first draft. The changes, and why, are listed at the end.

## The question

From the design: near 100% load with misjudged capacity, how many cards above the tightest workable cap recover most of the output, and how much floor WIP saving remains compared with a wrong release rate?

**Proposed claim to test, in plain words.** When a plant runs close to its capacity and the planner's figure for capacity is too low, a cap a few cards above the arithmetic minimum keeps most of the output (RT1). It also holds floor WIP well below a fixed release rate set from the planner's figure (RT2). Three sub claims can each be kept or dropped on their own. The saving is paid for by the customer, whose wait is at least 10% longer than under release on arrival (RT3). A cap finds capacity nobody knew about (RT4). A rate error costs far more floor WIP than a cap error of the same size, as the course's robustness law says (RT5). A cap cannot create capacity, and it moves the queue off the floor. Those two statements are arithmetic and are taught but not tested.

## Words used below

* **The plant:** three stations, one success needed per job, success chance 0.80 per round. True capacity is 0.80 jobs per round at every station and the SCV (squared coefficient of variation) of a job's service time is 0.20. The plant is the same in every test cell.
* **Planner's error e and plan figure:** the planner believes capacity is the plan figure, which is 0.80 divided by (1 + e). A positive e means the planner's figure is too low. The plant does not change with e, only the planner's numbers do, so SCV stays at 0.20 in every cell. The first draft scaled the success chance instead. That moved SCV to 0.16, 0.12 and 0.04 as e rose to 5%, 10% and 20%, so the cell with the largest error was also an almost regular plant, and capacity was confounded with variability. Rates and caps only meet the plant through ratios to true capacity, so moving the plan gives the same questions without that confounding. With one success per job, SCV is 1 minus capacity, so changing capacity through the success chance always moves SCV. Holding SCV steady while truly changing capacity would need another service model, and more than one success per job cannot reach capacity 0.80 because the success chance would pass 1.
* **Orders over true capacity u:** the steady order rate divided by 0.80. This is the true load.
* **Load at plan L:** orders divided by the plan figure, which is u times (1 + e). In every decisive push cell L is above 1, so orders are above plan.
* **Ceiling output:** the smaller of the order rate and true capacity. No method can exceed it. This is arithmetic.
* **Raw time:** the time one job takes from release to ship with the line otherwise empty. Literal hand off: 3 / 0.80 + 3 = 6.75 rounds. None: 3 / 0.80 = 3.75 rounds. The design derives 3 / p + 2 rounds from the start of work under the literal hand off. The extra round is the wait in Station 1's pile after release, which the capacity 1 trace shows (5 rounds from start, 6 from release). The none value is not derived in the design. It follows from there being no hand off waits, so the job spends only its three service times. Both values are measured, at p = 0.5 and p = 0.80, in `test_raw_time_with_random_service_matches_the_hand_derivation`.
* **Tightest workable cap, called W0:** the order rate times the raw time, rounded up to a whole card. It uses the plant's own raw time because a cap is sized from orders and loop time, and not from the planner's capacity figure. The misjudgment sits in the release rate. W0 is the fewest cards that could carry the order rate if nothing varied, so it is analytic. `w0()` in `probe/gate_sweeps.py` computes it, and `test_w0_and_the_headroom_cap_by_hand` checks it by hand.
* **Headroom cap:** W0 plus K cards, with K = 4 proposed.

| u | Order rate | W0 literal | W0 none | Headroom literal | Headroom none |
| --- | --- | --- | --- | --- | --- |
| 0.90 | 0.72 | 5 | 3 | 9 | 7 |
| 0.95 | 0.76 | 6 | 3 | 10 | 7 |
| 1.00 | 0.80 | 6 | 3 | 10 | 7 |

* **Push at plan:** fixed rate release at the plan figure, even pacing, releasing only when an order waits.
* **Cap binds:** orders were held outside the line in at least half of the measured rounds (the metric `held_fraction`). A cap that never holds an order back is release on arrival.

## Setting common to all tests

* Horizon 5,000 rounds, warm up 1,000 rounds, 200 replications, one fixed seed (replications numbered 0 to 199). Orders are steady, and release pacing is even.
* Methods meet the same machine luck at each station and round, because every method uses the same seed.
* Every test runs under both hand off values, literal and none.
* Metrics are those in the design, measured from job timestamps: throughput, floor WIP, floor cycle time, customer wait, outside backlog and its growth. Floor WIP and backlog average the rounds after the warm up. Cycle time and wait average the jobs that ship after the warm up. Growth runs from the end of the warm up to the last round. The checks in `probe/test_gate_model.py` recompute every one of these from an independent job by job simulation and require exact agreement.
* **One ratio method.** A ratio is the mean over replications of the numerator metric divided by the mean over replications of the denominator metric. Its 95% interval comes from resampling replication numbers with replacement 2,000 times, the same numbers for numerator and denominator since methods share luck, and taking the 2.5th and 97.5th percentiles. A plain mean has an interval of the mean plus or minus 1.96 standard errors. The code is `ratio_ci`, `boot_ci` and `mean_ci` in `probe/gate_sweeps.py`.
* A threshold counts as met only when the whole interval lies on the supporting side of it.
* The model checks in `probe/test_gate_model.py` must all pass first. If one fails, no result from the sweeps is used.

## Cells that carry the claim

| Group | u | e | Release rate over true capacity | Cells | Used by |
| --- | --- | --- | --- | --- | --- |
| Stable | 0.90 and 0.95 | not used | not used | CONWIP caps 1 to 20, release on arrival | RT1, RT3 |
| Standing backlog | 1.00 | 5%, 10%, 20% above plan | 0.952, 0.909, 0.833 | The same CONWIP caps and arrival, plus push at plan and push at 0.9 times plan | RT1, RT2, RT4, RT6 |
| Course framing | 1.00 | not used | 0.621, 0.776, 0.931 | Push at those rates, CONWIP at the headroom cap and 20% above it | RT5 |
| Boundary | 1.00 | 0 | 1.000 | Push at plan, which equals release on arrival | Reported, not required |
| Misjudged high | 1.053, 1.111, 1.25 | 5%, 10%, 20% below plan | Above 1 | Orders sit at a plan figure above true capacity: push at plan, release on arrival, CONWIP with 7 and 10 cards | Analytic, see A2 |

Why these cells:

* **A wrong rate has to bind.** In the first draft's core cells, orders were at plan (L = 1.0), so the release rate equalled the order rate. With even pacing, push at plan released on the very round each order arrived and was release on arrival, round by round. It tested no wrong rate. `test_push_at_the_order_rate_with_even_pacing_is_release_on_arrival` shows that identity. In every decisive push cell above, the plan figure is below the order rate (L is 1.05, 1.10 and 1.20), so the rate decides how fast work enters. `test_every_decisive_push_cell_differs_from_release_on_arrival_by_mechanics` proves, from release counts alone and without looking at any outcome, that each such cell releases fewer jobs than release on arrival, by about the gap between orders and rate, and in many different rounds. The same test confirms the boundary cell and the misjudged high cells are release on arrival, which is why they carry no claim.
* **Near 100% load, not past it.** Orders at 1.0 of true capacity leave the line critically loaded, and the stable cells at 0.90 and 0.95 are the loads where a bounded backlog is possible. Orders well above capacity would make growth plain subtraction, so they are analytic.
* **Rate errors on both sides.** Decisive push rates are 83% to 95% of true capacity, which is below it, since above capacity the floor grows by subtraction (A2). The course framing cells put the rate on both sides of the course's best value of 0.776 of capacity, from 20% below it (0.621) to 20% above it (0.931). That +20% rate is the course's own row, and it stays under capacity. Whether to add a cell just above capacity is a choice below.
* **The CONWIP and arrival cells carry no error e.** A cap is set from orders and loop time, so the planner's capacity figure does not enter it. Only push cells depend on e.

The sweep named `recorded_tests` in `probe/gate_sweeps.py` holds these cells. It runs steady orders, which decide the tests, and random orders, which are reported as a sensitivity and do not decide.

## Recorded tests

| ID | Class | Comparison | Metric | Cells | Counts as support when |
| --- | --- | --- | --- | --- | --- |
| RT1 | Empirical | CONWIP at the headroom cap against the ceiling output | Throughput divided by ceiling output. Outside backlog growth where orders are below capacity | Stable and standing backlog, 3 cells (u = 0.90, 0.95, 1.00) | The lower end of the interval is at least 0.90 in every cell. In the two stable cells the upper end of the CONWIP backlog growth is also at most 0.005 jobs per round |
| RT2 | Empirical | CONWIP at the headroom cap against push at plan | Ratio of mean floor WIP, CONWIP over push | Standing backlog, e = 5%, 10%, 20%, counted only where the cap binds | The upper end of the interval is at most 0.70 in every counted cell, a floor WIP saving of at least 30% |
| RT3 | Empirical for size. The sign is analytic, see A5 | CONWIP at the headroom cap against release on arrival | Ratio of customer wait, CONWIP over arrival | Stable cells (u = 0.90, 0.95), counted only where RT1's backlog bound holds | The lower end of the interval is at least 1.10, so the customer waits at least 10% longer. Sub claim |
| RT4 | Empirical | CONWIP at the headroom cap against push at plan | Ratio of throughput, CONWIP over push | Standing backlog, e = 10% and 20% | The lower end of the interval is at least 1.03 in both cells. Sub claim |
| RT5 | Empirical | A rate 20% above the course's best against a cap 20% above its headroom value | Ratio of the extra floor WIP: push at 0.931 minus push at 0.776, over CONWIP at 1.2 times the headroom cap minus CONWIP at the headroom cap | Course framing, u = 1.00 | The lower end of the interval is at least 3. Sub claim |
| RT6 | Housekeeping | Push at plan against release on arrival | Ratio of mean floor WIP | Standing backlog, e = 5%, 10%, 20% | The interval excludes 1 and the ratio differs from 1 by at least 10%. If not, the two baselines are merged. This does not affect go or no go |

Notes on each test:

* **RT1** answers the "how many cards" part. The pass condition fixes K at 4. The sweep also reports the smallest cap that reaches 90% of the ceiling in each cell, and that number minus W0 is the direct answer to the question. It is reported and is not a pass condition. The backlog bound closes a gap: with output only held to 90% of the ceiling, a backlog could grow by up to 0.08 jobs per round and still pass. 0.005 jobs per round is about 20 extra waiting jobs over the 4,000 measured rounds. At u = 1.00 no cap can hold the backlog, since orders equal capacity and growth is orders minus output. There RT1 holds output only, and the growth is reported, not bounded. RT1 and RT3 together therefore cannot hide a growing queue in the stable cells, and the one place a queue can grow unseen is stated.
* **RT2** answers the "how much saving" part. It counts a cell only where the cap binds. A cap that never binds is release on arrival (A10), so its ratio against push is arithmetic and not a test. Whether the cap binds is computed from the data (`held_fraction`, at least 0.5 of rounds). In the standing backlog cells orders equal true capacity, so a cap that holds output below capacity builds a backlog and binds. A cell where it does not is dropped as analytic. If no cell counts, RT2 is not met for lack of evidence. The hardest cell for RT2 is e = 20%, where push at plan runs at 83% of true capacity and has the least floor WIP to save. It is not the cell with the highest load. Dropping that cell would make RT2 easier and narrower.
* **RT3** replaces the first draft's RT3, whose customer half could not fail. With the same luck, a job released earlier cannot ship later, so CONWIP's customer wait cannot be below release on arrival, and a ratio below 1 was impossible. Its floor half was RT2's ratio divided by the throughput ratio (A8), not new evidence. The new RT3 tests how big the customer cost is, which can fail if the cap rarely binds. In a cell where the CONWIP backlog is growing, wait depends on the horizon, so the cell does not count.
* **RT4** tests the idea that a cap finds capacity nobody knew about. Push at plan is held at its release rate (the plan figure) by arithmetic, so only the CONWIP side is empirical. The ceiling is 10% to 20% above push, which is arithmetic. Whether a cap four cards above W0 captures even 3% of it is empirical, because variability may starve a tight cap. Push at 0.9 times plan is run as a reference and is not a pass condition.
* **RT5** is the course's robustness law in this plant: a CONWIP system is more robust to errors in WIP level than a pure push system is to errors in release rate. The cap side is nearly arithmetic with orders always waiting (a cap 20% higher holds about 20% more jobs on the floor), so the empirical part is how much floor WIP a rate 20% too high adds. The course's own numbers are used: rate 0.776 of capacity and 20% either way, and the headroom cap as the cap reference. Caps are 8, 10, 12 literal and 6, 7, 8 none. The loss on the low side (output lost from a rate or cap 20% too low) is reported and does not decide. If RT5 fails, the lesson is that the course's law does not show up at this plant's variability and even pacing, and only that sentence is dropped.
* **RT6** is the design's own requirement that the first two baselines must differ at the decision game's load, or be merged.

## Analytic results, listed so they are not counted

| ID | Statement | Why it is arithmetic |
| --- | --- | --- |
| A1 | Output of every method is at most the smaller of order rate and true capacity | Nothing can ship faster than the bottleneck or than orders arrive |
| A2 | Where orders exceed true capacity, open orders grow at order rate minus output, and the floor WIP of a push release above capacity grows at release rate minus capacity. The size of any saving from a cap there is just that difference times time | It is subtraction of rates. Covers the misjudged high cells (plan figure above true capacity), and any rate above capacity. Push releases only when an order waits, so it floods the floor only when orders also exceed capacity. The sweep holds these cells, and the verdict code compares measured growth with orders minus capacity as a model check, not as evidence |
| A3 | Rate times raw loop time is a floor on the cap. W0 is that floor | Little's Law with no variability |
| A4 | A cap does not create capacity, and it moves the queue off the floor | Follows from the release rules |
| A5 | Release on arrival has the shortest customer wait of any method, job by job, with the same luck. A cap can only match it or lose to it. Fixed rate push can lose too. With a release rate above the order rate an order can miss its slot and wait a round, and with a release rate below the order rate the backlog grows by subtraction | A job released earlier cannot ship later in a first in first out line (`test_release_on_arrival_never_ships_a_job_later_than_another_rule_with_the_same_luck`). An order can miss a slot (`test_a_fixed_rate_above_the_order_rate_can_release_an_order_later_than_arrival`). The sign of the difference is analytic. Only its size is empirical, which is why RT3 tests a size |
| A6 | With capacity 1 and no randomness, CONWIP output is W over 6 literal and W over 3 none, and kanban runs at half speed literal and full speed none | Hand traces in `probe/slide_rules.py` and `probe/hand_off.py` |
| A7 | The course's robustness numbers: a cap of 16 and a rate of 0.776, their profits in the design's table, and the +20% push row at 0.9312 | The model should reproduce these. Covered by `test_course_closed_form_conwip_five_stations`, `test_course_closed_form_push_five_stations`, `test_course_profit_table_and_its_optima_by_the_equations`, `test_course_profit_simulated_and_the_derived_column` and `test_course_push_at_a_rate_20_percent_above_best_and_the_gap_to_the_course_value`. This checks the model and is not evidence for the claim. The push line is compared with an exact discrete formula, and its gap to the course's continuous figure is recorded in the last test to inform the Nov 15 tolerance |
| A8 | Floor cycle time equals floor WIP divided by throughput, so a floor cycle time ratio is the floor WIP ratio divided by the throughput ratio | Little's Law. It is not independent evidence, so floor cycle time is not tested separately |
| A9 | Push at plan ships at its release rate whenever orders wait and the line is stable | Output equals input in a stable line |
| A10 | A cap that never holds an order back behaves exactly as release on arrival | The release rules are the same |

## What counts as go and no go

* **Go:** RT1 and RT2 are both met in every cell they count, under both hand off values, with steady orders, and Sagar agrees. The claim is then written with its conditions, namely the cells and hand off values where the tests held, the numbers K, 90%, 0.005 and 30%, and the order pattern. This matches the design's question, which asks about cards and floor WIP saving. The customer side is no longer part of go, and moves to RT3 as a sub claim.
* **Sub claims:** RT3, RT4 and RT5 each decide one sentence of the claim. If a sub claim fails, only its sentence is dropped and the claim stands on RT1 and RT2. RT3 is the sentence "the customer waits at least 10% longer". RT4 is "a cap finds capacity the planner did not know". RT5 is "a wrong rate costs far more than a wrong cap".
* **No go:** RT1 or RT2 fails in any cell it counts, under either hand off value. The single claim is dropped and the project takes the mapping path in the design. The results section then records the mapping path's own outputs: the plants and metrics in the map, what counts as a clear region for each method, and at least one managerial insight it supports. The map draws on the E1, E2b, steady SCV E2b, E3 and other lines sweeps. Interface work starts once those outputs are recorded, with the decision game, hand play and multiplayer unchanged.
* **No go for lack of evidence:** support found only in analytic cells, or only for one hand off value, or only under random orders, is not support. RT2 with no counted cell is not met. A claim that holds under just one hand off value can be raised as a new claim, with its own recorded test, before further sweeps. It cannot be accepted from the same data.
* **Straddling a threshold:** if an interval crosses its threshold with 200 replications, one rerun is allowed for that test with 800 replications and the same seed, run as `--reps 800`. It is declared before looking at its result. If it still crosses, the test counts as not met. The verdict code marks every test whose interval straddles.
* **Required cells:** the stable and standing backlog cells are required. The boundary cell and the cells above capacity are reported and do not decide.
* **No changes after the sweeps start.** The numbers K, 0.90, 0.005, 0.70, 0.50, 1.10, 1.03, 3, 0.10 and the cell list are fixed once Sagar approves this file.

## How the verdicts are computed

`verdicts()` in `probe/gate_sweeps.py` reads the records of the `recorded_tests` sweep and computes W0, the headroom caps, the smallest cap that reaches 90% of the ceiling, every test above with its interval, whether the cap binds, the straddle flag, the analytic growth comparison and the go rule. Report mode runs it and stores the result in `probe/results/gate_model.json`. `probe/test_gate_model.py` runs it on made up records only, where it checks that each test passes in a world built to pass and fails when one cell is broken, and that a growing backlog, a cap that does not bind and an interval that straddles are handled as described above. No real result has been computed.

## Choices for Sagar before approving

1. **K = 4 headroom cards.** Larger is easier to meet and is a weaker claim.
2. **90% of ceiling output as "most of the output", and a backlog growth bound of 0.005 jobs per round** in the stable cells. The bound is new. Looser bounds let a queue grow unseen. Tighter ones may be unreachable by noise.
3. **A 30% floor WIP saving as worth having** (the 0.70 in RT2). This is a judgment about size, not a fact.
4. **RT3 moved out of go, and now asks for a customer wait at least 10% longer than release on arrival.** Keeping the customer side in go is possible. The risk is that go then depends on a size you may not care about. The 10% is a judgment.
5. **The cells.** Orders at 0.90, 0.95 and 1.00 of true capacity, and errors of 5%, 10% and 20%. RT2 must hold in all three errors, and the 20% error is the hardest, since push has the least WIP to save there. Dropping it makes the claim easier and narrower.
6. **The course framing (RT5).** The threshold of 3 times, the course's 0.776 and 20% either way as the reference, and the headroom cap as the cap reference. RT5 is a sub claim. Making it part of go is possible.
7. **Moving the plan, not the plant.** The recorded tests change the planner's figure and hold the plant at 0.80, so SCV stays 0.20. The design's E2b form, which scales the success chance, still runs as its own sweep, and the record lists SCV for every cell. The sweeps `e2b_steady_scv` and `scv_at_fixed_capacity` (capacity 0.40 with k of 1 and 2) show how much it matters. Your call is whether the decision game's hidden capacity should follow the design's form or this one.
8. **Reading of "wrong release rate".** Decisive push rates are below true capacity, because above capacity the floor grows by subtraction (A2). The course framing cells put the rate on both sides of its best value, and the analytic cells cover rates above capacity. If you want a decisive cell with the rate just above capacity, say so and the tests change before approval.
9. **Steady orders decide, random orders only inform.** The base plant in the design uses steady orders, and its service is fairly regular (SCV 0.20), so push may look better here than on a more variable plant.
10. **Hand off values.** Requiring both is strict, and it keeps the claim from depending on the turn order.
11. **Exploration is blocked for any cell that matches a recorded test cell**, which includes the CONWIP cells of E1, E3 and the no outage controls of E5, until you approve. Smoke runs print no numbers. It keeps the tests honest, and those sweeps can be explored after approval.

## Changes from the first draft

* Core cells with orders at plan are gone, since push at plan was release on arrival there. Decisive cells now have orders above plan.
* RT3's customer half could not fail, and its floor half repeated RT2. It is replaced by a size test, and moved to a sub claim.
* Cells where the cap never binds are analytic. The hardest cell for RT2 is named correctly.
* RT1 now bounds backlog growth where a bound is possible and states where it is not.
* A5 is corrected, A7 is covered by tests, the raw time sources are corrected, and one ratio method is stated.
* The misjudged high cells are in the sweep, as analytic cells.
* Capacity error moves the plan and not the plant, so SCV is steady.
* Push that replans starts its first window after the warm up.
