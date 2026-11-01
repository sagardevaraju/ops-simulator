# Gate Report

**Status: APPROVED by Sagar on 2026-10-31, gate files sha256 a7fb2eb96d14fb54**

This is item 7 of the design, first part only: the recorded tests of the claim. They are written and committed before any reporting sweep runs. The results, the final claim and the checklist in "Gate outputs required before Stage 3" come after the sweeps. At approval, no test below has been run on the plant. Only mechanics and model checks have been run.

## How to approve

1. **The only place to edit numbers and cells is `probe/recorded_tests.json`.** The code reads nothing else. The tables of numbers, caps and cells, and the numbers marked in sentences, are generated from the file, and a check keeps them equal to it. Other sentences are not generated, and many argue from the proposed numbers, so a changed number can make one false. After any change run `python3 probe/gate_sweeps.py --numbers --write`. The next step then refuses until the report has been reread and reworded and `python3 probe/gate_sweeps.py --numbers --reworded` has recorded that. The code cannot judge the rereading, only that it was declared. If you change a number, ask me and I will do this part. A file with values that make no sense, such as a capture error with no cap behind it, is refused when it loads.
2. Run `python3 probe/gate_sweeps.py --approval-line`. It prints one line with today's date and a hash of the report body, `probe/recorded_tests.json` and the five code files in `CODE_FILES` in `probe/gate_sweeps.py`. It refuses if the report's numbers are stale or its sentences have not been reread for changed numbers. Paste the line in place of the status line above, and commit it.
3. Reporting mode checks with git that the committed report holds that line, that the committed copies of those files have that hash, and that none has an uncommitted change. If any check fails it refuses. A deleted draft marker does not approve anything. After the commit, any change to the numbers, the code or the report above the results section voids the approval, so a committed edit that makes go easier cannot run as approved. Each result file records the commit and the hash it ran under. A claim chosen after looking at data needs its own test recorded first.

Until then, reporting mode refuses to run. Exploration refuses the `recorded_tests` sweep and any cell whose settings match a recorded cell, whatever its horizon or hand off. Smoke runs print no numbers and cannot write a file for those cells. `probe/gate_model.py --settings` refuses them too.

<!-- prose written for numbers sha256 17351024997b1c94 -->

## The question

From the design: near 100% load with misjudged capacity, how many cards above the tightest workable cap recover most of the output, and how much floor WIP saving remains compared with a wrong release rate?

**Proposed claim to test, in plain words.** Take a plant whose orders equal its true capacity, where the planner believes capacity is <!--n:errors-->5%, 10% and 20%<!--/n--> lower than it is, one error at a time. Push releases at the planner's figure. A cap sized from that same figure, with <!--n:K-->4<!--/n--> cards of headroom, ships at least as much as push and holds floor WIP at <!--n:ratio_pct-->70%<!--/n--> of push or less (RT1 and RT2). At orders of <!--n:stable-->90% and 95%<!--/n--> of capacity, with a planner who is right, the same kind of cap does not create a growing backlog (RT1).

What the saving is and is not. A larger error lowers the push rate, because push releases at the planner's figure. A slower push line holds less floor WIP. So the saving comes from push running close to capacity, and not from the misjudgment itself. A larger error shrinks it. The tests ask whether a cap beats push at a rate close to capacity. They do not show that a planner's error is what hurts.

Three more sentences can each be kept or dropped on their own, and none of them is part of go:

* **RT3:** at orders of <!--n:stable-->90% and 95%<!--/n--> of capacity, a cap of that size makes the customer wait at least <!--n:customer_pct-->10%<!--/n--> longer than release on arrival. This stands alone. It is not tied to the saving, which is measured at another load against another baseline.
* **RT4:** where the planner's figure is <!--n:errors_capture-->10% and 20%<!--/n--> too low, the cap recovers at least <!--n:capture_pct-->75%<!--/n--> of the capacity the planner missed. The cap is sized from the planner's own figure, so any output above push's rate is capacity the planner did not know about.
* **RT5:** the course's robustness law on this plant. It is reported as a number and does not decide a sentence.

A cap cannot create capacity, and it moves the queue off the floor. Those are arithmetic, so they are taught and not tested.

## Words used

