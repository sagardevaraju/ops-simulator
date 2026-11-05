# Module Contract

**Status: approved by Sagar on 2026-10-31.** Item 3 of the design. It fills in the open types from "Engine and method modules" and tests them on the four classroom methods. `probe/round_contract.py` is the reference. "(inferred)" marks what the slides and design do not state. Rule ids here are provisional until item 1 adds them to `docs/rule_table.md`.

## Types

```ts
type CardRef = { type: "K" | "P" | "M" | "C"; owner: number } // a value, cards have no identity
type Job = { id: number; card: CardRef | null; arrival: number; released: number }

type State = {
  // engine owned
  round: number              // the game round, starts at 1. The plant key uses round - 1
  params: Record<string, number | number[]> // read only, the method's settings
  lineLength: number
  nextJobId: number
  shipped: number
  backlog: number[] | null   // arrival round of each waiting order, null when work is always available
  progress: number[]         // successes so far, by station
  downLeft: number[]         // rounds left down, by station
  pendingDown: number[]      // rounds from a hand play press, applied at the next round start
  heldBy: number[]           // who holds the station down with an untimed hold, 0 for nobody
  pendingHold: number[]      // a hold waiting for the next round start: holder, -1 for bring up, 0 for none
  // changed by modules through src/methods/shared.ts
  jobs: Record<number, Job>  // jobs on the floor
  zones: Record<string, number[]> // job ids, always ascending
  boxes: Record<string, number>   // free cards by box
  shippedNow: Job[]          // emptied into metrics by the engine after each hook, never hashed
}

type Zone = {
  id: string   // inbound.2, machine.2, outbound.3, box.P.2, box.C.0
  kind: "inbound" | "machine" | "outbound" | "box"
  station: number // 0 for the whole line
  limit: number | null // 1 for a machine
  label: string; art: string
}
type Token = { kind: "job" | "card"; cardType?: CardRef["type"]; label: string; art: string } // art falls back to generic.job or generic.card
type ParamSpec = {
  id: string; label: string; unit: "cards" | "jobs" | "ppm"
  shape: "one" | "byLoop" // byLoop has one value per loop at any line length
  min: number; max: number; slide: number | number[]
  decision: boolean // true for the value a player commits to
}
type Summary = { round: number; wip: number; shipped: number } // wip counts every job on the floor
type RuleEvent = { phase: "finish" | "start" | "transfer" | "release"; station: number; rule: string; zones: string[] }
```

**Why the board is this shape (inferred):** job ids are given in line order, furthest along first, so "first in, first out" is the same as "lowest id first" on a serial line. A job moved out of a zone and back lands in the same place, so player move order cannot change the state. The hash list is, in order: round, params in ascending id order, nextJobId, shipped, progress, downLeft, pendingDown, zones and boxes in ascending id order (count, then contents), jobs by id (id, card type code, owner, arrival, released), and the backlog. Hashed as integers, a card type code is K 1, P 2, M 3, C 4, a null card is type 0 and owner 0, and a null backlog is a count of 4,294,967,295. Slide setup jobs have arrival and released 0. A board with stray cards appends them after the backlog. A board with any hold entry not 0 then appends 4,294,967,295, `heldBy` and `pendingHold`, with -1 hashed as 4,294,967,295, so every hash without a hold is unchanged.

**Untimed hold (inferred, added 2026-11-03):** `{ kind: "hold"; station; down; by }`, where `by` is 1 solo and the seat in a group game. Like a press it waits for the next round start, which applies holds before the breakdown draw. A held station is down and draws no new outage, while `downLeft` counts down as usual. Refused: taking down a station held or about to be (`bad_target`), bringing up a station not held (`bad_target`) or held by someone else (`not_your_turn`). Bringing up a hold that has not taken effect cancels it.

**Hooks:** `finish` receives `draw = { done: boolean }`, computed by the engine as in `docs/plant_spec.md`. `release` receives `draw = { value: number | null }` for random pacing, and `ordersWaiting: number | null`. `emit` takes a `RuleEvent`. Hooks are pure and do not mutate their input. They must not throw on a wrong board. `src/methods` cannot import running code from `src/core`, so shared moves live in `src/methods/shared.ts`. The engine fills in timestamps for new jobs and throws if `release` exceeds `ordersWaiting`. `invariant` checks conservation only, never whether a rule was followed. It reads the card total from `params`, so a lost card is caught.

**Additions to the design's types, approved by Sagar on 2026-10-31:** `Module.releaseBox: string | null`, and the `move` fields under "Free moves".

## The round

```text
literal, always in hand play:  for k from L down to 1: finish(k), start(k), transfer(k).  Then release.
none:  all finish, all transfer, release, all start, each from L down to 1.
```

The engine runs these sequences, and modules never see the setting.

## The four methods

L is the last station. All queues take the lowest id first.

