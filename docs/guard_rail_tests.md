# Guard Rail Tests

**Status: DRAFT, awaiting Sagar's approval**

These are two new recorded tests for the lesson "buy a cap for its guard rail, not its WIP saving". The gate report's rule says a claim chosen after looking at data needs its own test recorded first, and this lesson was found after looking at the data. No cell here has run, and no result is known. Nobody has estimated one.

<!-- prose written for numbers sha256 f30bac8668794850 -->

## How to approve

1. Read this file and make the choices at the end. The only place to edit a number or a cell is `probe/guard_rail_tests.json`.
2. If a number changes, run `python3 probe/guard_rail_sweeps.py --numbers --write`, reread the sentences, then run `python3 probe/guard_rail_sweeps.py --numbers --reworded`. If you change a number, ask me and I will do this part.
3. Run `python3 probe/guard_rail_sweeps.py --approval-line`. Paste the printed line over the status line above, and commit it.

Report mode then checks with git that the committed doc holds that line, that the committed doc body, numbers, `probe/guard_rail_sweeps.py`, `probe/test_guard_rail.py` and `probe/gate_model.py` have that hash, and that none has an uncommitted change. Any later change voids the approval. Until then report mode refuses, there is no exploration mode, and a smoke run uses a throwaway seed, prints only cell names and writes no file.

## The idea, first as a picture

Think of a mountain road with a sheer drop on one side. A guard rail does not make you drive faster. It changes what a mistake costs. Drift a little and you scrape the rail and lose a little speed. With no rail, a small drift can send you over the edge.

A card cap is the rail. Set too few cards and output sags a little. Set too many and you hold exactly that many extra jobs. A release rate has no rail. Set it low and you lose that share of output. Set it high and the floor climbs, and past capacity it never stops climbing.

The same picture says what a cap is not. A rail is not a shortcut. Both methods drive the same road, so at the same output they should hold about the same number of jobs.

So there are two tests, one for each half of the lesson:

* **Test A, the guard rail:** an error in cards costs less output and adds less floor WIP than an error of the same size in rate.
* **Test B, not a WIP saving:** at equal output, a cap and an evenly paced push hold about the same floor WIP.

## What is already known, stated plainly

These tests were written after looking at the gate's data (seed 20261110, commit 1d0289c). The thresholds lean on that data. Each test is expected to pass, and a reader should weigh it that way. What a pass adds is a fresh seed, cells the gate never ran, and a statement fixed in advance that the deck can cite. It is not a surprise. A failure would be the surprise, and it would point to luck in the earlier seed, a bug, or a pattern that was never real.

Known from the gate's cells, at orders of 0.80:

| Known figure | Literal | None |
| --- | --- | --- |
| Output at the reference cap | Cap 10 ships 0.7501 | Cap 7 ships 0.7446 |
| Output one card down | Cap 9 ships 0.7414, 1.2% less | Cap 6 ships 0.7334, 1.5% less |
| Output two cards down | Cap 8 ships 0.7291, 2.8% less | Not used |
| Share of a same size rate loss | 0.12 and 0.14 | 0.11 |
| Push floor WIP at rate 0.745 and 0.7619 | 9.97 and 12.79 | 7.73 and 10.53 |
| One extra card over that 2.3% rate step | 1 job over 2.82, or 0.35 | 1 job over 2.80, or 0.36 |
| Cap over push at equal output, from output 0.62 up | 0.93 to 0.99 | 0.89 to 0.92 |

Rate 0.78225, the high side cell of Test A, and everything between output 0.7652 and 0.80 have never been run on this plant.

## Setting common to both tests