* **The plant:** three stations, one success needed per job, success chance 0.80 per round. True capacity is 0.80 jobs per round at every station and the SCV (squared coefficient of variation) of a job's service time is 0.20. It is the same in every cell. Only the planner's numbers change with the error e, so SCV stays 0.20. (Scaling the success chance instead moves SCV to 0.16, 0.12 and 0.04, which mixes capacity with variability. Choice 12.)
* **Planner's error e and planner's figure:** the planner believes capacity per station is 0.80 divided by (1 + e). A positive e means too low.
* **u:** orders per round divided by 0.80, true capacity.
* **Ceiling output:** the smaller of the order rate and true capacity. No method can exceed it.
* **Hand off:** the rule for when a finished job can start at the next station. It changes output, so every test runs under both values and the claim cannot depend on one. **Literal** is the slides' sequence: Stations 3, 2, then 1 each finish, start and pass on a job in turn, and release comes after Station 1. A job passed on has missed that round's start, so it waits one round at every station. **None** is a best case reference: all stations finish, all pass on, release happens, and then all start. It removes both things that slow literal down, the turn order and a station starting before it frees its card, so it also reorders the slides' numbered steps. In plain terms, literal is a class passing cards in turn, and none is a line where work is ready the moment it arrives. With capacity 1 and no randomness, a CONWIP loop of W cards ships W / 6 a round under literal and W / 3 under none, up to 1 a round (A6).
* **Raw time:** the time one job takes from release to ship with the line otherwise empty. With capacity p per station, 3 / p + 3 rounds under the literal hand off and 3 / p under none. Both are measured in `test_raw_time_with_random_service_matches_the_hand_derivation`.
* **Same wrong figure for both methods.** Push at plan releases at the planner's figure. The cap is sized from the planner's figure too: **W0** is the order rate times the raw time the planner computes from that figure, rounded up to a whole card. The **headroom cap** is W0 plus K cards. Where the planner is right (the stable cells) W0 comes from true capacity. Neither method sees true capacity.

<!-- derived:start -->
| Cell | Order rate | W0 literal | W0 none | Headroom cap literal | Headroom cap none |
| --- | --- | --- | --- | --- | --- |
| u 0.90, planner right | 0.72 | 5 | 3 | 9 | 7 |
| u 0.95, planner right | 0.76 | 6 | 3 | 10 | 7 |
| u 1.00, e 5% | 0.80 | 6 | 4 | 10 | 8 |
| u 1.00, e 10% | 0.80 | 6 | 4 | 10 | 8 |
| u 1.00, e 20% | 0.80 | 6 | 4 | 10 | 8 |

| Hand off | Cap | Push floor WIP needed | Push floor time needed, e 5% | Push floor time needed, e 10% | Push floor time needed, e 20% | Raw time at true capacity |
| --- | --- | --- | --- | --- | --- | --- |
| Literal | 10 | 14.3 jobs | 18.8 rounds | 19.6 rounds | 21.4 rounds | 6.75 |
| None | 8 | 11.4 jobs | 15.0 rounds | 15.7 rounds | 17.1 rounds | 3.75 |
<!-- derived:end -->

The second table is what RT2 asks of push, explained under RT2 below.

By hand, u 1.00 with e 20%: figure 0.667, raw time 4.5 (none) or 7.5 (literal), times 0.8 gives 3.6 and 6.0, so W0 is 4 and 6. With the true plant the none value would be exactly 3.00.

* **Push at plan:** fixed rate release at the planner's figure, even pacing, releasing only when an order waits.
* **Cap binds:** orders were held outside the line in at least half of the measured rounds. A cap that never holds an order back is release on arrival.

## Numbers in force

Horizon, warm up, replications and the seed are listed here. Report mode refuses any other seed. Orders are steady, and release pacing is even. Methods meet the same machine luck at each station and round.

<!-- numbers:start -->
| Name in recorded_tests.json | Value |
| --- | --- |
| seed | 20261110 |
| replications | 200 |
| rerun_replications | 800 |
| horizon | 5000 |
| warmup | 1000 |
| bootstrap_resamples | 2000 |
| bootstrap_seed | 20261110 |
| thresholds.K | 4 |
| thresholds.OUTPUT_FRACTION | 0.9 |
| thresholds.BACKLOG_GROWTH_MAX | 0.005 |
| thresholds.WIP_RATIO_MAX | 0.7 |
| thresholds.OUTPUT_MATCH_MIN | 1.0 |
| thresholds.BINDING_MIN | 0.5 |
| thresholds.CUSTOMER_RATIO_MIN | 1.1 |
| thresholds.CAPTURE_MIN | 0.75 |
| thresholds.BASELINE_GAP_MIN | 0.1 |
| cells.patterns | steady, random |
| cells.decides | steady |
| cells.orders_stable | 0.9, 0.95 |
| cells.orders_standing | 1.0 |
| cells.errors_low_plan | 0.05, 0.1, 0.2 |
| cells.errors_capture | 0.1, 0.2 |
| cells.error_boundary | 0.0 |
| cells.errors_high_plan | minus 0.05, minus 0.1, minus 0.2 |
| cells.cap_curve_max | 20 |
| cells.analytic_caps | 7, 10 |
| cells.course_rate | 0.776 |
| cells.course_error | 0.2 |
<!-- numbers:end -->