| Method | `finish(k)`, when done | `start(k)`, machine empty and inbound not empty | `transfer(k)` | `release` |
| --- | --- | --- | --- | --- |
| 2 card, slides 26 to 28 | Machine to `outbound.k`, card stays | Needs a free P card at k. M card goes to `box.M.k`, P card goes on the job | k above 1: while `box.M.k` has a card and `outbound.(k-1)` has a job, move the job to `inbound.k`, its P card to `box.P.(k-1)`, and put on the M card. k = L: ship all of `outbound.L`, P cards to `box.P.L` | While `box.M.1` has a card, a new job with it enters `inbound.1` |
| 1 card, slides 30, 31 | Machine to `inbound.(k+1)` with its card. k = L: to `outbound.L` | Needs a free card at k. The old card goes to its owner's box, and k's card goes on the job | k = L: ship all of `outbound.L`, cards to `box.K.L` | While `box.K.0` has a card, a new job with it enters `inbound.1` |
| CONWIP, slides 33, 34 | As 1 card | No card needed, as the job already holds one | k = L: ship all of `outbound.L`, cards to `box.C.0` | While `box.C.0` has a card, a new job with it enters `inbound.1` |
| MRP, slides 36, 37 | As 1 card, no card | Nothing else needed | k = L: ship all of `outbound.L` | Schedule 4, 2, 2, 1, 4, 4, 4, 4 by round, then none (reading inferred) |

**Batch only methods**, no cards and no hand play. These back the decision game's baselines:

| Method | `finish(k)`, `start(k)` | `transfer(k)` | `release` |
| --- | --- | --- | --- |
| Push | As MRP | As MRP | Even pacing allows `floor(t x rate / 1,000,000) - floor((t - 1) x rate / 1,000,000)` jobs in game round t, with `params.releaseRatePpm`. Random pacing allows `floor(rate / 1,000,000)` jobs, plus 1 when `value < rate mod 1,000,000`. Release at most `ordersWaiting`. A chance with no order waiting is lost, not banked, as in `probe/gate_model.py` |
| Release on arrival | As MRP | As MRP | All of `ordersWaiting`. It needs an order stream |

With an order stream, card methods release at most `ordersWaiting` jobs (inferred, and the kanban order rule is a gate output). MRP ignores orders, as it is not in batch comparisons unless the gate adds it.

The old card returns in `start` under 1 card and 2 card, following slide 28 step 2, slide 31 step 2 and the probe. That is why a one card loop takes 2 rounds under literal: a station starts before its card has come back.

**Slide start** (mode `slide`), job ids in line order:

| Method | Station 3 | Station 2 | Station 1 | Free cards |
| --- | --- | --- | --- | --- |
| 2 card, P 1, 2, 2 and M 4, 1, 2 | Outbound 1 P, machine 1 P, inbound 2 M | Outbound 1 P, machine 1 P, inbound 1 M | Machine 1 P, inbound 4 M | None |
| 1 card, loops raw 3, 1, 2, 1 | Machine card 3, inbound card 2 | Machine card 2 | Machine card 1, inbound 3 raw cards | None |
| CONWIP, 7 cards | Machine, inbound 1 | Machine | Machine, inbound 3 | None |
| MRP | Same places as CONWIP, no cards | | | |

**Batch start** (mode `batch`): empty line, every card free in its owner's box.

**Paper sketch of 2 card**, board after each round as inbound, machine, outbound for Stations 1, 2, 3:

| Setting | Round | Board | Free P | Free M | Shipped |
| --- | --- | --- | --- | --- | --- |
| Literal | 1 | 4,0,1 / 1,0,2 / 2,0,0 | S3: 2 | None | 2 |
| Literal | 2 | 4,1,0 / 1,1,1 / 2,1,0 | S3: 1 | None | 2 |
| None | 1 | 4,0,1 / 1,0,2 / 1,1,0 | S3: 1 | S3: 1 | 2 |
| None | 2 | 4,0,1 / 0,1,1 / 1,1,0 | S3: 1 | S2: 1, S3: 1 | 3 |

**Results**, from the probe at capacity 1 with no randomness. Sagar's hand check of these traces is still due.

| Method | Literal: shipped after rounds 1 to 8 | None: shipped after rounds 1 to 8 | Long run, literal | Long run, none |
| --- | --- | --- | --- | --- |
| 2 card | 2, 2, 3, 4, 5, 6, 7, 8 | 2, 3, 4, 5, 6, 7, 8, 9 | 0.5 | 1.0 |
| 1 card | 1, 1, 2, 2, 3, 3, 4, 4 | 1, 2, 3, 4, 5, 6, 7, 8 | 0.5 | 1.0 |
| CONWIP, 7 cards | 1, 2, 3, 3, 4, 5, 6, 7 | 1, 2, 3, 4, 5, 6, 7, 8 | 1.0 (W/6 up to 6 cards) | 1.0 (W/3 up to 3 cards) |
| MRP | 1, 2, 3, 3, 4, 5, 6, 7 | 1, 2, 3, 4, 5, 6, 7, 8 | Stops, 25 released | Stops, 25 released |

A scratch Python version of this board and these hooks matched `probe/round_contract.py` on the full board for 300 rounds, for all four methods under both values. It also reached 1.0 under literal with 1 card at 1, 2, 2, 2. Item 41 must repeat this in TypeScript.