* **Plant:** the base plant, three stations at 0.80 jobs a round, SCV 0.20, in every cell. Steady orders, evenly paced release, one seed.
* **A standing backlog on purpose.** Orders arrive at <!--n:orders-->0.9<!--/n--> a round, above capacity and above every rate tested. So an order always waits, and the setting alone decides how fast work enters. With orders at 0.80 a rate of 0.894 would be cut back to 0.80 by the orders, and the rate's error could not show. Random orders are left out because they say nothing when a backlog stands (the gate's cap 12 against rate 0.7619 read 0.938 under both patterns).
* **New seed:** <!--n:seed-->731904265<!--/n-->, never 20261110. It was picked with no trial, and no cell has run on it. Report mode refuses 20261110. <!--n:reps-->200<!--/n--> replications.
* **Both hand off values.** Literal and none must both hold, or the test is not met.
* **One way to read an interval.** Replications are resampled <!--n:resamples-->2,000<!--/n--> times with the same draws for every cell, since cells share machine luck, and the 2.5th and 97.5th percentiles are the interval. A threshold is met only when the whole interval is on the supporting side. A crossing interval is not met. These tests have no rerun.
* **Nothing about the customer.** With orders above capacity the outside backlog grows by subtraction (A2) and customer wait depends on the run length. Wait is stored and decides nothing. Neither test supports a sentence about customers.
* **Conditions on any claim:** this plant, even release, a standing backlog, make to order, both hand off values. Mapping section 4 found the cap's lead depends on how regular release is, so random release is not covered.

<!-- numbers:start -->
| Name in guard_rail_tests.json | Value |
| --- | --- |
| seed | 731904265 |
| bootstrap_seed | 731904266 |
| bootstrap_resamples | 2000 |
| replications | 200 |
| plant.stations | 3 |
| plant.capacity | 0.8 |
| plant.order_rate | 0.9 |
| plant.order_pattern | steady |
| plant.release_pattern | even |
| hand_offs | literal, none |
| checks.HELD_MIN | 0.99 |
| checks.CAP_FLOOR_TOLERANCE | 0.01 |
| checks.A9_TOLERANCE | 0.005 |
| checks.A2_TOLERANCE | 0.005 |
| test_a.horizon | 5000 |
| test_a.warmup | 1000 |
| test_a.reference_rate | 0.745 |
| test_a.reference_cap.literal | 10 |
| test_a.reference_cap.none | 7 |
| test_a.errors | 0.05, 0.1, 0.2 |
| test_a.high_side_rate_error | 0.05 |
| test_a.thresholds.OUTPUT_SHARE_MAX | 0.25 |
| test_a.thresholds.WIP_SHARE_MAX | 0.5 |
| test_b.rates | 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.72, 0.74, 0.745, 0.75, 0.76, 0.765, 0.77, 0.775, 0.78, 0.78225, 0.785, 0.79, 0.795 |
| test_b.report_only_rates | 0.8, 0.85 |
| test_b.caps | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 24, 28, 32, 40, 50, 60 |
| test_b.horizons | 5000 with warm up 1000, 20000 with warm up 4000, 40000 with warm up 8000 |
| test_b.decide_horizon | 40000 |
| test_b.settle_against_horizon | 20000 |
| test_b.output_band | 0.6, 0.79 |
| test_b.gap_band | 0.7652, 0.8 |
| test_b.thresholds.RATIO_MIN | 0.85 |
| test_b.thresholds.RATIO_MAX | 1.0 |
| test_b.thresholds.SETTLE_RATIO_MAX | 1.03 |
| test_b.thresholds.FLOOR_GROWTH_MAX | 0.001 |
| test_b.thresholds.MIN_COUNTED | 5 |
<!-- numbers:end -->

## Test A, equal size error

**Claim.** On the base plant, from a reference point stated in advance, an error in cards costs less output and adds less floor WIP than an error of the same size in rate.

**Reference point.** Rate <!--n:ref_rate-->0.745<!--/n-->, with cap <!--n:ref_cap_literal-->10<!--/n--> under literal and cap <!--n:ref_cap_none-->7<!--/n--> under none. The rule: the smallest whole card count whose recorded output reaches the rate within its interval. It was chosen after seeing the gate's cells, and it stays fixed now. Each setting is off by <!--n:errors-->5%, 10%, 20%<!--/n--> in both directions, under both hand off values, at <!--n:a_horizon-->5,000<!--/n--> rounds with a warm up of <!--n:a_warmup-->1,000<!--/n-->. Cards round to the nearest whole number, halves up.

**Rounding is part of the honest answer.** You cannot hold 7.35 cards. Some errors vanish and others grow. A cap that rounds back to its reference has not been tested at all, so it cannot decide. Where a card step's real size differs from its nominal size, the rate it is compared with moves to the same real size.

