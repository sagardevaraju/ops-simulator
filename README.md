https://github.com/user-attachments/assets/71705870-b65a-4ad7-a0fe-25c4d37ac1e5

<h1 align="center">Hold the Line</h1>

<p align="center">
  <b>A browser game about running a factory line, where starting more jobs doesn't get more jobs done.</b><br>
  Play a small production line by hand, watch push, MRP and card systems run side by side on the same luck, and run it with a whole class.
</p>

<p align="center">
  <a href="https://hold-the-line-beta.vercel.app"><b>Play it live</b></a>
  &nbsp;·&nbsp;
  <a href="https://hold-the-line-beta.vercel.app/#/trailer"><b>Watch the 40 second trailer</b></a>
  &nbsp;·&nbsp;
  <a href="deck/hold_the_line.pdf"><b>Read the slides</b></a>
  &nbsp;·&nbsp;
  <a href="#run-it-locally">Run it locally</a>
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white">
  <img alt="Vercel" src="https://img.shields.io/badge/Vercel-000000?logo=vercel&logoColor=white">
  <img alt="Playwright" src="https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white">
</p>

---

## The idea in one minute

Think of a busy restaurant kitchen. If the front of house keeps sending tickets in whenever an order arrives, the counter fills with half made plates, every dish waits longer, and the kitchen does not cook any faster. A kitchen that only takes a new ticket when a plate goes out serves about the same number of meals, with far less chaos on the counter.

A factory line works the same way. **Push** and **MRP** start jobs on a schedule or as orders arrive, and never look at how full the floor already is. **CONWIP** and **kanban** start a job only when a card is free, and a card comes free only when a finished job ships. The cards cap the work on the floor.

Hold the Line lets you see this happen on one line, run two ways on exactly the same luck.

<p align="center">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/mrp-vs-cards-breakdown.jpg"><img src="docs/readme/mrp-vs-cards-breakdown.webp" alt="Two copies of the same line. Station 3 is broken down on both. The MRP line keeps starting jobs and its first rack is full. The card line has no free card, so its first rack drains to empty and new orders wait outside." width="860"></picture>
  <br><sub>Station 3 breaks down on both lines at the same moment. MRP keeps starting jobs, so its first rack stays full. The card line has no free card, so it starts nothing and the orders wait outside.</sub>
</p>

<p align="center">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/mrp-vs-cards-result.jpg"><img src="docs/readme/mrp-vs-cards-result.webp" alt="The Summary after about 156 rounds. Line A, MRP, has shipped 103 with 46 jobs on the floor. Line B, CONWIP with 12 cards, has shipped 101 with 12 jobs on the floor." width="860"></picture>
  <br><sub>About 156 rounds later, on the same luck. This is one run.</sub>
</p>

Here is that one run on the same luck, next to the average of 2,000 runs with the same settings, each pair of lines sharing its own luck:

| After 156 rounds | MRP, this run | MRP, 2,000 runs | CONWIP 12 cards, this run | CONWIP 12 cards, 2,000 runs |
| --- | --- | --- | --- | --- |
| Jobs shipped | 103 | 87.8 | 101 | 85.6 |
| Jobs on the floor | 46 | 60.3 | 12 | 12 |
| Time a job spends on the floor | 38.2 rounds | 55.0 rounds | 18.0 rounds | 20.6 rounds |
| Time from order to shipment | 38.2 rounds | 55.0 rounds | 38.7 rounds | 56.5 rounds |

The run in the pictures was a lucky one: MRP shipped more there than in 9 of every 10 runs. Over 2,000 runs the card line holds about a fifth of MRP's work on the floor, and each job spends a little over a third as long there. The last row is the honest part: orders the card line has not started wait outside the floor, so a customer waits a little longer with cards, 1.4 rounds on average. What the cards buy is a calm, predictable floor, not faster delivery.

