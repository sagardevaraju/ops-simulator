# Gate Report

**Status: DRAFT, awaiting Sagar's approval**

This is item 7 of the design, first part only: the recorded tests of the claim. They are written and committed before any reporting sweep runs. The sections for results, the final claim, and the checklist in "Gate outputs required before Stage 3" are not written yet and come after the sweeps.

The reporting mode of `probe/gate_sweeps.py` refuses to run while the status line above says the tests await approval. To approve, Sagar edits this file, changes the numbers he wants changed, replaces the status line with his approval and the date, and commits. After that commit the numbers here are fixed. A claim chosen after looking at the data is not tested by that data, so any new claim needs its own test recorded first.

## The question

From the design: near 100% load with misjudged capacity, how many cards above the tightest workable cap recover most of the output, and how much floor WIP saving remains compared with a wrong release rate?

**Proposed claim to test, in plain words.** When a plant runs close to its capacity and the planner does not know the true capacity, a cap a few cards above the arithmetic minimum keeps most of the output. It holds floor WIP well below a fixed release rate. But the saving shows up on the floor and not for the customer, whose wait is no better. A cap that is too tight shifts the queue outside the line and hurts the customer, and a cap cannot create capacity.

## Words used below

* **Plan capacity:** 0.80 jobs per round. The base plant has three stations, one success needed per job, and success chance 0.80 per round.
* **Error e:** true capacity is plan capacity times (1 + e). A planner who does not know e is misjudging capacity. A positive e means the plant is faster than planned.
* **Load at plan L:** steady orders arrive at L times plan capacity per round. True load is that order rate divided by true capacity, so L divided by (1 + e).
* **Ceiling output:** the smaller of the order rate and true capacity. No method can exceed it. This is arithmetic.
* **Tightest workable cap, called W0:** the order rate times the raw release to ship time at plan capacity, rounded up to a whole card. The raw time is 3 / 0.80 + 3 = 6.75 rounds under the literal hand off, and 3 / 0.80 = 3.75 rounds under none. Both come from the hand derivation in the design and are checked by `probe/test_gate_model.py`. W0 is the fewest cards that could carry the order rate if nothing varied, so it is analytic. For L = 1.0, W0 is 6 literal and 3 none. For L = 1.1, W0 is 6 literal and 4 none.
* **Headroom cap:** W0 plus K cards, with K = 4 proposed. For L = 1.0 it is 10 literal and 7 none. For L = 1.1 it is 10 literal and 8 none.
* **Push at plan:** fixed rate release at 0.80 per round, even pacing, releasing only when an order waits.

## Setting common to all tests

* Base plant from the design, three stations, steady orders, even release pacing.
* Horizon 5,000 rounds, warm up 1,000 rounds, 200 replications, one fixed seed (replications numbered 0 to 199).
* Methods meet the same machine luck at each station and round, because every method uses the same seed. Differences and ratios are computed within a replication and then averaged.
* Every test runs under both hand off values, literal and none.
* Metrics are those in the design: throughput, floor WIP, floor cycle time, customer wait, outside backlog and its growth, all measured from job timestamps after the warm up.
* Intervals are 95%. For a mean they are the mean plus or minus 1.96 standard errors. For a ratio of means, resample the 200 replications with replacement 2,000 times and take the 2.5th and 97.5th percentiles of the ratio.
* A threshold counts as met only when the whole interval lies on the supporting side of it.
* The model checks in `probe/test_gate_model.py` must all pass first. If one fails, no result from the sweeps is used.

## Cells that carry the claim

| Name | Load at plan L | Error e | True load | What it is for |
| --- | --- | --- | --- | --- |
| Core | 1.0 | 5% above plan | 0.95 | Counted by RT1 to RT3 |
| Core | 1.0 | 10% above plan | 0.91 | Counted by RT1 to RT3 |
| Core | 1.0 | 20% above plan | 0.83 | Counted by RT1 to RT3 |
| Standing backlog | 1.1 | 10% above plan | 1.00 | Counted by RT4 |
| Standing backlog | 1.1 | 20% above plan | 0.92 | Counted by RT4 |
| Boundary | 1.0 | 0 | 1.00 | Reported, not required. Shows where the claim stops |
| Misjudged high | 1.0 and 1.1 | 5% below plan and worse | Above 1.0 | Analytic, see A2 |

The sweep named `recorded_tests` in `probe/gate_sweeps.py` holds these cells, with CONWIP caps 1 to 20 so the whole curve from tight caps upward is available. It also holds push at plan, push at 10% below plan, and release on arrival. It runs steady orders, which decide the tests, and random orders, which are reported as a sensitivity and do not decide.

## Recorded tests

| ID | Class | Comparison | Metric | Cells | Counts as support when |
| --- | --- | --- | --- | --- | --- |
| RT1 | Empirical | CONWIP at the headroom cap against the ceiling output | Throughput divided by ceiling output | Core, three cells | The lower end of the interval is at least 0.90 in every core cell |
| RT2 | Empirical | CONWIP at the headroom cap against push at plan | Ratio of mean floor WIP, CONWIP over push | Core, three cells | The upper end of the interval is at most 0.70 in every core cell, a floor WIP saving of at least 30% |
| RT3 | Empirical | The same two methods, customer side against floor side | Ratio of floor cycle time, and ratio of customer wait, CONWIP over push | Core cells where CONWIP's backlog is not growing | The floor cycle time ratio has its upper end at most 0.70 and the customer wait ratio has its lower end at least 0.90, in every such cell |
| RT4 | Empirical | CONWIP at the headroom cap against push at plan, with a standing backlog | Ratio of throughput, CONWIP over push | Standing backlog, two cells | The lower end of the interval is at least 1.03 in both cells |
| RT5 | Housekeeping | Push at plan against release on arrival | Ratio of mean floor WIP | Core cells | The interval excludes 1 and the ratio differs from 1 by at least 10%. If not, the two baselines are merged. This does not affect go or no go |