<!-- pairs:start -->
| Hand off | Nominal error | Cards after rounding | Real card error | Rate at the same nominal error | Rate above capacity? |
| --- | --- | --- | --- | --- | --- |
| Literal | minus 5.0% | 10 (unchanged) | no change | 0.70775 | No, measured |
| Literal | plus 5.0% | 11 | plus 10.0% | 0.78225 | No, measured |
| Literal | minus 10.0% | 9 | minus 10.0% | 0.6705 | No, measured |
| Literal | plus 10.0% | 11 | plus 10.0% | 0.8195 | Yes, subtraction |
| Literal | minus 20.0% | 8 | minus 20.0% | 0.596 | No, measured |
| Literal | plus 20.0% | 12 | plus 20.0% | 0.894 | Yes, subtraction |
| None | minus 5.0% | 7 (unchanged) | no change | 0.70775 | No, measured |
| None | plus 5.0% | 7 (unchanged) | no change | 0.78225 | No, measured |
| None | minus 10.0% | 6 | minus 14.3% | 0.6705 | No, measured |
| None | plus 10.0% | 8 | plus 14.3% | 0.8195 | Yes, subtraction |
| None | minus 20.0% | 6 | minus 14.3% | 0.596 | No, measured |
| None | plus 20.0% | 8 | plus 14.3% | 0.894 | Yes, subtraction |

| Hand off | Side | Card step | Real card error | Rate step | Rate error | Measured | Arithmetic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Literal | Low, decides | 10 to 9 | minus 10.0% | 0.745 to 0.6705 | minus 10.0% | Cap output | Rate output (A9) |
| Literal | Low, decides | 10 to 8 | minus 20.0% | 0.745 to 0.596 | minus 20.0% | Cap output | Rate output (A9) |
| Literal | High, decides | 10 to 11 | plus 10.0% | 0.745 to 0.78225 | plus 5.0% | Rate floor WIP | Cap floor WIP (equals the cap) |
| None | Low, decides | 7 to 6 | minus 14.3% | 0.745 to 0.638571 | minus 14.3% | Cap output | Rate output (A9) |
| None | High, decides | 7 to 8 | plus 14.3% | 0.745 to 0.78225 | plus 5.0% | Rate floor WIP | Cap floor WIP (equals the cap) |
<!-- pairs:end -->

**What is measured and what is subtraction.**

| Quantity | What it is | Counts as evidence? |
| --- | --- | --- |
| Cap output at each card count | Measured | **Yes.** The real content of the low side |
| Push floor WIP at a rate below capacity | Measured | **Yes.** The real content of the high side |
| Cap floor WIP with a standing backlog | Arithmetic, it equals the cap | No, and it is checked |
| Push output at a rate below capacity | Arithmetic (A9), it equals the rate | No, and it is checked |
| Push floor growth at a rate above capacity | Subtraction (A2), rate minus output | No, and it is checked |
| Push floor level at a rate above capacity | Set by the run length | No, and it is not reported as a level |
| Push output at a rate above capacity | Measured, but depends on the run length (mapping section 7) | Reported only |

So each side of the claim has one measured half and one arithmetic half. No pair has both measured, because the plant does not allow it. The claim rests on measured cap cells and measured push cells, and never on a flood. Rates of 0.8195 and above flood the floor, so they cannot decide, however large they look.

**What decides.** All of these, under both hand off values:

* **Low side, output.** For each real card step down, take the cap's share of output lost, then divide by the rate's share lost for the same real error. The upper end must be at most <!--n:output_share-->0.25<!--/n-->. In words: a card error costs at most a quarter of the output that the same rate error costs.
* **High side, floor WIP.** Take the floor WIP added by the smallest real card step up, then divide by the floor WIP added by a rate <!--n:high_error-->5%<!--/n--> higher (rate <!--n:high_rate-->0.78225<!--/n-->, below capacity, measured). The upper end must be at most <!--n:wip_share-->0.5<!--/n-->. The card step here is larger than the rate step (10% under literal, 14.3% under none), which works against the claim. A floor still rising at <!--n:a_horizon-->5,000<!--/n--> rounds reads low, which also works against the claim, and Test B reports the same rate at longer run lengths.

