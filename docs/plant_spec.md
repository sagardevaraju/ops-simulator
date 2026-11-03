# Plant Spec

**Status: provisional until the Nov 10 gate, and approved by Sagar on 2026-10-31.** Item 3 of the design. The gate may change the order pattern, how capacity and variability are separated, release pacing and the breakdown form. Any change that alters a plant value raises `plantVersion`. "(inferred)" marks what the design does not state.

A plant is a seed plus settings. Values are computed when needed and never stored, so a longer horizon leaves earlier values unchanged.

## The function

```text
value = MurmurHash3_x86_32(key, hashSeed = 0) mod 1,000,000
key   = [plantVersion, seed, attempt, replication, stream, station, round]
```

**Input encoding:** the 7 fields are unsigned 32 bit integers, written little endian in that order, making 28 bytes with no separators and no tail block. The hash's own seed is always 0 (inferred), and is unrelated to the game seed. The output is read as unsigned. In TypeScript, the 7 integers can be fed directly as the 4 byte blocks using `Math.imul` and `>>> 0`, so no byte buffer is needed.

| Field | Range | Meaning |
| --- | --- | --- |
| `plantVersion` | 1 to 65,535 (inferred) | Raised only by a change to plant values, never by a rule fix |
| `seed` | 0 to 4,294,967,295 | Entered or random. Leading zeros are dropped, so `007` and `7` are one seed |
| `attempt` | 0 to 9,999 (inferred) | Decision game attempt. Hand play and experiments use 0 |
| `replication` | 0 to 9,999 (inferred) | 0 is the shared seed result. The rest build intervals |
| `stream` | 0 to 4 | See below |
| `station` | 0 to 10 | 1 based. 0 means the whole line |
| `round` | 0 to 1,000,000 (inferred) | The key's round is the game round minus 1, so a game's first round is key round 0, as in `probe/gate_model.py`. Players and settings see game rounds, starting at 1. A setting read once per attempt also uses 0, in its own stream |

A field that is out of range or not a whole number throws `plant_index_out_of_range`. Random seeds in solo play come from the browser's crypto source, outside `src/core`. A session's attempt seeds come from the server (see "Hidden capacity").

**Check values**, for `fixtures/`. They come from a scratch Python version that matched four standard MurmurHash3 reference results. They are not yet confirmed by a second implementation.

| Key | Hash | Value |
| --- | --- | --- |
| 1, 0, 0, 0, 0, 1, 1 | 908264747 | 264747 |
| 1, 7, 0, 0, 0, 2, 1 | 1888344804 | 344804 |
| 1, 4294967295, 3, 199, 0, 3, 5000 | 1459889927 | 889927 |
| 1, 7, 0, 0, 2, 0, 12 | 691158266 | 158266 |
| 1, 7, 2, 0, 3, 0, 0 | 524159673 | 159673 |

`mod 1,000,000` favors values below 967,296 by about 0.0008 percent. This is accepted.

## Streams

| Id | Stream | Station | Round | Use |
| --- | --- | --- | --- | --- |
| 0 | Service | 1 and up | 0 and up | Did this station's machine make progress this round |
| 1 | Breakdowns | 1 and up | 0 and up | Does an outage start. Off unless a scenario sets it |
| 2 | Orders | 0 | 0 and up | Random order pattern only |
| 3 | Hidden capacity | 0 | 0 | One figure per attempt, the planner's error under the plan form. `replication` is forced to 0, so intervals hold it fixed (inferred) |
| 4 | Release pacing | 0 | 0 and up | Random release pacing only, as in `probe/gate_model.py` |

Ids are only ever added, so existing values do not move (inferred).

## Parts per million

Rates and chances are whole numbers from 0 to 1,000,000, so 0.80 is stored as 800000. A station's service succeeds when `value < successPpm`, so 0 never succeeds and 1,000,000 always does. A plant at 720000 succeeds on a subset of the rounds of the same plant at 800000, which keeps runs at different capacities linked. State that feeds the replay hash uses integers only. Metrics and intervals may use ordinary numbers and stay out of the hash.

## k successes per job

Each station has a whole number `k`, from 1 to 20 (inferred), and a counter `progress[station]` in the state. The engine does this in the station's finish phase, before calling the module's `finish`:

1.  If the machine is empty or the station is down, nothing happens. The value is wasted, since "a good draw on an idle station is wasted".
2.  Otherwise, if `value < successPpm`, add 1 to the counter.
3.  If the counter has reached `k`, reset it to 0 and tell `finish` the job is done.

A job started this round first tries next round, because finish comes before start under both hand off values. So a job's time in a machine is the sum of `k` geometric waits:

*   Capacity is `p / k`, and SCV is `(1 - p) / k`. Scratch runs of 200,000 rounds gave capacity 0.400 and SCV 0.0999 at p = 0.8, k = 2.
*   Literal raw time from start is 3k / p + 2 on three stations, which is the design's 3 / p + 2 at k = 1. Scratch runs of one card under literal CONWIP matched 1 / (3k / p + 3) at five settings. This is evidence for the sketch, not a project test.

The stored setting is `successPpm` and `k`. To set a capacity, `successPpm` = capacity x k, and the validator refuses anything above 1,000,000. Hand play uses k = 1.

