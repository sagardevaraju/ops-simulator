# Guard Rail Tests

**Status: ASSUMED under Sagar's instruction of 2026-10-31, not read by him, guard rail files sha256 dab929fc78cd57f4**

These are two new recorded tests for the lesson "buy a cap for its guard rail, not its WIP saving", around output 0.75 and when orders exceed capacity. The gate report's rule says a claim chosen after looking at data needs its own test recorded first, and this lesson was found after looking at the data. No cell here has run, and no result is known. Nobody has estimated one.

**Numbers below are assumed under Sagar's instruction of 2026-10-31, as relayed by the coordinating agent ("assume approved and continue towards the goal"). He has not decided or read them.** Each one is marked in "Assumed choices".

<!-- prose written for numbers sha256 19d940b60df6e895 -->

## How the guard opens

Report mode accepts exactly one of two lines in place of the status line above, committed:

* `**Status: APPROVED by Sagar on <date>, guard rail files sha256 <hash>**`, which only he adds.
* `**Status: ASSUMED under Sagar's instruction of 2026-10-31, not read by him, guard rail files sha256 <hash>**`.

`python3 probe/guard_rail_sweeps.py --approval-line --assumed` prints the second. The result file stores which form applied, and the deck must show it. Under the assumed form the deck says "thresholds were set under a standing instruction and were not read by Sagar before the run".

Report mode checks with git that the committed doc holds one such line, that the committed doc body, numbers, both sweep and test files, and every file the gate's checks run on have that hash, and that none has an uncommitted change. It then runs `probe/test_gate_model.py` and `probe/test_guard_rail.py`, and refuses if either fails. It allows only `--test all` and the default result path, and writes that file only when the whole run is done.

**One run, no rerun.** A straddle is not met. Any change after the sweeps start, to a number, a cell or the code, is a new exploratory test. It is reported beside the first result, it never replaces it, and it is never called a rerun.

To change a number, edit `probe/guard_rail_tests.json`, run `--numbers --write`, reread the sentences, then run `--numbers --reworded`.

## The idea, first as a picture

Think of a mountain road with a sheer drop on one side. A guard rail does not make you drive faster. It changes what a mistake costs. Drift a little and you scrape the rail and lose a little speed. With no rail, a small drift can send you over the edge.

A card cap is the rail. Set too few cards and output sags a little. Set too many and you hold exactly that many extra jobs. A release rate has no rail. Set it low and you lose that share of output. Set it high and the floor climbs, and past capacity it never stops climbing.

The same picture says what a cap is not. A rail is not a shortcut. Both methods drive the same road, so at the same output they should hold about the same number of jobs.

So there are two tests:

* **Test A, the guard rail:** an error in cards costs less output and adds less floor WIP than an error in rate no larger than it.
* **Test B, two sentences:** "not a WIP saving", decided by the lower bound, and "same curve", decided by the upper bound.

**Test A is not independent of Test B.** If the two methods share one curve, the high side of Test A is that one curve walked with different step lengths: a rate moves along the steep side near capacity, and a card moves along the flat side. So a pass on the high side does not add a second finding to Test B.

## What is already known, stated plainly

These tests were written after looking at the gate's data (seed 20261110, commit 1d0289c). The thresholds lean on that data.

**Near output 0.75, Test A cannot really fail by the margins below.** A pass there is worded "replicated on a new seed", and that is all it means. It adds a fresh seed, one cell the gate never ran, and a statement fixed in advance. A failure would point to luck in the earlier seed, a bug, or a pattern that was never real.

Known from the gate's cells, at orders of 0.80:

| Known figure | Literal | None |
| --- | --- | --- |
| Output at the first reference cap | Cap 10 ships 0.7501 | Cap 7 ships 0.7446 |
| Output one card down | Cap 9 ships 0.7414, 1.2% less | Cap 6 ships 0.7334, 1.5% less |
| Output two cards down | Cap 8 ships 0.7291, 2.8% less | Not used |
| Share of the same size rate loss | 0.12 and 0.14 | 0.11 |
| Push floor WIP at rate 0.745 and 0.7619 | 9.97 and 12.79 | 7.73 and 10.53 |
| One extra card over that 2.3% rate step | 1 job over 2.82, or 0.35 | 1 job over 2.80, or 0.36 |
| Output at the second reference cap | Cap 5 ships 0.6217 | Cap 3 ships 0.6338 |
| Second reference, one real step down | Cap 4 ships 0.5331, share 0.71 of a 20% loss | Cap 2 ships 0.4886, share 0.69 of a 33% loss |
| Push floor WIP at rates 0.6208 and 0.6545 | 5.04 and 5.66 | 3.18 and 3.70 |
| Cap over push at equal output, from output 0.62 up | 0.93 to 0.99 | 0.89 to 0.92 |

**The second reference is not open in the sense of an unknown result.** Those cells were recorded with standard errors near 0.0003, so a bar cannot be placed where sampling could decide it without being tuned to the known number. By those cells, the second reference is expected to miss both bars, because rate 0.651 lies between recorded cells that add at most 0.62 and 0.52 jobs, less than one card. What stays open is what it is for: its result changes the lesson's stated condition in either direction, as in "What the deck may say".

**Test B's lower bound is close to open.** The gate's none figures sit at about 0.89 to 0.92 against a bound of 0.90, so "not a WIP saving" can fail on a new seed.

The rate 0.78225 and everything between output 0.7652 and 0.80 have never been run on this plant.

**The 8 other seeds in `docs/mapping_outputs.md` section 7 cannot be recovered.** That run's scripts were not kept, and no list of the seeds survives in the repo or the scratch files I searched. They touched only cap 10 literal and cap 8 none. So I cannot prove the new seed differs from all 8. It is a nine digit number picked with no trial, so a collision is very unlikely, but it is not excluded.

## Setting common to both tests

* **Plant:** the base plant, three stations at 0.80 jobs a round, SCV 0.20, in every cell. Steady orders, evenly paced release, one seed.
* **A standing backlog on purpose.** Orders arrive at <!--n:orders-->0.9<!--/n--> a round, above capacity and above every rate tested. So an order always waits, and the setting alone decides how fast work enters. With orders at 0.80 a rate of 0.894 would be cut back to 0.80 by the orders, and the rate's error could not show. Random orders are left out because they say nothing when a backlog stands (the gate's cap 12 against rate 0.7619 read 0.938 under both patterns).
* **New seed:** <!--n:seed-->731904265<!--/n-->, never 20261110. It was picked with no trial, and no cell has run on it. Report mode refuses 20261110. <!--n:reps-->200<!--/n--> replications.
* **Both hand off values.** Literal and none must both hold, or the test is not met. A file with one value is refused.
* **One way to read an interval.** Replications are resampled <!--n:resamples-->2,000<!--/n--> times with the same draws for every cell, since cells share machine luck, and the 2.5th and 97.5th percentiles are the interval. This holds for every number, including floor growth. A threshold is met only when the whole interval is on the supporting side. A crossing interval is not met.
* **Nothing about the customer.** With orders above capacity the outside backlog grows by subtraction (A2) and customer wait depends on the run length. Wait is stored and decides nothing. Neither test supports a sentence about customers.
* **Conditions on any claim:** this plant, even release, make to order, both hand off values, around output 0.75, and when orders exceed capacity. Mapping section 4 found the cap's lead depends on how regular release is, so random release is not covered.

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
| test_a.errors | 0.05, 0.1, 0.2 |
| test_a.high_side_rate_error | 0.05 |
| test_a.thresholds.OUTPUT_SHARE_MAX | 0.25 |
| test_a.thresholds.WIP_SHARE_MAX | 0.5 |
| test_a.references | {'name': 'near_capacity', 'rate': 0.745, 'cap': {'literal': 10, 'none': 7}, 'role': 'decides, a pass reads replicated on a new seed'}, {'name': 'further_out', 'rate': 0.62, 'cap': {'literal': 5, 'none': 3}, 'role': 'sets the condition around output 0.75, and decides no lesson clause'} |
| test_b.rates | 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.651, 0.7, 0.72, 0.74, 0.745, 0.75, 0.76, 0.765, 0.77, 0.775, 0.78, 0.78225, 0.785, 0.79, 0.795 |
| test_b.report_only_rates | 0.8, 0.85 |
| test_b.caps | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 24, 28, 32, 40, 50, 60 |
| test_b.horizons | 5000 with warm up 1000, 20000 with warm up 4000, 40000 with warm up 8000 |
| test_b.decide_horizon | 40000 |
| test_b.settle_against_horizon | 20000 |
| test_b.output_band | 0.6, 0.79 |
| test_b.gap_band | 0.7652, 0.8 |
| test_b.thresholds.RATIO_MIN | 0.9 |
| test_b.thresholds.RATIO_MAX | 1.0 |
| test_b.thresholds.SETTLE_RATIO_MAX | 1.03 |
| test_b.thresholds.FLOOR_GROWTH_MAX | 0.001 |
| test_b.thresholds.MIN_COUNTED | 5 |
| test_b.thresholds.REACH_MIN_FOR_GAME_CLAIM | 0.7617 |
<!-- numbers:end -->