## Free moves, hand play only

Hand play is always literal and three stations. Turns run 3, 2, 1, worked out from the log.

| Action | What it does |
| --- | --- |
| `finish` | Uses the station's one plant value for the round, then runs the `finish` hook. If not done, the job stays and the app says the machine did not finish |
| `start` | Runs the `start` hook. If the rules do not allow it, nothing changes and the rule is shown |
| `move` | Free move. There is no transfer button, so collecting, shipping and returning cards are moves |
| `release` | `count` new jobs enter `inbound.1`, each taking a card from `Module.releaseBox` while any remain, otherwise bare |

**The design's `move` cannot say what moves, so this adds fields:** `{ kind: "move"; station; fromZone; toZone; token: "job" | "card"; cardType?; owner? }`. A job move takes the lowest id job with its card. A card move to a zone attaches to the lowest id job there with no card. A card move from a zone detaches from the lowest id job holding one. Shipping is a move to `shipped`.

**Physical limits, always refused (inferred from slides 27, 28, 29, approved by Sagar on 2026-10-31):**

| Limit | Error |
| --- | --- |
| Only the active station acts | `not_your_turn` |
| The source zone holds nothing to move | `zone_empty` |
| A machine holds one job | `machine_full` |
| A job leaves a machine only through `finish`, so a move cannot beat machine luck or a breakdown | `job_stuck_in_machine` |
| One `finish` try per station per round | `already_tried` |
| A job holds one card. A job goes to a job zone, and a card to a job or a box | `bad_target` |
| A shipped job must have no card, since "you never lose any cards" | `card_would_be_lost` |

**Wrong states allowed:** a skipped step, a job with no card or the wrong card, a card in the wrong box, a job in a machine with no free card used, a job that skips a station or ships early, and too many or too few released. The engine represents all of these, and jobs and cards are still conserved, so `invariant` does not throw and counts are never negative. Batch runs call hooks only and cannot reach them.

## Check round

In plain terms, it plays the same game correctly beside the player's game and finds the first turn where the two boards disagree.

1.  Start a clean copy from the slide setup. It uses the same plant values and the same breakdowns, since machine luck and a chosen breakdown are not mistakes. It ignores everything undone by a rewind.
2.  Walk the turns in order: round 1 Station 3, 2, 1, then round 2, up to the active turn.
3.  For each turn, run `finish`, `start`, `transfer` on the clean copy, and `release` for Station 1. The result is that turn's **correct end state**. Compare it with the player's board at that turn's `endTurn`.
4.  Stop at the first difference. All earlier turns matched, so both boards began this turn the same, and the correct end state is what the rules give from the board this station was handed.

**What counts as the same:** every zone has the same number of jobs, the same mix of cards on those jobs, every box has the same number of cards, and shipped is equal. Job ids, the order of moves and detours do not count, so a player who wanders and ends right is right.

**What it reports:** `{ round, station, zone, expected, actual, rule, text, source }`. It reports the first differing zone, taking the machine, then outbound, inbound and boxes. The rule is the last `RuleEvent` from the correct turn that touches that zone. If none does, the player made a move no rule calls for, and it cites `S.extra_move` (inferred).

*   **Active turn:** it is compared with its correct end state too, and differences read as "still to do".
*   **No difference:** "Correct through round r, Station k".
*   **Example,** CONWIP, round 1: Station 3 finishes and ships, frees the card, and presses Done without starting. Correct: `machine.3` holds 1, `inbound.3` holds 0. Actual: 0 and 1. Report: "Round 1, Station 3. The machine should hold 1 job and holds 0. CW.start, slide 34, step 2."

## Points for Sagar

**Decisions:**

1.  **Decided by Sagar, 2026-10-31:** the `move` fields, `Module.releaseBox`, `ordersWaiting: null` and the physical limits above are approved.
2.  **Decided by Sagar, 2026-10-31:** `Check round` walks from the start of the game to the first mistake, as written, and does not check only the current round. The cost is that an old mistake stays reported until rewound.
3.  **Decided by Sagar, 2026-10-31:** `Check round` compares counts rather than job identity, although slide 27 says to treat every penny as unique, since the engine chooses which job moves.

**Contradictions found:**

1.  The design's `move` has no source zone or token, so it cannot express free moves. Filled in above.
2.  The design says `transfer` does "ship, collect and return cards". Slides 28 and 31 and the probe return the old card in `start`. This spec follows the slides and the probe.
3.  The validator caps horizon at 100,000 rounds, while the course robustness sweep runs 200,000 and item 42's simulation check uses that setting on the engine. **Decided by Sagar, 2026-10-31:** scenarios people type keep the limit, and that built in check calls the engine directly and skips the validator.
4.  The design's batch start has every CONWIP card free. `probe/round_contract.py` below 7 cards starts with jobs already in Station 1's pile. Under literal this runs one round behind the probe, with equal long run output. Scratch runs reached W/6 and W/3 from the batch start. I follow the design, so fixtures must state the start they use.