## Hidden capacity

**Changed to the plan form, assumed under Sagar's instruction of 2026-10-31, as relayed, and not decided by him.** The earlier form scaled every station's success chance, which moves SCV with capacity. The recorded gate tests and the guard rail tests hold the plant fixed and move the planner's figure, so the game now does the same.

The hidden value is the planner's error, one signed figure per attempt from stream 3: `errorPpm = low + floor(value x (high - low + 1) / 1,000,000)`, a uniform whole number within `capacityError`, for example minus 200,000 to plus 200,000. Stations keep the scenario's own values. The earlier success chance form stays available as `capacityForm: "success"` for E2b and the deck's robustness row. The plan figure is `planCapacityPpm = floor(lineCapacityPpm x 1,000,000 / (1,000,000 + errorPpm))`, where `lineCapacityPpm` is the lowest `successPpm / k`. With a capacity error, orders arrive at `floor(loadAtPlanPpm x planCapacityPpm / 1,000,000)` per attempt, and a rate decision given as a share of plan releases at `floor(shareOfPlanPpm x planCapacityPpm / 1,000,000)`. All products stay below 2^53. The stream's values do not change, so `plantVersion` stays 1. The engine change list is in the design, under "Gate outputs required before Stage 3".

**How the engine computes it, and how it compares with the gate.** Every step is a whole number floor, since hashed state must be whole numbers. `probe/gate_sweeps.py` works in floating point and rounds once to the nearest part per million, so a plan form figure, order rate or release rate can differ from the gate's by 1 or 2 parts per million. For example, at 0.80 and an error of plus 5%, the plan figure is 761,904 here and 761,905 in the gate, and at load 0.95 the order rate is 723,808 here and 723,810 there. So plan form cells are compared with the gate statistically, never round for round. At k above 1, `successPpm / k` is not floored first, so the plan figure is `floor(successPpm x 1,000,000 / (k x (1,000,000 + errorPpm)))`, exact in whole numbers. An error near minus 1,000,000 makes the plan figure huge, so a product can pass 2^53, and the engine then refuses with `invalid_settings` rather than lose precision. A random order rate above 1,000,000, which a negative error can produce, is also refused with `invalid_settings` when the run starts. The validator should check both over the whole error range, before any attempt.

**Each attempt has its own secret seed.** In a session, the server draws a new random seed for each attempt, when the session starts and on `startNextAttempt`, and never uses a value from the scenario, since anyone with the scenario's code can read that. Reveal publishes only the revealed attempt's seed, so it says nothing about later attempts. Every group in a session shares each attempt's seed. Solo play uses the scenario's `decisionSeed` with the attempt number in the key (inferred). **If the server fails before reveal,** the attempt seed cannot be reached, so the admin's local comparison uses the scenario's `decisionSeed` or a seed the admin types, and the screen says this is not the session's hidden seed.

## Orders, gate output

These are starting forms only, all inferred:

*   `none`: work always available, as in the slides and the course's test. `ordersWaiting` is `null`.
*   `steady`: arrivals in game round t are `floor(t x rate / 1,000,000) - floor((t - 1) x rate / 1,000,000)`. This uses no plant value.
*   `random`: one order when the orders value is below `ratePpm`, with `ratePpm` at most 1,000,000.

## Breakdowns, starting form, inferred

A scenario sets `startPpm` and `lengthRounds` per station. At the start of a round, `downLeft` falls by 1 where it is above 0, and then a station that is up goes down for `lengthRounds` when its breakdown value is below `startPpm`. Admin windows and the hand play `breakdown` action add to this, so a station is down in a round if any of them says so. `breakdownWindows.fromRound` is a game round, so a gate outage starting at its round s has `fromRound` s + 1. A hand play `breakdown` press is held in `pendingDown[station]` and takes effect at the start of the next round, never partway through one, and any member of the group may press it (inferred). There `downLeft` becomes the larger of its value and the press's rounds. A station in a window or a press is not "up", so it draws no new outage. So a station that already acted this round is never blamed by `Check round`.

A down station makes no progress, and that is the only effect. An empty down machine still loads its next job, which sits there until the station is up. Its cards and transfers still move, since slide 29 says only that the current job is stuck. `probe/gate_model.py` does the same. `downLeft[station]` is in the state. With q = startPpm / 1,000,000 and length L, capacity including downtime is (p / k) x (1 - q) / (1 - q + q x L), used for validator warnings only.

## Points for Sagar

1.  **Decided by Sagar, 2026-10-31:** the validator's limit of 100,000 rounds stays for scenarios people type. The built in course robustness check runs 200,000 by calling the engine directly and skips the validator. The plant's limit stays at 1,000,000, so the plant never blocks either. This resolves contradiction 3 in `docs/module_contract.md`.
2.  **Decided by Sagar, 2026-10-31:** hidden capacity is one figure for the line, not one per station, since the recorded gate tests use a balanced line. The gate is closed, and the form is now the plan form in "Hidden capacity", assumed under his instruction of 2026-10-31.
3.  **Decided by Sagar, 2026-10-31:** an empty broken machine can load its next job. The slides cover only a job already in the machine, and the gate model already behaves this way.