## Test A, an error no larger

**Claim.** On the base plant, from a reference point stated in advance, an error in cards costs less output and adds less floor WIP than an error in rate no larger than it.

**Two references, each assumed.** The rule for both: the smallest whole card count whose recorded output reaches the rate within its interval.

* **First, which decides:** rate <!--n:ref_rate-->0.745<!--/n-->, with cap <!--n:ref_cap_literal-->10<!--/n--> literal and cap <!--n:ref_cap_none-->7<!--/n--> none.
* **Second, which sets the condition:** rate <!--n:ref2_rate-->0.62<!--/n-->, with cap <!--n:ref2_cap_literal-->5<!--/n--> literal and cap <!--n:ref2_cap_none-->3<!--/n--> none. It decides no clause of the lesson.

Each setting is off by <!--n:errors-->5%, 10%, 20%<!--/n--> in both directions, under both hand off values, at <!--n:a_horizon-->5,000<!--/n--> rounds with a warm up of <!--n:a_warmup-->1,000<!--/n-->. Cards round to the nearest whole number, halves up.

**The percent yardstick depends on hand off.** One card is 10% of the first reference under literal and 14.3% under none, because literal adds 3 rounds of pipeline to the same line. So "20% off in cards" is not one thing across hand off values, and the doc reports real card steps.

**Rounding is part of the honest answer.** You cannot hold 7.35 cards. Some errors vanish and others grow. A cap that rounds back to its reference has not been tested at all, so it cannot decide. On the low side the rate moves to the card's real size. On the high side the rate's error is smaller than the card's.