**What is reported and decides nothing.** The full table of every nominal error in both directions, for output and WIP, labeled by evidence. It includes what the rate gets in exchange, since a fair reader will ask: a rate 5% higher also ships more than a card step does, and a low rate holds less WIP than a low cap. That is the shared curve from Test B seen from two sides. A rate moves along the steep side of the curve near capacity, and a cap moves along the flat side.

**Failure.** Any decisive cell not met or straddling under either hand off value, any missing cell, or any failed model check. Then the guard rail lesson has not been supported.

**One limit worth saying.** Equal percent is a simple yardstick, and it is not the only one. A planner's wrong capacity figure moves a rate by its full size, but the gate's table shows it moves a cap sized from raw time much less (W0 stayed at 6 under literal across errors of 5% to 20%). This test does not credit the cap for that, which is harder on the claim.

## Test B, same curve

**Claim.** At equal output on the base plant, the floor WIP of a cap divided by the floor WIP of an evenly paced push lies between <!--n:ratio_min-->0.85<!--/n--> and <!--n:ratio_max-->1.0<!--/n--> for outputs from <!--n:band_low-->0.6<!--/n--> to <!--n:band_high-->0.79<!--/n-->, as far as the levels have settled.

**Cells.** Push rates fill <!--n:rate_first-->0.4<!--/n--> to <!--n:rate_last-->0.795<!--/n-->, more densely near capacity. Caps run <!--n:cap_first-->1<!--/n--> to 20, plus <!--n:extra_caps-->24, 28, 32, 40, 50, 60<!--/n-->, because the gate's cap 20 reached only 0.780 and 0.782 and the gap needs cap cells too. Between output <!--n:gap_low-->0.7652<!--/n--> and <!--n:gap_high-->0.8<!--/n-->, the gap the report flagged, the file holds several push rates.

**Equal output, stated now.** Each cap has its own measured output y. The push floor WIP at y comes from straight line interpolation between the two push cells on either side of y, using their measured outputs, in the variable 1 / (0.80 minus output), which is the shape of a queue near capacity. Plain linear interpolation is reported beside it and decides nothing. A cap whose output has no push cell on both sides is not compared. The interval resamples the cap and all push cells together.

**Run length near capacity.** A queue close to capacity fills slowly, like a bath with a nearly open drain, so a short run reads it low. Mapping section 7 found output above capacity reads 0.7929 at 5,000 rounds and 0.7972 at 40,000. So:

1. Every cell runs at three lengths with the same luck: <!--n:game-->5,000<!--/n--> (what the game uses), <!--n:short-->20,000<!--/n--> and <!--n:long-->40,000<!--/n-->, each with a warm up of 20%.
2. The verdict reads <!--n:long-->40,000<!--/n--> rounds only.
3. A push cell is **settled** when the upper end of its floor WIP at <!--n:long-->40,000<!--/n--> over its floor WIP at <!--n:short-->20,000<!--/n--> is at most <!--n:settle-->1.03<!--/n-->, and the upper end of its floor growth is at most <!--n:growth-->0.001<!--/n--> jobs a round.
4. A comparison counts only when both push cells beside it are settled. Nothing above the first unsettled comparison counts. The highest output that counts is the test's **reach**, and the deck may state the claim only up to that output.
5. Rates <!--n:boundary-->0.8 and 0.85<!--/n--> are at or above capacity. They are reported only: output and growth at each length, with the level marked as depending on the run length. They are never interpolated, and no number there is evidence.
6. The ratio at <!--n:game-->5,000<!--/n--> rounds is reported beside the verdict, so the game's numbers can be read honestly. It decides nothing.

**What decides.** Under both hand off values, at least <!--n:min_counted-->5<!--/n--> comparisons count, and every one that counts has its whole interval within the bounds. If no comparison counts inside the gap, the test can still be met, and the gap stays open and is reported as open.

**Failure.** Any counted cell outside the bounds or straddling either bound, too few counted cells, any missing cell, or any failed model check. A ratio below the lower bound means the cap saves more than this test allows, so "not a WIP saving" is wrong. A ratio above 1 means evenly paced push holds less at that output.