## Setting common to all tests

* Every test runs under both hand off values, literal and none.
* Metrics are those in the design, measured from job timestamps: throughput, floor WIP, floor cycle time, customer wait, outside backlog and its growth. Floor WIP and backlog average the rounds after the warm up. Cycle time and wait average the jobs that ship after the warm up. Growth runs from the end of the warm up to the last round. The checks in `probe/test_gate_model.py` recompute every one of these from an independent job by job simulation and require exact agreement.
* **One ratio method.** A ratio is the mean over replications of the numerator divided by the mean of the denominator. Its 95% interval resamples replication numbers <!--n:resamples-->2,000<!--/n--> times, the same numbers for numerator and denominator since methods share luck, and takes the 2.5th and 97.5th percentiles. A plain mean has mean plus or minus 1.96 standard errors.
* A threshold counts as met only when the whole interval lies on the supporting side of it.
* The model checks must all pass first (`python3 probe/test_gate_model.py`). If one fails, no result from the sweeps is used.

## Cells that carry the claim

<!-- cells:start -->
| Group | u | e | Release rate over true capacity | Cells | Used by |
| --- | --- | --- | --- | --- | --- |
| Stable | 0.90 and 0.95 | none, the planner is right | not used | CONWIP caps 1 to 20, release on arrival | RT1, RT3 |
| Standing backlog | 1.00 | 5%, 10%, 20% too low | 0.952, 0.909, 0.833 | The same caps and arrival, push at plan, push at 0.9 times plan | RT1, RT2, RT4, RT6 |
| Course framing | 1.00 | not used | 0.621, 0.776, 0.931 | Push at those rates, CONWIP at the cap and one step above | RT5 |
| Boundary | 1.00 | 0 | 1.000 | Push at plan, which equals release on arrival | Reported |
| Misjudged high | 1.053, 1.111, 1.250 | 5%, 10%, 20% too high | Above 1 | Push at plan, arrival, CONWIP with 7 and 10 cards | Analytic, see A2 |
<!-- cells:end -->

* **A wrong rate has to bind.** At e = 0 push at plan releases on the very round an order arrives, so it is release on arrival (`test_push_at_the_order_rate_with_even_pacing_is_release_on_arrival`). In every decisive push cell the planner's figure is below the order rate, so the rate decides how fast work enters. `test_every_decisive_push_cell_differs_from_release_on_arrival_by_mechanics` proves from release counts alone that each such cell releases fewer jobs than arrival.
* **Near 100% load, not past it.** Above capacity the floor grows by subtraction, so those cells are analytic.
* **The CONWIP and arrival cells carry no error.** Their caps depend on e only through the planner's figure, and the caps happen to be equal across the errors at the proposed numbers, so one record serves them all.
* `recorded_tests` in `probe/gate_sweeps.py` builds these cells. Steady orders decide. Random orders are reported as a sensitivity and do not decide.

## Recorded tests