<!-- pairs:start -->
| Reference | Hand off | Nominal error | Cards after rounding | Real card error | Rate at the same nominal error | Rate above capacity? |
| --- | --- | --- | --- | --- | --- | --- |
| 0.745 | Literal | minus 5.0% | 10 (unchanged) | no change | 0.70775 | No, measured |
| 0.745 | Literal | plus 5.0% | 11 | plus 10.0% | 0.78225 | No, measured |
| 0.745 | Literal | minus 10.0% | 9 | minus 10.0% | 0.6705 | No, measured |
| 0.745 | Literal | plus 10.0% | 11 | plus 10.0% | 0.8195 | Yes, subtraction |
| 0.745 | Literal | minus 20.0% | 8 | minus 20.0% | 0.596 | No, measured |
| 0.745 | Literal | plus 20.0% | 12 | plus 20.0% | 0.894 | Yes, subtraction |
| 0.745 | None | minus 5.0% | 7 (unchanged) | no change | 0.70775 | No, measured |
| 0.745 | None | plus 5.0% | 7 (unchanged) | no change | 0.78225 | No, measured |
| 0.745 | None | minus 10.0% | 6 | minus 14.3% | 0.6705 | No, measured |
| 0.745 | None | plus 10.0% | 8 | plus 14.3% | 0.8195 | Yes, subtraction |
| 0.745 | None | minus 20.0% | 6 | minus 14.3% | 0.596 | No, measured |
| 0.745 | None | plus 20.0% | 8 | plus 14.3% | 0.894 | Yes, subtraction |
| 0.62 | Literal | minus 5.0% | 5 (unchanged) | no change | 0.589 | No, measured |
| 0.62 | Literal | plus 5.0% | 5 (unchanged) | no change | 0.651 | No, measured |
| 0.62 | Literal | minus 10.0% | 5 (unchanged) | no change | 0.558 | No, measured |
| 0.62 | Literal | plus 10.0% | 6 | plus 20.0% | 0.682 | No, measured |
| 0.62 | Literal | minus 20.0% | 4 | minus 20.0% | 0.496 | No, measured |
| 0.62 | Literal | plus 20.0% | 6 | plus 20.0% | 0.744 | No, measured |
| 0.62 | None | minus 5.0% | 3 (unchanged) | no change | 0.589 | No, measured |
| 0.62 | None | plus 5.0% | 3 (unchanged) | no change | 0.651 | No, measured |
| 0.62 | None | minus 10.0% | 3 (unchanged) | no change | 0.558 | No, measured |
| 0.62 | None | plus 10.0% | 3 (unchanged) | no change | 0.682 | No, measured |
| 0.62 | None | minus 20.0% | 2 | minus 33.3% | 0.496 | No, measured |
| 0.62 | None | plus 20.0% | 4 | plus 33.3% | 0.744 | No, measured |

| Reference | Hand off | Side | Card step | Real card error | Rate step | Rate error | Measured | Arithmetic |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.745 | Literal | Low | 10 to 9 | minus 10.0% | 0.745 to 0.6705 | minus 10.0% | Cap output | Rate output (A9) |
| 0.745 | Literal | Low | 10 to 8 | minus 20.0% | 0.745 to 0.596 | minus 20.0% | Cap output | Rate output (A9) |
| 0.745 | Literal | High | 10 to 11 | plus 10.0% | 0.745 to 0.78225 | plus 5.0% | Rate floor WIP | Cap floor WIP (equals the cap) |
| 0.745 | None | Low | 7 to 6 | minus 14.3% | 0.745 to 0.638571 | minus 14.3% | Cap output | Rate output (A9) |
| 0.745 | None | High | 7 to 8 | plus 14.3% | 0.745 to 0.78225 | plus 5.0% | Rate floor WIP | Cap floor WIP (equals the cap) |
| 0.62 | Literal | Low | 5 to 4 | minus 20.0% | 0.62 to 0.496 | minus 20.0% | Cap output | Rate output (A9) |
| 0.62 | Literal | High | 5 to 6 | plus 20.0% | 0.62 to 0.651 | plus 5.0% | Rate floor WIP | Cap floor WIP (equals the cap) |
| 0.62 | None | Low | 3 to 2 | minus 33.3% | 0.62 to 0.413333 | minus 33.3% | Cap output | Rate output (A9) |
| 0.62 | None | High | 3 to 4 | plus 33.3% | 0.62 to 0.651 | plus 5.0% | Rate floor WIP | Cap floor WIP (equals the cap) |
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

So each side of the claim has one measured half and one arithmetic half. No pair has both measured, because the plant does not allow it. The flood half of the lesson is arithmetic too, and it is taught and never tested. Rates of 0.8195 and above flood the floor, so they cannot decide, however large they look.

**What decides.** All of these at the first reference, under both hand off values:

* **Low side, output.** For each real card step down, take the cap's share of output lost, then divide by the rate's share lost for the same real error. The upper end must be at most <!--n:output_share-->0.25<!--/n-->.
* **High side, floor WIP.** Take the floor WIP added by the smallest real card step up, then divide by the floor WIP added by a rate <!--n:high_error-->5%<!--/n--> higher (rate <!--n:high_rate-->0.78225<!--/n-->, below capacity, measured). The upper end must be at most <!--n:wip_share-->0.5<!--/n-->.