## Model checks in both tests

These are accounting, not evidence. If one fails, the verdict for that test is not met, and the cause must be found. In every cell an order must wait in at least 99% of measured rounds, and a cap's floor WIP must equal the cap within 0.01. In Test A, push at or below the reference rate must ship its rate within 0.5%, and above capacity its floor growth must equal rate minus output within 0.005. In Test B, push output must rise with its rate. `python3 probe/test_gate_model.py` must also pass first, as the gate requires.

## What the deck may say on each outcome

The deck reports the measured numbers in every case and labels this as a test written after looking at data, then run on a new seed.

| Outcome | What the deck may say |
| --- | --- |
| A met, B met | The whole lesson, as tested: buy a cap for its guard rail, not its WIP saving. Stated with the shares measured, the conditions above and the reach of Test B. The low side's push half is labeled arithmetic |
| A met, B not met | The guard rail as tested. The second half changes to what B measured: a larger saving if below the bound, and a loss at those outputs if above it. "Not its WIP saving" may not be said |
| A not met, B met | At equal output the two methods hold about the same WIP, as tested. The guard rail may not be stated as tested. The deck shows the failure, and the game's lesson comes back to Sagar |
| A not met, B not met | Neither half is tested. The deck presents the mapping path's regions and the arithmetic, and says this pattern failed its own test |
| B met, gap left open | The claim up to the reach, and "above output X the level was still climbing at 40,000 rounds, so this test says nothing there" |
| A straddles | Counts as not met. The deck says the interval crossed the threshold |
| A model check fails | Nothing from that test stands until the cause is found and the test is recorded again |

In every outcome the arithmetic may still be taught and is labeled arithmetic: a cap does not create capacity, a rate above capacity grows the floor by subtraction, and a cap's floor WIP equals the cap when a backlog stands.

No outcome supports a sentence about customer wait, random release, another plant or make to stock.

## Choices for Sagar

1. **The reference point.** Rate 0.745, cap 10 literal, cap 7 none. Cap 9 literal is closer in the gate's output (0.7414 against 0.7501), but it ships less than the rate, and its steps are 11% and 22% rather than 10% and 20%. A reference nearer capacity would leave no measured high side cell, since 5% above 0.7619 is capacity itself.
2. **Test A's two bars.** A card error costs at most <!--n:output_share-->0.25<!--/n--> of the same rate error's output loss, and one card step adds at most <!--n:wip_share-->0.5<!--/n--> of the WIP. The gate's cells read about 0.12 and at most about 0.36, so both are expected to pass. Tighter bars say more and risk more.
3. **Test B's band.** Output <!--n:band_low-->0.6<!--/n--> to <!--n:band_high-->0.79<!--/n-->, ratio <!--n:ratio_min-->0.85<!--/n--> to <!--n:ratio_max-->1.0<!--/n-->. These come from mapping's proposed test 1. The likeliest cell to fail is literal cap 5, which read 0.99 at output 0.62, so a straddle there fails the test. Raising the band's floor to 0.65 or the upper bound to 1.02 removes that risk and says less.
4. **Settled.** <!--n:long-->40,000<!--/n--> rounds, <!--n:settle-->1.03<!--/n--> and <!--n:growth-->0.001<!--/n-->. Looser reaches further into the gap and trusts levels that may still be rising.
5. **Orders at <!--n:orders-->0.9<!--/n-->.** This lets every rate bite, and it means neither test speaks about customers. The other way is to keep the gate's orders of 0.80, where rates above 0.80 are cut back to orders and the high side can no longer show a flood.

## Limits of the guard

`probe/gate_model.py` is under the gate's approval hash, so its `--settings` route does not know these cells, and `simulate()` can always be called directly. The guard makes report mode refuse and records what ran. It cannot stop someone looking. So I ran no cell here in report mode or any other, on the test seed or any seed. The only simulation so far is the smoke run in `probe/test_guard_rail.py`, on throwaway seed 1, at 400 rounds with 4 replications, with nothing printed. The full run should take about 15 minutes, judged from timing an unrelated cell.

<!-- results:start -->

## Results

None. No cell has run.
