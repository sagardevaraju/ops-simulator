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
| `stream` | 0 to 3 | See below |
| `station` | 0 to 10 | 1 based. 0 means the whole line |
| `round` | 0 to 1,000,000 (inferred) | 1 based. 0 means once per attempt |

A field that is out of range or not a whole number throws `plant_index_out_of_range`. Random seeds come from the browser's crypto source, outside `src/core`.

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
| 0 | Service | 1 and up | 1 and up | Did this station's machine make progress this round |
| 1 | Breakdowns | 1 and up | 1 and up | Does an outage start. Off unless a scenario sets it |
| 2 | Orders | 0 | 1 and up | Random order pattern only |
| 3 | Hidden capacity | 0 | 0 | One figure per attempt. `replication` is forced to 0, so intervals hold capacity fixed (inferred) |

Ids are only ever added. If the gate chooses random release pacing, it takes id 4, and existing values do not move (inferred).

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

`capacityPpm = low + floor(value x (high - low + 1) / 1,000,000)`, a uniform whole number within the stated error range (inferred). The product stays below 2^53.

An attempt's "new seed" is the pair of session seed and attempt number, already in the key, with no second hash (inferred).

## Orders, gate output

These are starting forms only, all inferred:

*   `none`: work always available, as in the slides and the course's test. `ordersWaiting` is `null`.
*   `steady`: arrivals in round t are `floor(t x rate / 1,000,000) - floor((t - 1) x rate / 1,000,000)`. This uses no plant value.
*   `random`: one order when the orders value is below `ratePpm`.

## Breakdowns, starting form, inferred

A scenario sets `startPpm` and `lengthRounds` per station. At the start of a round, a station that is up goes down for `lengthRounds` when its breakdown value is below `startPpm`. Admin windows and the hand play `breakdown` action add to this, so a station is down in a round if any of them says so.

A down station makes no progress, and that is the only effect. An empty down machine still loads its next job, which sits there until the station is up. Its cards and transfers still move, since slide 29 says only that the current job is stuck. `probe/gate_model.py` does the same. `downLeft[station]` is in the state. Capacity including downtime is (p / k) / (1 + startPpm x length / 1,000,000), used for validator warnings only.

## Points for Sagar

1.  **Decided by Sagar, 2026-10-31:** the validator's limit of 100,000 rounds stays for scenarios people type. The built in course robustness check runs 200,000 by calling the engine directly and skips the validator. The plant's limit stays at 1,000,000, so the plant never blocks either. This resolves contradiction 3 in `docs/module_contract.md`.
2.  **Decided by Sagar, 2026-10-31:** hidden capacity is one figure for the line, not one per station, since the recorded gate tests use a balanced line. The form stays provisional until the gate.
3.  **Decided by Sagar, 2026-10-31:** an empty broken machine can load its next job. The slides cover only a job already in the machine, and the gate model already behaves this way.