Notes on each test:

* **RT1** answers the "how many cards" part. The pass condition fixes K at 4. The sweep also reports the smallest cap that reaches 90% of the ceiling in each cell, and that number minus W0 is the direct answer to the question. It is reported and is not a pass condition.
* **RT2** answers the "how much saving remains" part. It counts only where push at plan is stable, which means true capacity is above the 0.80 release rate. That is why every core cell has e above zero.
* **RT3** tests whether the floor and customer views disagree. A backlog counts as growing when its growth is above 0.001 jobs per round and above two standard errors, as the model flags it. In a cell with a growing backlog the customer is worse off by arithmetic, so that cell is analytic for RT3 and does not count. If no core cell has a steady backlog, RT3 cannot be met and the result is no go for that reason.
* **RT4** tests the idea that a cap finds capacity nobody knew about. Push at plan is held at 0.80 by its release rate while true capacity is 0.88 to 0.96. The ceiling is 10% to 20% above push, which is arithmetic. Whether a cap four cards above W0 captures even 3% of it is empirical, because variability may starve a tight cap. Push at 10% below plan is run as a reference and is not a pass condition.
* **RT5** is the design's own requirement that the first two baselines must differ at the decision game's load, or be merged.

## Analytic results, listed so they are not counted

| ID | Statement | Why it is arithmetic |
| --- | --- | --- |
| A1 | Output of every method is at most the smaller of order rate and true capacity | Nothing can ship faster than the bottleneck or than orders arrive |
| A2 | When orders exceed true capacity, open orders grow at order rate minus output, and the floor WIP of a push release above capacity grows at release rate minus capacity. The size of the saving from a cap in those cells is just that difference times time | It is subtraction of rates. Covers e of 5% below plan or worse at L = 1.0, and e of 0 or 5% above plan at L = 1.1 |
| A3 | Rate times raw loop time is a floor on the cap. W0 is that floor | Little's Law with no variability |
| A4 | A cap does not create capacity, and it moves the queue off the floor | Follows from the release rules |
| A5 | Release on arrival cannot be worse than any cap on customer wait, since releasing earlier cannot make a job ship later. Push at plan behaves the same way whenever its release rate is at least the order rate | The sign of the customer wait difference is analytic. Only its size is empirical, which is why RT3 tests a size |
| A6 | With capacity 1 and no randomness, CONWIP output is W over 6 literal and W over 3 none, and kanban runs at half speed literal and full speed none | Hand traces in `probe/slide_rules.py` and `probe/hand_off.py` |
| A7 | The course's robustness numbers, such as a cap of 16 and a rate of 0.776, and their profits | The model should reproduce these within the tolerance in `probe/test_gate_model.py`. This checks the model and is not evidence for the claim |

## What counts as go and no go

* **Go:** RT1, RT2 and RT3 are all met in every cell they cover, under both hand off values, and Sagar agrees. The claim is then written with its conditions, namely the cells and hand off values where the tests held, the numbers K, 90%, 30%, and the order pattern.
* **Sub claim from RT4:** if RT4 is met, the claim may include "a cap finds capacity the planner did not know". If RT4 fails, only that sentence is dropped and the claim can still stand on RT1 to RT3.
* **No go:** any of RT1, RT2 or RT3 fails in any covered cell under either hand off value. The single claim is dropped and the project takes the mapping path in the design. Interface work starts once the mapping path's outputs are recorded.
* **No go for lack of evidence:** support found only in analytic cells, or only for one hand off value, or only under random orders, is not support. A claim that holds under just one hand off value can be raised as a new claim, with its own recorded test, before further sweeps. It cannot be accepted from the same data.
* **Straddling a threshold:** if an interval crosses its threshold with 200 replications, one rerun is allowed for that test with 800 replications and the same seed. If it still crosses, the test counts as not met. The rerun is declared before looking at its result.
* **Core cells are required.** The boundary cell and the cells above capacity are reported and do not decide.
* **No changes after the sweeps start.** The numbers K, 90%, 30%, 0.90, 1.03 and the cell list are fixed once Sagar approves this file.

## Choices for Sagar before approving

1. **K = 4 headroom cards.** Larger is easier to meet and is a weaker claim.
2. **90% of ceiling output as "most of the output".**
3. **A 30% floor WIP saving as worth having, and a customer wait ratio of at least 0.90 as "no better".** These are judgments about size, not facts.
4. **The three core cells.** Every one must pass, and the cell with true load 0.95 is the hardest. Dropping it makes the claim easier to meet and narrower.
5. **Steady orders decide, random orders only inform.** The base plant in the design uses steady orders, and its service is fairly regular (SCV 0.2), so push may look better here than on a more variable plant.
6. **Hand off values.** Requiring both is strict, and it keeps the claim from depending on the turn order.
7. **Reading of "wrong release rate".** Here push at plan is wrong because the plan does not know e. Where the plan rate is too high for the true capacity the result is analytic (A2), so it cannot count. If you want a different comparator, such as push at 10% above its best value, say so and the tests change before approval.