| ID | Class | Comparison | Metric | Cells | Counts as support when |
| --- | --- | --- | --- | --- | --- |
| RT1 | Empirical | CONWIP at the headroom cap against the ceiling | Throughput over ceiling output. Outside backlog growth where orders are below capacity. Held fraction is reported in every cell | The stable cells, and u 1.00 at each error | Lower end of the output interval at least <!--n:output_pct-->90%<!--/n--> of ceiling in every cell. In the stable cells the upper end of backlog growth is also at most <!--n:growth-->0.005<!--/n--> jobs per round |
| RT2 | Empirical | CONWIP at the headroom cap against push at plan | (a) ratio of mean floor WIP, CONWIP over push. (b) ratio of throughput, CONWIP over push | u 1.00 at each error, counted only where the cap binds | In the same cell: (a) upper end at most <!--n:ratio-->0.70<!--/n--> and (b) lower end at least <!--n:match-->1.00<!--/n-->. Both are part of go |
| RT3 | Empirical size, analytic sign (A5) | CONWIP at the headroom cap against release on arrival | Ratio of customer wait | The stable cells, counted only where RT1's growth bound holds | Lower end at least <!--n:customer-->1.10<!--/n-->. Sub claim |
| RT4 | Empirical | CONWIP at the headroom cap against push at plan | Share of the missed capacity recovered: (CONWIP output minus push output) over (ceiling minus push output) | u 1.00, e <!--n:errors_capture-->10% and 20%<!--/n--> | Lower end at least <!--n:capture-->0.75<!--/n--> in every cell. Sub claim |
| RT5 | Reported | A rate 20% above the course's best against the cap one step above the headroom cap | Extra floor WIP from the rate step over extra floor WIP from the cap step, also per percent of change | u 1.00, course framing | No threshold, no verdict. Reported with its interval |
| RT6 | Housekeeping | Push at plan against release on arrival | Ratio of mean floor WIP. Floor WIP growth of both is reported | u 1.00 at each error | The whole interval is at least <!--n:gap_pct-->10%<!--/n--> away from 1. If not, the two baselines are merged. No effect on go |

Notes on each test:

* **RT1** answers "how many cards". K = <!--n:K-->4<!--/n--> is the proposed number. The sweep also reports the smallest cap that passes RT1's own conditions in each cell, and its distance above W0 both from true capacity and from the planner's figure. That is the direct answer, and it is not a pass condition. Where a backlog bound exists, the smallest cap must satisfy it too.
  * **In the stable cells the growth bound decides, not the <!--n:output_pct-->90%<!--/n-->.** Growth is orders minus output, so the bound of <!--n:growth-->0.005<!--/n--> asks for output of about <!--n:growth_pct-->99.3%<!--/n--> of the ceiling. At u 1.00 no cap can hold the backlog, because orders equal capacity. There RT1 checks output only, and growth is reported.
  * **A cap that does nothing passes the stable half.** A cap that never holds an order back is release on arrival, which has no outside backlog at all. So this half says only that the cap does no harm, and not that it controls anything. The held fraction, the share of measured rounds with an order held outside, is reported in every RT1 cell so the reader can see which case it was.
* **RT2** answers "how much saving", with output held comparable. The course law says "for a given level of throughput" (Week 06, slide 47). Without that, a cap that ships less than push can hold less WIP and still pass. So (b) requires the cap to ship at least what push ships, and (a) and (b) must hold in the same cell. Push floor WIP rises steeply with its release rate near capacity, so even a small output shortfall could pay for much of a 30% saving. That is why (b) is 1.00 and not 0.98 (Choice 4).
  * **What RT2 really asks.** With a backlog, CONWIP floor WIP equals the cap exactly (`test_with_a_backlog_the_conwip_floor_wip_is_the_cap`). So (a) is a question about push alone: does push hold at least cap / <!--n:ratio-->0.70<!--/n--> jobs on the floor? By Little's Law and A9 (push ships at its release rate), that is also a floor time. The second table under "Words used" gives what the test requires, derived by arithmetic. Those are requirements, not results.
  * It counts a cell only where the cap binds. A cap that never binds is release on arrival (A10), so its ratio against push is arithmetic. If no cell counts, RT2 is not met. The hardest cell is expected to be e <!--n:largest_error-->20%<!--/n-->, where push runs furthest below capacity and has the least floor WIP to save. Dropping it would make RT2 easier and narrower. The customer wait against push at plan is reported inside each RT2 cell. It is not tested, and it depends on the horizon where a backlog grows.