**The high side, plainly.** This is one curve with different step lengths and a hard arithmetic bound. One card adds exactly one job. The rate's added output cannot exceed its step, by A1 and A9. So the only thing measured is how much floor WIP the rate's step adds. The decisive row reports **output gained beside WIP added**, for both levers, because the rate step buys more output than the card step does. It does not compare two prices for the same thing. A floor still rising at <!--n:a_horizon-->5,000<!--/n--> rounds reads low, which works against the claim. If Test B's rule calls the rate unsettled, the row is labeled so.

**The second reference** runs the same two bars at rate <!--n:ref2_rate-->0.62<!--/n-->, with a high side rate of <!--n:high_rate2-->0.651<!--/n-->. Its result never fails or passes the lesson. It says how far the condition reaches.

**What is reported and decides nothing.** The full table of every nominal error in both directions, for output and WIP, labeled by evidence. It includes what the rate gets in exchange: a low rate holds less WIP than a low cap.

**Failure.** Any decisive cell not met or straddling under either hand off value, any missing cell, or any failed model check.

**One limit worth saying.** A planner's wrong capacity figure moves a rate by its full size, but the gate's table shows it moves a cap sized from raw time much less (W0 stayed at 6 under literal across errors of 5% to 20%). This test does not credit the cap for that.

## Test B, same curve

**Claims, two sentences with one bound each.** At equal output on the base plant, take the floor WIP of a cap over the floor WIP of an evenly paced push, for outputs from <!--n:band_low-->0.6<!--/n--> to <!--n:band_high-->0.79<!--/n-->, as far as levels have settled.

* **"Not a WIP saving"** holds when the lower end of every counted ratio is at least <!--n:ratio_min-->0.9<!--/n-->, the same 10% gap as the map's clear region rule. The upper bound plays no part, so a ratio at or above 1 does not fail this sentence. The deck states the measured size whenever it uses it.
* **"Same curve"** holds when the upper end of every counted ratio is at most <!--n:ratio_max-->1.0<!--/n-->.
* **Any game claim** also needs a reach of at least <!--n:reach_min-->0.7617<!--/n-->, the output of the game's cap 12, under both hand off values.

**Cells.** Push rates fill <!--n:rate_first-->0.4<!--/n--> to <!--n:rate_last-->0.795<!--/n-->, more densely near capacity. Caps run <!--n:cap_first-->1<!--/n--> to 20, plus <!--n:extra_caps-->24, 28, 32, 40, 50, 60<!--/n-->, because the gate's cap 20 reached only 0.780 and 0.782 and the gap needs cap cells too. Between output <!--n:gap_low-->0.7652<!--/n--> and <!--n:gap_high-->0.8<!--/n-->, the gap the report flagged, the file holds several push rates.

**Equal output, stated now.** Each cap has its own measured output y. The push floor WIP at y comes from straight line interpolation between the two push cells on either side of y, using their measured outputs, in the variable 1 / (0.80 minus output), which is the shape of a queue near capacity. Plain linear interpolation is reported beside it and decides nothing. A cap whose output has no push cell on both sides is not compared. The interval resamples the cap and all push cells together.

**Run length near capacity.** A queue close to capacity fills slowly, like a bath with a nearly open drain, so a short run reads it low. Mapping section 7 found output above capacity reads 0.7929 at 5,000 rounds and 0.7972 at 40,000. So:

1. Every cell runs at three lengths with the same luck: <!--n:game-->5,000<!--/n--> (what the game uses), <!--n:short-->20,000<!--/n--> and <!--n:long-->40,000<!--/n-->, each with a warm up of 20%.
2. The verdict reads <!--n:long-->40,000<!--/n--> rounds only.
3. A push cell is **settled** when the upper end of its floor WIP at <!--n:long-->40,000<!--/n--> over its floor WIP at <!--n:short-->20,000<!--/n--> is at most <!--n:settle-->1.03<!--/n-->, and the upper end of its floor growth is at most <!--n:growth-->0.001<!--/n--> jobs a round.
4. A comparison counts only when both push cells beside it are settled. Nothing above the first unsettled comparison counts. The highest output that counts is the test's **reach**, and the deck may state a sentence only up to that output.
5. Rates <!--n:boundary-->0.8 and 0.85<!--/n--> are at or above capacity. They are reported only: output and growth at each length, with the level marked as depending on the run length. They are never interpolated, and no number there is evidence.
6. The ratio at <!--n:game-->5,000<!--/n--> rounds is reported beside the verdict, so the game's numbers can be read honestly. It decides nothing.