These settings are an overload on purpose. Orders arrive at 0.95 a round, which is 139% of what the line can finish, so neither line keeps up and both piles keep growing. A sweep of order rates from 59% to 139% of capacity finds the same thing below capacity: wherever the cards cut floor time, customers waited longer, and once orders pass what 12 cards can ship, about 87% of capacity, the card line falls behind while MRP keeps up. The [slides](deck/hold_the_line.pdf) show the whole sweep.

The card line also obeys **Little's Law**: in this run it ships about 0.68 jobs a round, each job spends 18.0 rounds on the floor, and 0.68 × 18.0 is about 12 jobs, its card count. Over 20 long runs the match is exact to four decimals. MRP's floor is still climbing, so it never settles into a steady state.

<sub>Settings: orders arrive at 0.95 a round, 139% of capacity, each machine breaks down about once every 30 rounds for 5 rounds, MRP runs the course plan 4/2/2/1/4/4/4/4, and both lines draw the same random luck. The 2,000 run averages come from deck/mrp_vs_cards.ts, with 95% intervals in deck/mrp_vs_cards.json. The sweep comes from deck/load_sweep.ts.</sub>

## The second lesson: a cap is a guard rail

Nobody knows exactly what their line can do. **Plan a shift** asks you to set a pace or a card count without knowing the line's true capacity, then shows what a wrong guess costs.

<p align="center">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/plan.jpg"><img src="docs/readme/plan.webp" alt="From your two tries to what a wrong guess costs. Set a pace 20 percent too fast and the floor never stops filling. 20 percent too slow costs 16 points of output. Off by 20 percent either way, a card cap moves output by 2 points at most and the floor always levels off." width="640"></picture>
</p>

Set the pace 20% too fast and the floor never stops filling. Set it 20% too slow and you give up 16 points of output. Miss the card count by 20% either way and output moves by 2 points at most, while the floor always levels off. The lesson the game argues for: **buy a card cap for its guard rail, not for its WIP saving.** It was tested on 200 fresh runs of a busy line.

## Three ways in

<table>
  <tr>
    <td width="33%" valign="top">
      <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/play.jpg"><img src="docs/readme/play.webp" alt="Play: a three station line run by hand, one station and one move at a time, with the coach explaining each move."></picture>
      <h3>Play</h3>
      Run the line yourself, one station and one move at a time: finish a job, start the next, bring one in. Learn the rules of push, CONWIP, kanban and MRP by playing them, with <b>Check round</b> pointing at the first move that broke a rule.
    </td>
    <td width="33%" valign="top">
      <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/plan-call.jpg"><img src="docs/readme/plan-call.webp" alt="Plan: choosing to cap the floor at 10 cards without knowing the line's capacity, then guessing what will happen."></picture>
      <h3>Plan</h3>
      Commit to a release pace or a card cap without knowing the line's true capacity, predict the result, run it, and compare it with the other way on the same luck.
    </td>
    <td width="33%" valign="top">
      <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/watch.jpg"><img src="docs/readme/watch.webp" alt="Watch: one line on CONWIP with 12 cards, every job carrying a card, cards riding the blue lane back to the post."></picture>
      <h3>Watch</h3>
      Let one line or two run on their own, at four speeds. Every job carries its card, and every card rides the blue lane home when its job ships. A live Summary charts output, work on the floor and time in the system.
    </td>
  </tr>
</table>

## Play it as a class

An instructor starts a class and gets one code. Students join in groups, and each group plays one board together, each person taking their own stations and their own turns. The instructor sees every group's progress in one table, can message any group, and can switch to a projector view for the debrief.

<table>
  <tr>
    <td width="50%" valign="top">
      <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/class-instructor.jpg"><img src="docs/readme/class-instructor.webp" alt="The instructor's screen: one class code, three groups with their round and shipped counts, and a chat with Group 1."></picture>
      <sub>The instructor's screen. Names are made up.</sub>
    </td>
    <td width="50%" valign="top">
      <picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/class-student.jpg"><img src="docs/readme/class-student.webp" alt="A student's board in group play, with the group panel, the latest moves and the group chat showing a message from the instructor."></picture>
      <sub>A student's board, with the group's moves and the instructor's message.</sub>
    </td>
  </tr>