* **RT3** replaces an earlier sentence that joined a saving at one load against one baseline to a wait at another load against another. It now says only what is tested: stable cells, against release on arrival. The sign is analytic, so the test is about size. A stable cell whose backlog is growing does not count, because its wait depends on the horizon.
* **RT4** tests "a cap finds capacity the planner did not know". Push at plan ships at the planner's figure by arithmetic (A9), so only the CONWIP side is empirical. Its threshold had to rise from 0.50. All the standing backlog cells read one CONWIP record, so RT2 already forces the cap to ship <!--n:go_output-->0.762<!--/n-->, given A9, and that alone recovers <!--n:capture_shares-->47.6% and 71.4%<!--/n--> of the gap at e <!--n:errors_capture-->10% and 20%<!--/n-->. At <!--n:capture-->0.75<!--/n--> the sentence <!--n:capture_live-->can<!--/n--> still fail under a go (`test_rt4_can_still_fail_when_go_holds`). In effect RT4 asks one thing: does the cap ship at least <!--n:capture_output-->0.782<!--/n-->, which is <!--n:capture_output_pct-->97.7%<!--/n--> of capacity? The smallest error in RT4 sets that number, so the other cell cannot fail once it passes.
* **RT5** is the course's robustness law (slide 49) on this plant. Reported, not decisive, for three reasons. The course's best rate of 0.776 is the best for the course's own five station plant and not for this one. Rounding makes the cap step <!--n:rt5_steps-->20% (literal, 10 to 12) and 25% (none, 8 to 10)<!--/n-->, against a 20% rate step. The cap step <!--n:rt5_compare-->is never smaller than<!--/n--> the rate step, and the ratio per percent of change is also reported to correct for the difference. And near capacity any rate step adds a lot of WIP. If the reported ratio is large it illustrates the law, and if it is small the law does not show here. Either way no sentence of the claim rests on it.
* **RT6** is the design's own requirement that the first two baselines differ at the decision game's load, or be merged. At u 1.00 release on arrival has no steady floor level (orders equal capacity), so the growth of both floors is reported next to the ratio.

## What go really asks

The exact rule is under "What counts as go and no go", and the code computes that rule. This section does not replace it. It shows what the rule comes to, by arithmetic on the numbers in force, so you can see what you are approving. Three things are assumed: push ships at its release rate (A9), an order waits in every round at u 1.00 so that CONWIP floor WIP equals the cap, and the cap is the same at every error. None has been measured. Each condition below must hold with the whole interval on the supporting side, under both hand off values, on complete records.

1. **The growth bound holds in the stable cells.** The cap must not create a growing backlog at <!--n:stable-->90% and 95%<!--/n--> of capacity. A cap that never binds meets this (see RT1).
2. **The cap ships at least <!--n:go_output-->0.762<!--/n--> jobs a round at u 1.00,** which is <!--n:go_output_pct-->95.2%<!--/n--> of capacity. One CONWIP record serves every error, and it must match the fastest push, at e <!--n:smallest_error-->5%<!--/n-->. RT1's <!--n:output_pct-->90%<!--/n--> is lower than this, so under these assumptions it does not decide go. It stays because it defines "most of the output" for the direct answer, the smallest cap that works.
3. **Push holds at least cap / <!--n:ratio-->0.70<!--/n--> jobs on the floor at every error.** Strictly the test is measured CONWIP floor WIP / <!--n:ratio-->0.70<!--/n-->, which is the cap only when an order always waits. Push floor WIP should rise with its rate, so the slowest push, at e <!--n:largest_error-->20%<!--/n-->, is expected to be the hardest. That is reasoning.

The cap must also hold orders back in at least <!--n:binding-->0.50<!--/n--> of rounds at u 1.00, or RT2 has no counted cell and go fails. Because one record serves every error, those cells count together or not at all. If the caps ever differed across errors, a cell could drop out alone, and this section would need rewriting.

## Analytic results, listed so they are not counted

| ID | Statement | Why it is arithmetic |
| --- | --- | --- |
| A1 | Output of every method is at most the smaller of order rate and true capacity | Nothing ships faster than the bottleneck or than orders arrive |
| A2 | Where orders exceed true capacity, open orders grow at order rate minus output, and the floor WIP of a push release above capacity grows at release rate minus capacity. Any saving from a cap there is that difference times time | Subtraction of rates. Covers the misjudged high cells and any rate above capacity. The verdict code compares measured growth with orders minus capacity as a model check, not as evidence |
| A3 | Rate times raw loop time is a floor on the cap. W0 is that floor | Little's Law with no variability |
| A4 | A cap does not create capacity, and it moves the queue off the floor | Follows from the release rules |
| A5 | Release on arrival has the shortest customer wait of any method, job by job, with the same luck. A cap can only match it or lose to it. Fixed rate push can lose too, since an order can miss a slot | A job released earlier cannot ship later in a first in first out line (`test_release_on_arrival_never_ships_a_job_later_than_another_rule_with_the_same_luck`, `test_a_fixed_rate_above_the_order_rate_can_release_an_order_later_than_arrival`). Only the size of the difference is empirical |
| A6 | With capacity 1 and no randomness, CONWIP output is W over 6 literal and W over 3 none, and kanban runs at half speed literal and full speed none | Hand traces in `probe/slide_rules.py` and `probe/hand_off.py` |
| A7 | The course's robustness numbers: a cap of 16, a rate of 0.776, their profits in the design's table, and the +20% push row at 0.9312 | The model should reproduce these. This checks the model and is not evidence for the claim. The tests are named in `probe/test_gate_model.py` under "The course's closed forms" |
| A8 | Floor cycle time equals floor WIP divided by throughput | Little's Law. Not independent evidence, so floor cycle time is not tested separately |
| A9 | Push at plan ships at its release rate whenever orders wait and the line is stable | Output equals input in a stable line |
| A10 | A cap that never holds an order back behaves exactly as release on arrival | The release rules are the same |