**What decides.** Under both hand off values, at least <!--n:min_counted-->5<!--/n--> comparisons count. Each sentence then reads its own bound on every counted comparison. If no comparison counts inside the gap, the gap is reported as open.

**Failure.** For either sentence: a counted cell outside its bound or straddling it, too few counted cells, any missing cell, or any failed model check.

## Model checks in both tests

These are accounting, not evidence. If one fails, the verdict for that test is not met, and the cause must be found. In every cell an order must wait in at least 99% of measured rounds, and a cap's floor WIP must equal the cap within 0.01. In Test A, push at or below the reference rate must ship its rate within 0.5%, and above capacity its floor growth must equal rate minus output within 0.005. In Test B, push output must rise with its rate. Both check suites are a condition of report mode, and everything they run on is under the hash.

## What the deck may say on each outcome

The deck reports the measured numbers in every state, says this is a test written after looking at data and run on a new seed, and shows the approval form. **Every clause keeps its label in every state:**

| Clause | Evidence label, always shown |
| --- | --- |
| Low side, output | Cap output measured, rate output arithmetic |
| High side, floor WIP | Rate WIP measured, cap WIP arithmetic, one curve with different step lengths |
| Flood | Arithmetic, subtraction, not tested |
| Not a WIP saving | Measured, lower bound of Test B, with its size |
| Same curve | Measured, upper bound of Test B |
| Panel charts | Exploratory in every state, since Test A does not test them |

The one wording for any clause that does not hold is **"failed its test"**.

| State | What the deck may say |
| --- | --- |
| A met | Low and high side "replicated on a new seed", around output 0.75 and when orders exceed capacity. It may not say "discovered" or "confirmed" |
| A not met | Both A clauses "failed its test", with numbers. The game's lesson text moves to the failed state |
| A straddles | Counts as "failed its test". The deck adds that the interval crossed the bar |
| Second reference misses its bars | The rail's margin is stated around output 0.75 and not further out |
| Second reference meets its bars | The condition widens to name output 0.62 too |
| Both B sentences met | "Not a WIP saving" and "same curve", up to the reach, with the measured size |
| Lower bound not met | "Not a WIP saving" failed its test. The deck states the saving measured, and the lesson's second half drops |
| Upper bound not met | "Same curve" failed its test. The deck states the outputs where push holds less. "Not a WIP saving" can still stand |
| B straddles | That sentence failed its test, and the deck adds that the interval crossed the bound |
| B has too few counted cells | Both B sentences failed their test, for lack of settled comparisons. The deck says no statement can be made |
| B fails under one hand off value | That sentence failed its test. The deck names the hand off value and gives both sizes. It may not claim it for the value that passed, since that would need its own test |
| Reach below <!--n:reach_min-->0.7617<!--/n--> | The deck may state a sentence up to the reach. The game may make no claim from Test B |
| Gap left open | The deck adds "above output X the level was still climbing at 40,000 rounds, so this test says nothing there" |
| A model check fails | That test failed its test. Nothing from it stands until the cause is found, and any new run is a new exploratory test |
| Integrity failure | Wrong seed, warm up, replication count or an unknown cell. Every clause reads void. No sentence from either test may be used |

In every state the arithmetic may still be taught and is labeled arithmetic: a cap does not create capacity, a rate above capacity grows the floor by subtraction, and a cap's floor WIP equals the cap when a backlog stands.

No state supports a sentence about customer wait, random release, another plant or make to stock.

