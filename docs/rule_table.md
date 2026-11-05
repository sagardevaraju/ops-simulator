# Rule Table: Week 2 Penny Exercise

Source deck: `references/slides/Class 02 Instructor MRP and Kanban v3.pptx`, with plain text in `references/text/`. Each rule cites a slide or is marked inferred. Executable traces are in `probe/slide_rules.py`. Sagar still needs to check the first 8 rounds of each trace by hand.

## Shared rules

| Rule | Source |
| --- | --- |
| Three stations act in the order 3, 2, 1 each round | Slides 28, 31, 34, 37 |
| Machine 2 can break down, and its current job stays stuck | Slides 29, 32, 35, 38 |
| A station has one job in process, which finishes at the start of its next turn | Inferred from the starting positions and "Finish jobs in process" |
| Steps run in the listed order within a station's turn | Inferred from the numbered steps |

## 1 card (slides 22, 30, 31)

**Card ownership:** a station owns the cards on the job in its machine and on finished jobs waiting in the next station's inbound pile. The card returns to the owner when the next station takes that job. This follows slide 22 and slide 31, step 2. Iravani, section 15.9.3, describes the same loop: cards on parts in a stage's output buffer return to that stage's post when the next stage takes them.

| Position at the start (slide 30) | Card belongs to |
| --- | --- |
| Station 1 inbound, 3 pennies | Raw material loop (inferred, slide 31 says Station 1 gets pennies with free cards) |
| Station 1 in process | Station 1 |
| Station 2 in process | Station 2 |
| Station 3 inbound, 1 penny | Station 2 |
| Station 3 in process | Station 3 |

Cards by loop: raw 3, Station 1 has 1, Station 2 has 2, Station 3 has 1. Total 7.

Steps: finish and move the job with its card. If a card is in your box and inbound stock exists, start a job with your card and return the old card upstream. Then Station 3 ships finished jobs and frees their cards, and Station 1 brings in pennies for free cards.

## 2 card (slides 26 to 28)

Starting position is on slide 26, with 12 cards in total. Steps: finish to your outbound pile. With a free P card and inbound stock, start a job and free its M card. With a free M card, collect from the previous outbound pile and leave its P card behind. Then Station 3 ships from outbound and frees the P card, and Station 1 brings in pennies for free M cards.

## CONWIP (slides 33, 34)

Starting position is the same as 1 card, with 7 cards. The card stays with the penny through the whole line. Finish and move on, start from inbound if possible, Station 3 returns the card to the front, and Station 1 brings in pennies for free cards.

## MRP (slides 36, 37)

No cards. Finish and move on, start from inbound if possible, then Station 1 releases new pennies by schedule.

**Schedule reading (best reading, inferred):** the list on slide 37 is one release amount per round for 8 rounds: 4, 2, 2, 1, 4, 4, 4, 4. Nothing says it repeats, so releases stop after round 8.

That is 25 pennies against capacity for 8. This is taken as deliberate, not an error: a schedule fixed in advance ignores capacity (Week 04 slide 52: push controls release and observes WIP), and slide 38 asks where inventory piles up. By literal trace, Station 1 holds 21 pennies at the end of round 8.

## What the literal traces show

| System | Long run output per round | Note |
| --- | --- | --- |
| CONWIP, 7 cards | 1.0 | |
| 1 card, slide cards, 7 cards | 0.5 | Stations 1 and 3 each take 2 rounds to reuse their one card |
| 1 card, 1 extra card at Station 1 | 0.5 | Station 3 still limits output |
| 1 card, 1, 2, 2, 2 cards, 7 in total | 1.0 | The same 7 cards as the slide, placed differently |
| 1 card, 2 cards at Stations 1, 2 and 3, with 2 or 3 raw cards | 1.0 | 8 or 9 cards |
| 2 card, slide cards, 12 cards | 0.5 | After a faster start from the initial stock |
| 2 card, one Station 1 move card changed to a production card, 12 cards | 1.0 | Same card total |

**Raw process time:** under literal CONWIP, output is W/6 up to 6 cards, then 1.0 per round. A job takes 5 rounds from start to ship and 6 from release to ship, since a released job waits a round in Station 1's inbound pile.

**Correction:** the earlier `probe/penny_probe.py` and `probe/probe2.py` ran Station 3 and Station 1 steps in a different order than the slides. Their T0 of 5 and the result that moving one card doubles 1 card output do not hold under the literal rules. All six single moves from the slide's 1 card placement stay at 0.5. In 2 card, one such change does double output, as the table shows.

**Teaching use:** hand play follows the literal rules, because slide 29 asks whether a lack of cards ever stopped you from acting. Under literal rules, Stations 1, 2 and 3 each need at least 2 cards in 1 card, because of two separate reasons: the turn order 3, 2, 1 holds up Stations 1 and 2, and Station 3 starts before it frees its card. The raw loop needs only 1. `probe/round_contract.py` checks this at capacity 1 with no randomness. Changing only the turn order or only when cards are freed rarely helps, because each fixes different loops. So the app must never imply that CONWIP doubles output. Random behavior is still to be tested at the gate.

**Reading:** slide 31 says "free move cards" although the same slide says there is one card type. This table reads it as free cards.

## Check round in hand play

`Check round` follows "Check round" in `docs/module_contract.md`. These refinements are not on any slide. They decide which rule a finding cites and when it counts as a mistake, and are in `src/board/checkRound.ts`.