## What counts as go and no go

* **Go:** RT1 and RT2 are both met in every cell they count, under both hand off values, with steady orders. The cell list is complete, the records are from the recorded seed, horizon and warm up, and Sagar agrees. The claim is then written with its conditions: the cells and hand off values where the tests held, the numbers in force, and the order pattern. A missing cell fails its test and fails go.
* **Sub claims:** RT3 and RT4 each decide one sentence. If one fails, only its sentence is dropped. RT5 is reported and decides nothing. RT6 only decides whether the baselines are merged.
* **No go:** RT1 or RT2 fails in any cell it counts, under either hand off value. The single claim is dropped and the project takes the mapping path in the design. The results section then records the mapping path's own outputs: the plants and metrics in the map, what counts as a clear region for each method, and at least one managerial insight it supports. The map draws on the E1, E2b, steady SCV E2b, E3 and other lines sweeps. Interface work starts once those outputs are recorded, with the decision game, hand play and multiplayer unchanged.
* **No go for lack of evidence:** support found only in analytic cells, or only for one hand off value, or only under random orders, is not support. RT2 with no counted cell is not met. A claim that holds under just one hand off value can be raised as a new claim, with its own recorded test, before further sweeps. It cannot be accepted from the same data.
* **Straddling a threshold.** The verdict marks every test that has a counted cell whose interval crosses a threshold. That covers the output fraction and the growth bound in RT1, the WIP ratio and the output match in RT2, the ratio in RT3, the share in RT4 and the gap in RT6. A straddling test is not met. It may be rerun once.
* **The one rerun.** It names the test, runs only that test's cells with <!--n:rerun-->800<!--/n--> replications and the same seed (`python3 probe/gate_sweeps.py --rerun RT2 --reps N`, where N is that count), and is declared before its result is seen. The command refuses unless the first result shows that test straddling. It writes its own file and never overwrites the first result. If the rerun still crosses, the test counts as not met. No other rerun is allowed.
* **No changes after the sweeps start.** The numbers, the cells, the gate code and the report above the results section are fixed once Sagar approves.

## How the verdicts are computed

`verdicts()` in `probe/gate_sweeps.py` reads the records of the `recorded_tests` sweep. It computes W0 and the headroom caps, the smallest cap that passes RT1, every test with its interval, whether the cap binds, the straddle flags, the analytic growth comparison and the go rule. It first checks the records: the recorded seed, horizon and warm up, one replication count, and the full cell list. Report mode stores the result in `probe/results/gate_model.json`. `probe/test_gate_model.py` runs it on made up records only. In those it checks that each test passes in a world built to pass, fails when one thing is broken, and that missing cells, a growing backlog, a cap that does not bind, a straddling interval and a cap that ships less than push are handled as described. No real result has been computed.

## Choices for Sagar before approving

The numbers below are in `probe/recorded_tests.json`. Where a direction is given, "easier" means easier for the claim to pass.

