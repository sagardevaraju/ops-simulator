# Mapping path outputs

Recorded in `docs/gate_report.md` on 2026-10-31, with Sagar's choice of the guard rail as the game's lesson. All numbers come from `probe/results/gate_model.json` (commit 1d0289c, seed 20261110, 200 replications, horizon 5,000, warm up 1,000), except where a line says "check". **Labels.** **[A]** is arithmetic (A1 to A10 in the report), so it is taught and is not evidence. **[M]** is a number measured in a recorded sweep. **[X]** is a pattern I found after looking at this data. It is exploratory, not a confirmed claim. The report says a claim chosen after looking at data needs its own recorded test first, so every [X] below has a proposed test in section 6, none of them run. The region rule in section 3 was also written after I had seen the data, so all of its regions are [X] too.

## 1. The idea in one picture
Think of a road and how cars get onto it. Push is a ramp meter: a light lets one car on every so often. CONWIP is a garage with a fixed number of passes: a car gets on only when another hands back its pass. Both drive the same road, and the road does not care who let the car on. So at the same flow you should see about the same number of cars. The real difference is what a mistake does. Set the light too fast and cars pile up without limit. Hand out too many passes and you have exactly that many extra cars and no more.

Formally: throughput and floor WIP lie on a curve that belongs to the plant. A rate picks a point by its height (output). A cap picks a point by its width (WIP). Near capacity the curve is nearly flat in WIP, so a small rate change moves WIP a lot and a cap change moves output a little.

## 2. Plants and metrics in the map
| Sweep | Plant | Varies | Methods | Plant cells |
| --- | --- | --- | --- | --- |
| E1 | Three stations at 0.80, SCV 0.20 | Load 0.5 to 1.0 | Push at plan, arrival, caps 7 and 12 | 5 |
| E2b | Capacity and SCV move together | Error minus 20% to plus 20%, load at plan 0.9, 1.0, 1.1 | Plus push at 0.9 of plan | 27 |
| Steady SCV E2b | Plant fixed at 0.80, planner's figure moves | Same grid | Same | 27 |
| Other lines | Five balanced stations (caps 12 and 20), or three stations with one at 0.70 in position 1, 2 or 3 | Error, load at plan 1.0 | Same | 36 |
| E3 | Base plant | Load 0.8, 0.9, 1.0 | Caps 1 to 20 | The cap curve, section 4 |

Metrics: throughput, floor WIP, customer wait, outside backlog growth, floor growth, held fraction. Floor cycle time is left out because it is WIP over throughput (A8). Each plant cell has two hand off values. Steady orders decide. Random orders exist only in `recorded_tests` and `lumpy_release`, so the 95 map cells have no random order version. Settings that scale the cap by the true error are excluded, because they use knowledge the push method lacks. E4 repeats E2b. E5, E6, the variability sweep and the lumpy sweep are not drawn on. Replan appears once in section 5.

**Intervals.** Map sweeps stored only means and standard errors, so a ratio's 95% interval here uses the delta method and treats the two methods as independent. Check: on three pairs where the recorded tests kept replication values, this agrees with the report's bootstrap to within 0.0005 (cap 12 against rate 0.7619, literal: WIP 0.925 to 0.951 by delta and 0.925 to 0.951 by bootstrap).

## 3. What counts as a clear region
**Rule.** A setting X *beats* a setting Y in a cell only when both of these hold under **both hand off values**, with steady orders, and each test uses the end of the interval least favorable to X:

* Output held and WIP lower: the throughput ratio X over Y has a lower end of at least 0.995, and the floor WIP ratio has an upper end of at most 0.90. Or
* Output higher and WIP no worse: the throughput ratio has a lower end of at least 1.005, and the WIP ratio has an upper end of at most 1.00.

The 0.90 is the recorded gap of 10% from RT6. The 0.995 is my judgment: near capacity 0.5% of output costs about 6% of WIP (from the push cells, 0.745 to 0.7619 is 2.3% more output for 28% more WIP), so a looser tolerance could buy the whole saving.