| Rule | Source |
| --- | --- |
| When Station 1 brings in a different number of jobs than the rules allow, a finding at Station 1's inbound pile or a card box cites the release rule, not start, although start also touches the pile | Inferred |
| When the rules bring in no job and the player brings one in anyway, no release event fires, so the finding cites the method's own release rule, such as `CW.release` | Inferred, approved by Sagar on 2026-11-04 |
| A job brought in beyond what the rules allow is a mistake on the turn it happens, even while that turn is still open, since no later step can undo it. Other differences on the open turn stay "still to do" | Inferred, approved by Sagar on 2026-11-04 |
| When a machine holds a job the rules did not start, Check round cites the method's start rule rather than the finish that emptied the machine. Example: 1 card, Station 3 ships, which frees its card, then starts a job on the same turn | Inferred, ASSUMED under Sagar's instruction of 2026-10-31, not read by him |
| The coach points only at steps still open in the literal order. Once a later step is taken, an earlier one has passed, even if the board now allows it, as a card freed by shipping cannot start a job that turn. A machine that is down is not asked to finish | Inferred from the numbered steps on slides 28, 31, 34 and 37. ASSUMED under Sagar's instruction of 2026-10-31, not read by him |

## The engine modules for 1 card, 2 card and MRP (added 2026-11-04)

`src/methods/kanban1.ts`, `src/methods/kanban2.ts` and `src/methods/mrp.ts` follow the rows above and "The four methods" in `docs/module_contract.md`. `tests/methods/modes.test.ts` compares them round by round with traces recorded from `probe/slide_rules.py` and `probe/round_contract.py` by `src/checks/fixtures/generate_mode_traces.py`, and checks the throughput table above on the TypeScript engine. Nobody has checked the traces by hand, so each says `checkedBySagar: false`. These readings are not on any slide. Each is ASSUMED under Sagar's instruction of 2026-10-31, not read by him.

| Reading | Source |
| --- | --- |
| A card taken off a job, at start or when shipped, goes to its own owner's box, so a card from a wrong board goes home rather than to the station acting | Inferred. On a board played by the rules it is the box the slides name |
| A station starts or moves work only with its own cards. A stray card from another loop in its box does not count | Inferred, from slide 22: each card belongs to one loop |
| 1 card with fewer than 3 raw cards starts with one job in Station 1's pile per raw card | Inferred, as `probe/slide_rules.py` |
| 2 card with fewer than 4 Station 1 move cards starts with one job in Station 1's pile per move card | Inferred, as `probe/round_contract.py` `two_card_extra_production` |
| 2 card's production card count is its one decision value, and the move cards are a second setting | Inferred, the module contract allows one decision value |
| With an order stream, 1 card, 2 card and MRP release at most the orders waiting | Inferred, as for CONWIP. The engine never releases more |
| MRP's schedule is a list of 1 to 200 amounts, one per round, and none after it ends | Slide 37 for the 8 slide amounts. The length limit is inferred |
| Batch start for every card method: an empty line with every card free in its owner's box | `docs/module_contract.md`, "Batch start" |

**Push in hand play (inferred):** no slide gives push a hand start, so it uses MRP's, the slide 33 places with no cards, and the slide rate of one job a round (Week 04, slide 52: control release rate). Batch runs and every recorded result are unchanged.

## The simulation mode

The simulation at `#/simulate` adds no rule of its own. Every round is the engine's `runRound`, and the method rules are the modules' own. These choices of plant and timing are not on any slide, and are in `src/ui/simModel.ts`. Each is ASSUMED under Sagar's instruction of 2026-10-31, not read by him.

| Choice | Source |
| --- | --- |
| Three stations, each finishing its job in a round 8 times in 10, the decision game's base plant | Inferred |
| Orders arrive at random, at most one a round, at the rate the instructor picks, and every line in a comparison gets the same orders and breakdowns from the same luck | Inferred |
| The literal hand off, as in hand play | Inferred, the same as hand play under "What the literal traces show" |
| A breakdown's chance is per machine per round, in four plain steps from never to about once every 20 rounds, and its length is 1 to 20 rounds | Inferred |
| Orders and breakdowns changed mid run apply from the next round's start, where the engine reads them. A change of method or its params restarts the run, since the cards and jobs already on the floor belong to the old setup | Inferred |
| Take down and Bring up use the engine's `holdStation` between rounds. `runRound` applies its actions list with the same function once a round's work is done, so the state is the same as the press in the last round's list, and it takes effect at the next round's start. `tests/ui/simModel.test.ts` checks the hashes are equal | Inferred |
| In group hand play a hold is signed by its station, not by the player's seat, so whoever runs the station brings it back up, even after stations are dealt again when a teammate joins. Only the station's player can send it | Inferred |
| The simulation starts 1 card at 3 raw cards and 5 at each station, and 2 card at 2, 3 and 3 production cards and 2, 3 and 3 move cards. On this plant, at the default orders of 0.60 a round, the slide's cards finish only about 0.35 (1 card) and 0.39 (2 card) jobs a round, measured over 4,000 rounds and 6 lucks, so orders pile up without end. These starts keep up, as CONWIP's 12 do. `tests/ui/simModel.test.ts` pins both facts | Inferred, the same reason as CONWIP's 12 cards |
| MRP keeps the slide's 8 round plan, 4, 2, 2, 1, 4, 4, 4, 4, and the engine gets it repeated to the 200 rounds the catalog allows. After round 200 the engine's own rule lets nothing new in, and the sentence under the board says the plan ran out | Inferred. The repeat is a choice of param, not a rule |