1. **K = <!--n:K-->4<!--/n--> headroom cards.** A larger K is easier for RT1, because more cards ship more, and harder for RT2, because each added card raises the floor WIP push must hold by <!--n:cards_wip-->1.43<!--/n--> jobs (1 / <!--n:ratio-->0.70<!--/n-->), and it also makes the output match easier. A smaller K does the reverse.
2. **<!--n:output_pct-->90%<!--/n--> of ceiling and a backlog growth bound of <!--n:growth-->0.005<!--/n--> jobs per round.** In the stable cells the bound decides, and it asks for about <!--n:growth_pct-->99.3%<!--/n--> of ceiling. Under the assumptions in "What go really asks", the <!--n:output_pct-->90%<!--/n--> does not decide go and only sets the direct answer on how many cards. A looser bound lets a queue grow unseen. A tighter one may be unreachable through noise.
3. **A <!--n:saving_pct-->30%<!--/n--> floor WIP saving as worth having** (<!--n:ratio-->0.70<!--/n--> in RT2). This is a judgment about size, not a fact.
4. **Output match <!--n:match-->1.00<!--/n--> in RT2.** The cap must ship at least what push ships. I chose 1.00 over a looser 0.98 because near capacity a 2% shortfall can buy a large part of the saving. A looser value is weaker and easier.
5. **Binding <!--n:binding-->0.50<!--/n-->.** A cap that holds an order back in under half the rounds is not counted in RT2.
6. **Customer ratio <!--n:customer-->1.10<!--/n--> in RT3, now a stable cell sentence on its own.** I dropped the link to the saving because the two are measured at different loads against different baselines. If you want the link, it needs one cell and one baseline, for example the customer wait against push at plan in the RT2 cells, which is reported now and would then have a threshold.
7. **Capture share <!--n:capture-->0.75<!--/n--> in RT4, raised from 0.50.** Under 0.50 the sentence could barely fail once go held. This raises the bar on a sub claim only, and go does not change. Three quarters of the missed capacity is a judgment, and no result informed it. If you change it, the report's RT4 note must be reworded, as step 1 of "How to approve" requires.
8. **Gap <!--n:gap-->0.10<!--/n--> in RT6.** Push at plan counts as different from release on arrival if the whole interval is at least <!--n:gap_pct-->10%<!--/n--> away from 1.
9. **RT5 reported, not decisive.** The threshold of 3 is gone, and so is the sentence "a wrong rate costs far more than a wrong cap" as a claim. You can ask for it back with a stated same size comparison and a rate reference chosen for this plant.
10. **The planner's figure sizes the cap.** This is a decision about the lesson. The alternative, sizing from true capacity, gives the cap information the push method lacks. I chose equal information. Extra cards this costs under the none hand off: <!--n:extra_cards-->1<!--/n-->.
11. **The claim's wording.** The saving is stated as push running close to capacity, not as the misjudgment. If you want the lesson to say that the misjudgment itself hurts, it needs a different test, because here a larger error makes push slower and lowers its floor WIP.
12. **Moving the plan, not the plant.** The recorded tests change the planner's figure and hold the plant at 0.80, so SCV stays 0.20. The design's E2b form scales the success chance and still runs as its own sweep. Your call is whether the decision game's hidden capacity should follow the design's form or this one.
13. **The cells.** Orders at <!--n:orders_all-->0.90, 0.95 and 1.00<!--/n--> of true capacity, and errors of <!--n:errors-->5%, 10% and 20%<!--/n-->. RT2 must hold at every error, and the <!--n:largest_error-->20%<!--/n--> cell is expected to be the hardest. Dropping it makes the claim easier and narrower.
14. **Reading of "wrong release rate".** Decisive push rates are below true capacity, since a rate above it floods the floor by subtraction (A2) and so is analytic. No decisive cell above capacity is offered. A decisive cell just under capacity, say at 0.98, is possible if you ask before approval.
15. **Steady orders decide, random orders only inform.** The base plant in the design uses steady orders and its service is fairly regular (SCV 0.20), so push may look better here than on a more variable plant.
16. **Both hand off values are required.** It is strict, and it keeps the claim from depending on the turn order.
17. **Horizon <!--n:horizon-->5,000<!--/n--> rounds, warm up <!--n:warmup-->1,000<!--/n-->, <!--n:reps-->200<!--/n--> replications, seed <!--n:seed-->20261110<!--/n-->.** Customer wait in a growing queue depends on the horizon, so the horizon is part of the claim. Report mode refuses any other seed, and any other horizon or warm up shows up as a failed record check.
18. **The rerun rule.** One rerun, for one named test, <!--n:rerun-->800<!--/n--> replications, same seed, only if the first result shows that test straddling, and never overwriting the first result.
19. **Exploration is blocked for any cell that matches a recorded cell** until you approve. That includes the CONWIP cells of E1, E3 and the no outage controls of E5. Those sweeps can be explored after approval.

## Changes from the third draft

* The report now says what go really asks. RT4's threshold rose so the sentence can still fail under a go.
* The stable half now says the cap does not create a growing backlog, and RT1 reports the held fraction.
* The approval hash covers the code and the report body as well as the numbers, and each result file records its commit.
* The hand derived checks run on their own fixed numbers, so your choices in the file cannot break them. Numbers in sentences are generated from the file.
* Hand off is defined. Release settings can no longer hide a recorded cell from the guard.

## Changes from the second draft