## Assumed choices

Each is assumed under Sagar's instruction of 2026-10-31, as relayed. None is decided by him, and each can be changed by editing the file before a run.

1. **Two references.** First rate 0.745, cap 10 and 7. Second rate 0.62, cap 5 and 3.
2. **Test A's bars.** <!--n:output_share-->0.25<!--/n--> and <!--n:wip_share-->0.5<!--/n-->.
3. **Test B's bounds.** Output <!--n:band_low-->0.6<!--/n--> to <!--n:band_high-->0.79<!--/n-->, lower <!--n:ratio_min-->0.9<!--/n-->, upper <!--n:ratio_max-->1.0<!--/n-->, reach <!--n:reach_min-->0.7617<!--/n-->. Literal cap 5 read 0.99 at output 0.62, so the upper bound may straddle there. The lower bound may fail under none.
4. **Settled.** <!--n:long-->40,000<!--/n--> rounds, <!--n:settle-->1.03<!--/n--> and <!--n:growth-->0.001<!--/n-->.
5. **Orders at <!--n:orders-->0.9<!--/n-->.** This lets every rate bite, and it means neither test speaks about customers.

## Limits of the guard

`probe/gate_model.py` is under the gate's approval hash, so its `--settings` route does not know these cells, and `simulate()` can always be called directly. The guard makes report mode refuse and records what ran. It cannot stop someone looking, and it cannot tell who wrote an approval line. I ran no cell here in report mode or any other, on the test seed or any seed. The only simulation so far is the smoke run in `probe/test_guard_rail.py`, on throwaway seed 1, at 400 rounds with 4 replications, with nothing printed. The full run should take about 15 minutes, judged from timing an unrelated cell.

<!-- results:start -->

## Results

Run on 2026-11-03, commit 5d02856, files sha256 dab929fc78cd57f4, seed 731904265, 200 replications, complete records, no integrity failures. **Approval form: assumed under Sagar's instruction of 2026-10-31, not read by him.** The thresholds were set under a standing instruction and were not read by Sagar before the run. This is a test written after looking at data and run on a new seed. The full output is `probe/results/guard_rail_tests.json`.

| Clause | Result | Numbers, literal and none |
| --- | --- | --- |
| Low side, output (cap output measured, rate output arithmetic) | **Replicated on a new seed**, around output 0.75 | A 10% or 20% cut in cards loses 0.12 and 0.14 of the output a same size cut in rate loses, literal. Under none 0.11. Bar at most 0.25 |
| High side, floor WIP (rate WIP measured, cap WIP arithmetic, one curve with different step lengths) | **Replicated on a new seed**, around output 0.75 | One more card adds 1 job and 0.0065 of output literal, 0.0079 none. A 5% higher rate adds 12.5 and 12.4 jobs and 0.0365 of output. Share 0.080 and 0.081, bar at most 0.50 |
| Condition further out, near output 0.62 | **The rail did not meet its bars further out**, as the doc expected | Low side 0.71 and 0.69, high side 1.81 and 2.17. So the margin is stated around output 0.75 only |
| Flood (arithmetic, subtraction) | Not tested | |
| Not a WIP saving (measured, lower bound of Test B) | **Failed its test** under hand off none | At equal output, cap over push floor WIP is 0.938 to 0.993 literal and 0.891 to 0.956 none. None falls below the 0.90 bound. The literal pass may not be claimed alone, since that would need its own test |
| Same curve (measured, upper bound of Test B) | **Tested and met** under both hand off values | Reach 0.789 literal and 0.789 none, above 0.7617 |
| Panel charts | Exploratory in every state | |

**What this leaves.** The guard rail half of the lesson is replicated on a new seed, around output 0.75 and when orders exceed capacity. The second half, "not its WIP saving", failed its test, so it drops: at equal output a cap holds 1% to 11% less floor work than evenly paced push, depending on hand off and output. Because Test B as a whole is not met, the game may make no claim from Test B, while the deck may state both measured sizes.

No rerun. Any later change is a new exploratory test, with both results reported.