* **CONWIP clear:** some cap beats some setting that is not a cap, and no setting that is not a cap beats any cap.
* **Push clear:** the same with the roles swapped. Release on arrival counts as push, as in the design's method table.
* **No clear winner:** anything else. Three kinds: *tie* (every cap against every push setting is within 0.5% on output and 10% on WIP), *flood* (a push setting's floor is growing, so its WIP is set by A2 and by the horizon), *trade* (one ships more, the other holds less).

**Applied. [X]**

| Sweep | Cells | CONWIP clear | Push clear | Tie | Flood | Trade |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | 5 | 0 | 0 | 3 | 1 | 1 |
| E2b | 27 | 0 | 0 | 4 | 15 | 8 |
| Steady SCV E2b | 27 | 0 | 0 | 4 | 15 | 8 |
| Other lines | 36 | 5 | 0 | 0 | 18 | 13 |
| **All** | **95** | **5** | **0** | **11** | **49** | **30** |

The two E2b forms give the same counts on the same true load values, so moving SCV with capacity does not change the labels.

**CONWIP clear, all five on one bottleneck lines, none on a balanced line.**

| Line, capacities | u | Cap, against push at plan | Throughput ratio, literal and none | Floor WIP ratio, literal and none | Customer wait ratio, literal and none |
| --- | --- | --- | --- | --- | --- |
| Bottleneck 1, 2 or 3 (0.735, others 0.84) | 0.952 | Cap 7 | 0.997 and 1.000 | 0.83 and 0.87 (upper ends at most 0.843 and 0.891) | 2.3 and 1.06 |
| Bottleneck 1 or 2 (0.70, others 0.80) | 1.00 | Cap 12 | 0.997 and 0.999 | 0.44 and 0.46 | 1.2 and 1.07 |

Read these with three warnings.
* The u 1.00 cells are boundary cells. Push's floor grows there (0.004 jobs a round), so 0.44 depends on the horizon. Position 3 misses at the same load by a hair (lower end 0.9948). Do not read anything into position.
* All five are clear on the floor only. In the 0.952 row the customer pays, and literal's backlog grows 0.0024 a round, so its wait of 2.3 times also depends on the horizon.
* Only caps 7 and 12 were swept here. For comparison, the balanced plant at the same u of 0.952 has cap 7 shipping 5.3% less (0.758 against 0.800, literal) and cap 12 holding 0.95 of push's WIP. A cap of 9 or 10 might do better there, and the sweep cannot say. So part of this region may be how well 7 and 12 happen to fit each plant.

**Sensitivity of the rule.** Output tolerance 1.00 gives 0 clear regions in 95. Tolerance 0.99 gives 9 and 0.98 gives 15, all still on other lines. WIP gap of 0.70 (the recorded saving) leaves 2, both boundary cells. No balanced three station cell turns clear until tolerance 0.95, and on steady SCV those are exactly the 15 flood cells, where the saving is arithmetic.

**No clear winner, with numbers.**
* **Tie, u of 0.857 or below on three stations, when no push setting throttles below orders.** At u 0.5 all four methods read 2.776 jobs literal and 1.577 none. A cap that never holds an order back is release on arrival (A10), so much of this tie is arithmetic.
* **Flood, u of 1.00 or above. [A] for the WIP.** Steady SCV, e minus 20%, load 1.0: push at rate 1.0 ships 0.7929, floor growth 0.2071 (1.0 minus 0.7929, A2), mean floor 645.6. Cap 12 ships 0.7617 literal and 0.7699 none, floor 12. The cap gives up 3.9% and 2.9% of output, so the rule calls it a trade, not a win. What is measured is the output price. The saving itself is subtraction. The cap's customer wait is 723.5 against 646.0, also horizon dependent.
* **Trade, u of about 0.83 to 0.96.** Steady SCV, e 10%, load 1.0: push at plan ships 0.7273 at 8.39 literal. Push at 0.9 of plan ships 0.6546 at 5.66. Cap 7 ships 0.7104 at 7.00. Each gives up output for WIP, and no one wins.

**Customer view.** Release on arrival has the shortest wait by A5, so only the size is measured. At u 0.90 cap 12 adds 0.5% literal. Cap 7 adds 390% literal and 9% none (53.9 against 11.0, and 8.75 against 8.00). RT3's "at least 10% longer" came in at 1.09 with its headroom caps, straddling the bar, so it was not met.

## 4. Does the cap beat push along the curve?
**Answer: about the same curve, with the cap slightly ahead near capacity. The figures 0.78, 1.19 and 1.69 are not evidence either way.** They compare different outputs. Cap 10 literal ships 0.750. Push at 0.762 ships 1.5% more, and push at 0.727 and 0.667 ship 3.1% and 12.5% less. Moving along a curve changes WIP with output, so a ratio across different outputs mostly measures how far apart the two points are. The saving is a question about output, not method. **[M]**

**Direct comparisons with no interpolation. [M, pattern X]** Cap and push cells with nearly equal output, same plant, same luck, paired bootstrap on recorded replications.

| Hand off | Cap | Push rate | Throughput ratio, cap over push | Floor WIP ratio | Reading |
| --- | --- | --- | --- | --- | --- |
| Literal | 8 | 0.7273 | 1.0025 (1.0017, 1.0034) | 0.954 (0.948, 0.960) | Cap wins both |
| Literal | 10 | 0.7450 | 1.0070 (1.0061, 1.0078) | 1.003 (0.994, 1.013) | Cap ships more, same WIP |
| Literal | 12 | 0.7619 | 0.9997 (0.9989, 1.0005) | 0.938 (0.925, 0.951) | Same output, cap 6% lower |
| Literal | 13 | 0.7619 | 1.0050 (1.0042, 1.0057) | 1.016 (1.002, 1.030) | Next whole card loses the lead |
| None | 6 | 0.7273 | 1.0084 (1.0075, 1.0094) | 0.968 (0.959, 0.977) | Cap wins both |
| None | 7 | 0.7450 | 0.9995 (0.9986, 1.0004) | 0.906 (0.895, 0.916) | Same output, cap 9% lower |
| None | 10 | 0.7619 | 1.0018 (1.0010, 1.0026) | 0.950 (0.934, 0.966) | Cap wins both |

**Along the whole curve. [M, pattern X]** Push WIP is interpolated between clean push cells at each cap's output, once linearly and once linear in 1 / (0.80 minus rate). The two differ by at most 0.012.

| Output band | Cap over push, literal | Cap over push, none | Reading |
| --- | --- | --- | --- |
| 0.68 to 0.76 | 0.93 to 0.96 (caps 6 to 12) | 0.89 to 0.92 (caps 4 to 10) | Cap ahead by 0.3 to 0.9 jobs |
| 0.62 to 0.63 | 0.99 (cap 5) | 0.89 (cap 3) | Hand off values differ in size |
| 0.42 to 0.53 | 1.02 and 1.01 (caps 3 and 4) | 0.98 (cap 2, output 0.49) | Tie, and literal leans to push |
| Below 0.40, or above 0.766 | No push cell to pair (caps 1, 2 and 13 to 20) | No push cell to pair (caps 1 and 11 to 20) | Cannot say |

**How sure.**
* Direction near capacity is firm: every interval from output 0.62 up lies below 1 under both hand off values, and the separate check simulator agrees (cap 12 literal at 12 cards against push 0.7619 at 12.67, ratio 0.947).
* Size is less firm. Literal's lower ends stay above 0.90, so by the rule's own 10% gap this is not a clear lead. None sits on that line.
* The lead is under one card in absolute terms, so a whole number of cards can erase it (the cap 13 row). Literal and none differ mostly because the same gap sits on a larger base: literal adds 3 rounds of pipeline to both methods.
* The sweeps lack push cells between 0.7652 and 0.80, exactly where the recorded question is hardest. At 0.80 the floor is already growing.

**The lead depends on how regular release is. [X]** The course law is about push with random release, and this plant's push is evenly paced. By hand, with exponential service and random release, floor WIP is n u / (1 minus u) and a cap needs (n minus 1) u / (1 minus u), so the ratio is (n minus 1) / n, which is 0.80 for five stations and 0.67 for three.

| Plant, comparison at equal output | Cap over push, literal | Cap over push, none |
| --- | --- | --- |
| Course plant (5 stations, SCV 0.95), random release, output 0.0388 | 0.80 (13.64 over 17.01) | 0.80 (13.43 over 16.82) |
| Course plant, even release, output 0.0388 | **1.04** (13.64 over 13.10) | **1.04** (13.43 over 12.91) |
| Base plant, even release from a backlog, output 0.76 | 0.94 | 0.92 |
| Base plant, random orders released on arrival, output 0.76 | 0.75 (12 over 15.95, plus or minus 0.02) | 0.73 (10 over 13.67, plus or minus 0.02) |

So on the course's own plant an evenly paced release holds less WIP than the cap at the same output, and that surprised me. Random release loses, as the law says. The gate's bar of 0.70 sits close to the textbook best for three stations, which assumes both random release and exponential service, and this plant has neither. Caveats: the course row rests on one output, interpolated between caps 13 and 14 (cap 14 literal ships 0.6% more at 14 cards, 1.07 times push's WIP). The last row compares different order streams, since the cap has a standing backlog and arrival does not. The base plant has no random rate push cells at all. Random orders say almost nothing at u 1.00: cap 12 against 0.7619 reads 0.938 under both patterns, because a standing backlog cuts the order stream off from release. [M]

## 5. Managerial insights
**Insight 1. Buy a cap for its guard rail, not for its WIP saving. [X]** At equal output a cap saves about 5% to 10% here, under one card. What a cap really changes is what an error costs. Take a 20% error in each setting around output 0.75, literal:

| Error | Output | Floor WIP | Evidence |
| --- | --- | --- | --- |
| Cap 10 to 8 | 0.729, minus 2.8% | 8 | [M] output, [A] WIP |
| Cap 10 to 12 | 0.762, plus 1.5% | 12 | [M] output, [A] WIP |
| Rate 0.745 down 20% | About 0.60, minus 20% | 4.7 | [A] output (A9), [M] WIP |
| Rate 0.745 up 20% | 0.793 at most | Grows about 0.10 jobs a round, 313 on average at 0.889 | [A] (A2), output [M] |

Under none, a 25% error, cap 8 to 6 or 10, moves output minus 2.6% or plus 1.4%. RT5 points the same way: the rate step adds 2.46 times the WIP of the cap step (recomputed as (9.968 minus 5.042) / 2). Most of the push side of this table is arithmetic, and the surprise is only how flat the measured cap side is. So the lesson is about risk. If you know capacity well and release evenly, a steady pace does nearly as well as a cap. If you do not know capacity, an error in cards costs a few percent of output, while an error in rate costs its full size on the low side and an unbounded floor on the high side.

**Insight 2. A cap does not find free capacity. It buys output with floor WIP on a curve you were already on. [M]** The planner who is 20% low ships 0.667 at 5.93 jobs. Cap 10 ships 0.750 at 10 jobs: 12.5% more output, 69% more WIP. That is the recorded 1.69 read correctly, and RT4 recovered only 31% and 63% of the missed capacity. Near capacity each extra 1% of output costs about 12% to 13% more WIP, under either method (rate 0.745 to 0.7619, and cap 10 to 12).

**Insight 3. Caps may pay most where one station clearly constrains the line. [X]** All five clear cells are on one bottleneck lines. At u 0.952 cap 7 gives a saving of 13% to 17% at the same output, against 5% to 10% on the balanced curve. This fits The Goal's drum and rope. It is suggestive only: caps 7 and 12 only, and in cells where the customer's wait can more than double.

**A smaller exploratory note. [X]** Push that replans to its last measured output looks like a one way ratchet. At e plus 10% it ships 0.7516 literal with a 10 round replan, against 0.8000 with no replan, because a line limited by orders can never measure more than orders.

## 6. Proposed recorded tests, not run
Each needs its numbers recorded and approved before any data. Thresholds below are starting suggestions.

Tests 1 and 3 are now drafted in `docs/guard_rail_tests.md`, as Test B and Test A, awaiting Sagar's approval. Tests 2, 4 and 5 remain as proposed here.

1. **Same curve.** Base plant, push rates filling 0.40 to 0.795 and caps 1 to 20, equal output by interpolation stated in advance, both hand off values. Claim: the ratio lies within 0.85 to 1.00 for outputs 0.60 to 0.79.
2. **Release regularity.** Base and course plants, even against random rate push at equal output, against caps. Claim: the cap's lead over random release is at least 15%, and its lead over even release is at most 10%.
3. **Same size error.** A stated reference point for this plant, rate and cap each off by 5%, 10% and 20% in both directions, plus cards rounded to the nearest whole number. This is RT5 with a proper reference.
4. **Bottleneck.** Three stations with one bottleneck against balanced, same u, caps 3 to 15, SCV held by the plan form, customer wait reported at each. Claim: the cap's floor saving at equal output is larger on the unbalanced line.
5. **Replan ratchet and horizon.** Replan to measured output against replan with an allowance to rise, e of 0 and plus 10%. Separately, the u 1.00 cells at horizons 5,000 and 40,000, to separate level from growth.

## 7. Checks and anything that looked wrong
**Recomputed by another route.** Scripts are in the scratchpad, not the repo. They ran on existing cells only, and none of their output is map evidence.
* **Exact Markov chains** with no simulation, built separately from the engine. Cap 10 literal 0.75088 and cap 8 none 0.75324, against recorded 0.75014 and 0.75256. Cap 1 by hand: 1 / 6.75 = 0.14815 and 1 / 3.75 = 0.26667, against recorded 0.14811 and 0.26671. Course closed forms: 16 / 20 x 0.05 = 0.0400 against 0.04016, and 5 x 0.776 / 0.224 = 17.32 against 17.01, with SCV 0.95 rather than 1 explaining the small gap.
* **A separate simulator**, 100 replications: push 0.7619 literal 12.67 (plus or minus 0.31), cap 12 literal output 0.7630. Recorded 12.79 and 0.7617.
* **Little's Law** from the job time fields: 0.7273 x 11.531 = 8.387, recorded 8.386. Bottleneck cell: 0.6977 x 9.874 = 6.889, recorded 6.889. This is a consistency check, not independent proof (A8). **Hand off shift:** Literal should equal none plus 3 rounds of pipeline: 12.795 minus 10.530 = 2.265, against 3 x 0.7619 = 2.286. The caps line up too: output at cap 10 literal is 0.7501, and none at 10 minus 3 x 0.7501 cards interpolates to 0.7506.

**Looked wrong, flagged.**
1. **The recorded seed runs low on CONWIP output.** The exact chains above sit 0.0007 above the recorded values, about 2.2 standard errors, and the same offset appears across caps 3 to 12 since cells share luck. The engine on 8 other widely spaced seeds averages 0.75086 and 0.75326, matching the chains. So this looks like luck on seed 20261110, not a bias. It does not flip a verdict that I can find (RT2 output at e 5% would be about 0.986, still below 1.00), but cap outputs here are about 0.1% low. Push WIP looks a little high on this seed too, which partly offsets it in the curve ratios. I did not measure that offset.
2. **Output above capacity reads 0.7929, not the 0.80 of A1.** The separate simulator gives 0.7924 at horizon 5,000 and 0.7972 at horizon 40,000, so the shortfall shrinks about as 1 over the square root of time. With balanced stations, the second and third stations sit at exactly 100% load and still idle at times. So every u 1.00 number on the balanced plant depends on the horizon, including RT1's 0.938 of ceiling, and A1's 0.80 is not reached in this run.
3. **Push at a rate above orders is not quite release on arrival.** At orders 0.72, rate 0.80 holds 8.02 jobs and arrival holds 7.92, because an order can miss a slot (A5). I excluded these cells from the curve so they would not count against push.
4. **Map intervals assume independence** (section 2). The rule's 0.995 passes the bottleneck cells by small margins, with literal lower ends of 0.9957 to 0.9960.

**What the data cannot answer.** The curve between output 0.7652 and 0.80. Random release on the base plant. Caps other than 7 and 12 on other lines and in E2b. The curve on any line but the base plant and, at one point, the course plant. Random orders on any map cell. Any level at u 1.00 or above, where only growth rates mean anything.