* RT2 holds output comparable and says so, and the push floor WIP and time it needs are derived by arithmetic.
* The cap is sized from the planner's figure, the same one push uses.
* Numbers and cells live in one file, which the code reads, and a check keeps the report's table equal to it.
* RT3 no longer joins two loads and two baselines. RT4 is live in both cells. RT5 is reported only.
* The claim's wording now matches what is tested. The growth bound's real size is stated.
* Missing cells fail the verdict. The straddle flag covers every threshold. The approval check uses git and fails closed.
* The seed, horizon, warm up and rerun rule are fixed and enforced. The guards also cover `--settings` and smoke runs that write a file.

<!-- results:start -->

## Results

**Verdict: no go by the recorded rule.** The single claim is dropped, and the project takes the mapping path. The run is commit 1d0289c, approval hash a7fb2eb96d14fb54, seed 20261110, 200 replications, with complete records. The full output is `probe/results/gate_model.json`.

Sagar gave the go to build on 2026-10-31 before seeing these results. A no go does not stop the project, so building continues on the mapping path.

Steady orders, literal hand off with a cap of 10 at u 1.00, then hand off none with a cap of 8. Figures are estimates. Every interval is wholly on the side shown, apart from RT3.

| Test | Cell | Literal | None | Needed | Result |
| --- | --- | --- | --- | --- | --- |
| RT1 output share | u 0.90 | 1.000 | 1.000 | At least 0.90 | Met |
| RT1 backlog growth per round | u 0.95 | 0.0101 | 0.0156 | At most 0.005 | **Not met** |
| RT1 output share | u 1.00, each error | 0.938 | 0.941 | At least 0.90 | Met |
| RT2 floor WIP, cap over push | e 5% | 0.782 | 0.760 | At most 0.70 | **Not met** |
| RT2 floor WIP, cap over push | e 10% | 1.192 | 1.291 | At most 0.70 | **Not met** |
| RT2 floor WIP, cap over push | e 20% | 1.687 | 2.036 | At most 0.70 | **Not met** |
| RT2 output, cap over push | e 5% | 0.985 | 0.988 | At least 1.00 | **Not met** |
| RT2 output, cap over push | e 10% | 1.031 | 1.035 | At least 1.00 | Met |
| RT2 output, cap over push | e 20% | 1.125 | 1.129 | At least 1.00 | Met |
| RT3 customer wait, cap over arrival | u 0.90 | 1.091 | 1.093 | At least 1.10 | Straddles, so not met. The one rerun was not used |
| RT4 missed capacity recovered | e 10% | 0.314 | 0.347 | At least 0.75 | **Not met** |
| RT4 missed capacity recovered | e 20% | 0.626 | 0.644 | At least 0.75 | **Not met** |
| RT6 baselines differ | Each error | 0.24, 0.16, 0.11 | 0.21, 0.12, 0.08 | Outside 0.90 to 1.10 | Met, baselines stay separate |

RT5, reported only: the rate step adds 2.46 times the floor WIP of the cap step, literal, for a 20% change in each.

**Checks on the result.** A separate small simulation, written without the gate code, gave cap throughput 0.751 literal at cap 10 and 0.754 under none at cap 8, against 0.750 and 0.753 recorded. Little's Law holds on the recorded push figures: 0.727 x 11.53 = 8.39. The WIP ratios equal 10 over 12.79, 8.39 and 5.93.

## Mapping path outputs

Recorded on 2026-10-31. The full record, with its numbers, checks and limits, is `docs/mapping_outputs.md`.

* **Plants and metrics:** 95 plant cells from E1, E2b, steady SCV E2b and other lines, with E3 for the cap curve. Metrics are throughput, floor WIP, customer wait, backlog growth, floor growth and held fraction.
* **Clear region:** a setting beats another only with both hand off values and steady orders, using the less favorable end of each interval. It either holds output, with the throughput ratio at least 0.995, and holds at most 0.90 of the WIP, or ships more, at least 1.005, with no more WIP. This rule was written after seeing the data.
* **Applied:** 5 cells are CONWIP clear, none are push clear, and 90 have no clear winner.
* **Managerial insight, chosen by Sagar as the game's lesson:** buy a cap for its guard rail, not its WIP saving. Near output 0.75, literal, a 20% error in cards moves output by minus 2.8% or plus 1.5%. A 20% error in rate costs 20% of output when low and a growing floor when high.

This insight is exploratory, since it was found after looking at this data, and much of the push side is arithmetic. It needs its own recorded test before the deck can state it as a tested claim.