</table>

Solo play runs entirely in the browser and sends nothing anywhere. Group play sends names, moves and chat to a small class server, which clears them every night.

## Is the model right?

A teaching game is only worth playing if its numbers are right, so the engine is checked against sources it was not built from:

* **Conservation.** Every round of every run checks that jobs and cards are neither created nor lost, and no count goes negative.
* **Course laws.** Output never beats the best case of the line, and Little's Law holds on measured job times to within 1%.
* **Hand traces.** CONWIP, both kanbans and MRP match round by round traces from independent Python models in `probe/`.
* **Exact chains.** On the course's five station line, simulated output and work on the floor match exact Markov chains derived by hand.
* **Replays.** A recorded game replays to identical state hashes, so group play stays in step across screens.

The checks run in CI on every pull request, and they also run live in your browser at [`/#/_checks`](https://hold-the-line-beta.vercel.app/#/_checks). Browser tests cover every screen at sizes from a 320 wide phone to a 1920 wide desktop.

## How it's built

| Part | Built with |
| --- | --- |
| Simulation engine | TypeScript, deterministic and seeded, shared by every screen and by the server |
| 3D board | Three.js, with a flat 2D board as a fallback when WebGL is missing |
| Charts | uPlot |
| Site | Vite, plain DOM, no framework |
| Class server | Vercel Functions with a Turso (libSQL) database |
| Tests | Vitest for the engine, methods and server, Playwright for the screens, Python with NumPy for the reference models |

## Run it locally

You need Node 22.13 or later (`.nvmrc` pins 22), and Python 3 for the reference models.

```bash
npm install
```

```bash
npm run dev
```

Solo play, Plan and Watch work straight away. For group play, copy `.env.example` to `.env.local` and start the local class server:

```bash
npm run room:local
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site locally |
| `npm run build` | Type checks, builds the site and compiles the server functions |
| `npm run preview` | Serves the built site |
| `npm test` | Runs the engine, method and reference model tests |
| `npm run test:coverage` | The same, with a 90% branch coverage check on the engine and methods |
| `npm run test:e2e` | Runs the browser tests, after `npx playwright install` |
| `npm run test:api` | Runs the class server tests on a throwaway local database, with no network |
| `npm run lint` | Runs ESLint and checks the import boundaries |
| `npm run typecheck` | Type checks all code, tests and config |

To rerun the reference models behind the design:

```bash
python3 probe/slide_rules.py
```

```bash
python3 probe/round_contract.py
```

## Where things are

| Path | What it holds |
| --- | --- |
| `src/core` | The simulation engine and the plant |
| `src/methods` | Push, CONWIP, kanban and MRP as rules on the engine |
| `src/board` | The 3D and flat boards |
| `src/ui` | Every screen, with the fonts and styles |
| `src/server`, `api`, `db` | The class server, its functions and its schema |
| `src/checks` | The correctness checks shown at `/#/_checks` |
| `tests` | Unit, reference model, server and browser tests |
| `probe` | Independent Python models the engine is checked against |
| `docs/design` | The design, and how the plan got there |
| `docs/design_screens` | Screenshots of every screen, written by the browser tests on each run and kept out of git |
| `deck` | The course slide deck, its builder and the scripts that compute its numbers |

## About

Hold the Line is the final project for **Operations Excellence** in the MEM program at Northwestern University, taught by Prof. Michael Watson, fall 2026. It grew out of the class exercise that runs a production line with coins and paper cards, and turns it into something a class can play, watch and argue about together.

Built by Sagar Devaraju.

## License

Copyright © 2026 Sagar Devaraju. All rights reserved. See [`LICENSE`](LICENSE). The bundled fonts keep their own licenses, the SIL Open Font License, with their texts in `src/ui/fonts/`.
