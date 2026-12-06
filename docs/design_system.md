# Design system

The visual direction for the Push and Pull Production Control Simulator, and the tokens and components that carry it. The tokens live in `src/ui/styles.css`. The working reference is `spike/style_showcase.html`, run with `npm run dev` and opened at `/spike/style_showcase.html`. Screenshots of it at 1440 and 390 pixels wide, in both themes, are written to `docs/design_screens/` by `spike/screenshot_showcase.mjs`. Git does not track that folder. Every screen built after this inherits these rules.

## The direction: shop floor signage

A real factory floor is designed to be read from across a room by someone in a hurry: painted lanes, hazard stripes, Andon lamp stacks, stamped nameplates, kanban cards on a board. That is the vocabulary here. It fits a game about a production line, it is honest about the subject, and it gives practitioners something they recognize rather than a dashboard with a factory theme painted on.

Three choices carry it:

1. **Plates and nameplates, not cards.** Structure comes from rules and stamped labels. A section opens with a 2 pixel ink rule and its heading. Controls and results sit on a white plate with one hairline border. Not every block is a plate, so plates mean something.
2. **One signal.** Signal yellow is the only loud color. It marks the one primary action on a screen, the chosen segment, the slider grip and the player's own row. Everything else is ink, steel and concrete, so the yellow is never lost.
3. **The floor is the hero.** Machines are slate steel with a hazard stripe at the base. Jobs are kraft crates. Cards are blue card stock with a punched hole. Queues lie flat in rows of five. The 3D board in Three.js follows the same materials, so the chart, the form and the floor feel like one object.

Light is the day shift: concrete floor, white plates, near black ink. Dark is the night shift: blue black with the same yellow and the same crates. The user's system preference applies unless `data-theme` on `<html>` says otherwise, and `color-scheme` follows it so native parts such as scrollbars and date pickers match.

What it avoids on purpose: cream and terracotta, tracked out capital labels, identical rounded cards with the same soft shadow, gradients as decoration, a monospace face for data, and arrows appended to buttons.

## The words

The plant is fixed. The plan figure is what may be wrong. Every screen frames it that way, because that is the lesson: the player commits against a plan figure that may be up to 20% off, and the reveal leads with how far off the plan was. So the reveal's largest number is the planner's error ("5% high", `.numeral-xl`, 56 to 64 px), its heading adds the two figures ("The plant could do 0.76, the plan said 0.80"), and the score comes after at `--text-2xl`. "Run again on a new plan figure", "this plan, 5% high", "next plan". Never "hidden plant" or "new plant".

Positive error means the plan was high, so the plant can do less than the plan said. The error is on one base everywhere, percent of plan: (plan minus capacity) over plan, the `plannerError` function in the showcase script. The reveal's numeral, the legend's "this plan" entry, the attempt chip and the guard rail's x values all come from it.

The objective covers floor work and output only, by design: orders exceed capacity on every plan in the decision game, so every customer wait grows. The verdict sentence says so, and the wait column leads with its growth rate ("+0.22 per round") with "grows, from the backlog" on the interval line, so "met" never sits beside a bare "grows".

Under a cap, floor WIP can never exceed the cap. When the cap lever is in play the floor WIP prediction field clamps its maximum to the cap and its hint says why. The sample predicts 12 under cap 12.

Customer wait is the engine's definition in `src/core/metrics.ts`: ship round minus order arrival round, averaged over the jobs that ship in the window. Its column is labelled "Customer wait, order to shipment". For release on arrival it equals the floor time, so on a growing floor it grows too. It is never 0.

One phrase for the ceiling everywhere: the ceiling is what could ship at that plan, orders or capacity, whichever is less. Every surface says "share of the ceiling", and the definition appears once in the guard rail notice and once in the reveal's header ("ceiling 0.76: orders or capacity, whichever is less"). Orders follow the plan at 1.1 times, so a low plan also means fewer orders, and the ceiling moves with the plan along the guard rail's x axis.

Push at plan ships a little under capacity at a finite horizon, and the reveal says why in the engine's own terms, from section 7 of `docs/mapping_outputs.md`: with balanced stations, the second and third sit at exactly 100% load and still idle by chance, and the shortfall shrinks with run length, about as one over the square root of the rounds (0.7924 at 5,000 rounds and 0.7972 at 40,000 on the base plant). The sample's 0.752 against 0.76 at 5,000 rounds matches that ratio. Breakdowns are never blamed for it.

Intervals come from one spread model in the sample, shared by the table and the guard rail bands: output plus or minus 0.012, and floor WIP plus or minus 2.4 near capacity (a plan 5% low) narrowing to 0.5 far below it (a plan 20% low). A point that is arithmetic has no band: a rate below capacity ships its rate, and a cap pinned at its cap holds the cap. Cap bands are clipped at the cap and output bands at 1.

**The showcase's sample numbers come from one small model in `spike/style_showcase.ts`**, `sample`, so the rows agree with each other: plan 0.80, capacity 0.76, orders at 1.1 times plan, a horizon, and for each choice a sample output and either a floor WIP level or a release rate. Everything else is arithmetic on those: share is output over the ceiling, floor growth is release minus output, order to shipment wait grows at (orders minus output) over output, so equal outputs against equal orders show equal growth, and the score is 100 minus the mean absolute percent error of the two predictions. Real results come from the engine, and these are marked sample.

## Type

Two families, both under the SIL Open Font License 1.1, bundled in `src/ui/fonts/` with their license texts beside them. Nothing loads from a third party at runtime.

| Role | Family | Why |
| --- | --- | --- |
| Display, numbers, units, buttons, labels, chart axes | Archivo, variable, weight 100 to 900 and width 62% to 125% | A grotesque built for signage. The width axis gives headings a slightly wide stance and big numerals a condensed one, from one 90 KB file |
| Sentences, hints, table text | Atkinson Hyperlegible Next, variable, weight 200 to 800, with italic | Designed by the Braille Institute for legibility. Distinct letterforms stop 1, l and I or 0 and O from being confused, which matters in a game about counting |

Scale, in rem: 0.8125, 0.875, 1, 1.125, 1.375, 1.75, 2.25, 3. Body is 1 rem at line height 1.5. Headings use Archivo at 700 or 800 with tight tracking and line height 1.1. Measure is 68 characters. A page has one `h1`. Display sized text that is not the page heading uses `.display`.

Numbers that are data always sit in Archivo with `font-variant-numeric: tabular-nums`, through `.num`, `.numeral`, `output` or `td.num`. Units and interval lines (`.unit`, `.interval`) are also Archivo, so the zeros in "0.72 per round, 0.90 of plan" match the number beside them. The big numeral is Archivo at 800, width 90%, with its unit beside it at small size in muted color. Numbers inside prose stay in the body face.

Never set labels in capitals. Sentence case everywhere, including buttons.

## Color

Tokens are custom properties on `:root`, redefined for dark under `:root[data-theme="dark"]` and under `prefers-color-scheme: dark` when no theme is forced.

### Surfaces and ink

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | #e8ebe6 | #111820 | Page |
| `--surface` | #ffffff | #19222b | Plates, inputs |
| `--raised` | #f4f6f2 | #222d38 | Sunken plates, hover |
| `--sunken` | #dfe3dd | #0d1319 | Slider tracks, segmented control well |
| `--ink` | #15191d | #eef1ea | Text, rules, count badges |
| `--muted` | #555d64 | #a6afb6 | Secondary text, axes |
| `--border` | #c9cfc8 | #36434e | Hairlines, grid lines |
| `--border-strong` | #767f7b | #7d8b96 | Input borders, at least 3 to 1 on every surface |

### Signal and Andon

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--signal` | #f5c518 | #ffd23f | Primary action, chosen segment, slider grip, your row |
| `--run` | #166b38 | #3dd47e | Running, met, measured |
| `--amber` | #8a5a00 | #f3b23a | Starved or blocked, exploratory |
| `--down` | #b5221a | #ff6e62 | Down, failed, errors |
| `--focus` | #1c57c9 | #73acff | Keyboard focus ring |

Each status color has a `-fill` for tags and notices, chosen so the text token passes 4.5 to 1 on it. Andon colors mean status only. They never stand for a method.

The lamps in the floor drawing have their own tokens, because they sit on a dark housing: `--lamp-housing` #2b343c by day and #3a4650 by night (1.5 to 1 against the night floor, so the stack reads as a solid), `--lamp-run` #3ad46f, `--lamp-amber` #ffc23a, `--lamp-down` #ff6b5e, and a flat grey `--lamp-off` for an unlit lamp, #8a96a0 by day (4.2 to 1 on its housing) and #7b8893 by night (2.7 to 1, unlit so no requirement). Lit lamps measure 5.1, 6.2 and 3.6 by day and 5.0, 6.0 and 3.5 by night against their housing, so the lit one reads at 3 to 1 or better in both themes.

The slider's filled track is `--range-fill`: ink by day, `#7d8b96` by night (5.3 to 1 on the track well, and the signal grip stands out from it at 2.4 to 1 rather than vanishing against near white).

### Methods

Each method has a hue, a line pattern and a marker. Color is never the only cue.

| Method | Light | Dark | Line | Marker |
| --- | --- | --- | --- | --- |
| Push, a release rate | `--push` #b64603 | #ff9052 | Solid | Triangle |
| CONWIP, a card cap | `--conwip` #1c57c9 | #73acff | Dashed | Square |
| Kanban, cards per loop | `--kanban` #0a6f61 | #45cebc | Dash and dot | Circle |
| MRP, a schedule | `--mrp` #6b3dcc | #b9a2ff | Dotted | Diamond |

Push orange against CONWIP blue is the pair that stays apart under deuteranopia, protanopia and tritanopia. Kanban teal and MRP violet sit on the other diagonal of that space. Release on arrival is a push setting, so it takes the push hue with the chip text saying so.

### Floor materials

`--crate` #c8955a with `--crate-top` and `--crate-edge` for the oblique faces, every face outlined in the edge color, `--card-stock` #2f6fd6 for production cards and `--card-stock-move` for move cards, `--steel`, `--steel-light` and `--steel-dark` for machines, `--floor-paint` for the floor and `--floor-label` for the muted floor text (6.0 and 7.5 to 1 on the floor). Dark mode lifts `--steel-dark` to #4d5a67 so machine frames separate from the floor at 2 to 1.

### Contrast, checked

WCAG 2 ratios computed from the hex values above with `contrast2.mjs` style arithmetic (relative luminance, ratio of the lighter plus 0.05 over the darker plus 0.05). AA is 4.5 for text and 3 for lines and controls.

| Pair | Light | Dark |
| --- | --- | --- |
| Ink on page | 14.7 | 15.7 |
| Ink on surface | 17.7 | 14.1 |
| Muted on surface | 6.7 | 7.2 |
| Muted on page | 5.6 | 8.0 |
| Border strong on surface | 4.1 | 4.6 |
| Border strong on page | 3.4 | 5.1 |
| Signal ink on signal yellow | 10.8 | 12.2 |
| Run text on surface | 6.6 | 8.4 |
| Run text on run fill (tag) | 5.7 | 6.5 |
| Amber text on surface | 5.9 | 8.6 |
| Amber text on amber fill (tag) | 5.2 | 6.9 |
| Down text on surface | 6.6 | 5.9 |
| Down text on down fill (tag) | 5.6 | 5.1 |
| Push text on surface | 5.4 | 7.2 |
| Push text on push fill (chip) | 4.8 | 5.8 |
| CONWIP text on surface | 6.5 | 7.0 |
| CONWIP text on CONWIP fill (chip) | 5.3 | 5.8 |
| Kanban text on surface | 6.1 | 8.3 |
| Kanban text on kanban fill (chip) | 5.3 | 6.4 |
| MRP text on surface | 6.6 | 7.4 |
| MRP text on MRP fill (chip) | 5.4 | 6.5 |
| Push line on page | 4.5 | 8.0 |
| CONWIP line on page | 5.4 | 7.7 |
| Crate fill on page, not relied on | 2.2 | 7.8 |
| Crate edge on crate fill, the outline that carries each face | 3.1 | 4.4 |

Every text pair, including every tag and chip on its own fill, passes AA in both themes. The crate's fill against the light floor is below 3, so every face of a crate, the front, the top and the side, is outlined in `--crate-edge`, and the outlines carry the oblique faces. A queue never relies on the crate's fill alone.

## How a color blind user reads the screen

**Push from a cap.** Three cues agree on every surface. The chip carries a marker and the words "release rate" or "card cap". The chart line is solid for a rate and dashed for a cap, with triangle and square markers drawn on the data points. The legend repeats both, with its words in ink and only the swatch and marker in the series color. A player who cannot see orange from blue still reads the triangle, the dashes and the word.

**A queue.** Crates lie flat in rows of five with a gap, so 12 is five, five and two, and subitizing does the work. Each row behind steps back and up by a full crate, so no row hides more than the bottom quarter of the row behind it. That is a rule for the 3D board too. Every queue has a count badge in ink on light, or light on ink, always on. Crates have an ink outline and a stencil ring, so adjacent crates separate without hue. The board's acceptance test under Goals in the design still applies: within 2 jobs on a queue of 12 or fewer at 375 pixels wide with numbers hidden, and the badge always visible with numbers on.

**Status.** Andon lamps use position as well as color: red at the top, amber in the middle, green at the bottom, as on a real lamp stack, and the lit one gets a glow ring (the `.andon` dot's ring, and the larger translucent disc behind the lit lamp in the drawing). In text, the `.andon` dot always sits beside a word.

## Spacing, radius and elevation

Space is a 4 pixel grid: `--s-1` 4 through `--s-16` 64. Plates pad 20, sunken plates 16. Sections stack at 32. The page gutter is 16 and never less than the device's safe area.

Radius says what a thing is. Controls are 8 (`--r-2`). Plates are 14 (`--r-3`). Tags and small marks are 4 (`--r-1`). Count badges and chips are pills. Nothing else is rounded.

Elevation is nearly flat. A plate has one hairline border and a two part shadow that reads as the plate sitting on the floor. Buttons have a 3 pixel bottom edge instead of a shadow, which presses to 1.5 pixels with a 1.5 pixel drop. That is the one tactile cue, and it is the same on every pressable thing. A quiet button, with no border, keeps a dotted underline at rest so it still reads as pressable.

## Motion

| Token | Value | Use |
| --- | --- | --- |
| `--dur-1` | 120 ms | Hover, press, focus, toggles |
| `--dur-2` | 200 ms | Progress bars, panels opening |
| `--dur-3` | 360 ms | A job moving on the board |
| `--ease-out` | cubic-bezier(0.2, 0.7, 0.2, 1) | Default |
| `--ease-settle` | cubic-bezier(0.34, 1.3, 0.64, 1) | A check mark or a crate landing |

Rules:

* Motion answers the player. A job slides because the player moved it, a lamp turns red because a machine broke. Nothing fades or slides in on page load, and nothing loops except the two working indicators: the down lamp's pulse and the loading gear.
* One job moves at a time on the board, in `--dur-3`, then settles. A long queue shows a few crates and a badge, as the design requires, and never animates every crate.
* Charts do not animate series. A new result draws at once.
* Under `prefers-reduced-motion: reduce`, every transition and animation drops to effectively zero, the pulse becomes a steady ring, the gear stops, and the skeleton stops shimmering. On the 3D board, a job appears in its new place with a brief highlight instead of travelling, and smoke and sparks are not drawn.

## Charts, in uPlot

uPlot draws on canvas, so the chart takes its colors from the tokens at build time and is rebuilt when the theme changes. `spike/style_showcase.ts` holds the reference `build()`.

* Axis text is Archivo 12 px in `--muted`. Grid and ticks are `--border` at 1 px. No chart border, no background. uPlot scales fonts by the pixel ratio itself, so sizes are given in CSS pixels.
* Series are 2.5 px. A rate is solid, a cap is dashed `[8, 6]`. Markers are drawn in a `draw` hook: triangles for push, squares for CONWIP, filled in the method color with a `--surface` outline so they sit on top of the line.
* An interval is a band between two hidden series, filled with the method color at about 20% alpha. Every measured series gets a band, and the legend says "95% intervals, 200 replications" or whatever the run used. A series without a band says why in its label.
* Where a quantity grows without limit, there is no level to plot. The region is shaded in `--amber-fill` in the `drawClear` hook, under the series, so no line is painted over. Its label, "push at plan: floor grows, level depends on run length", sits at the shade's right edge on small patches of the same fill, clipped to the shade, so the line for this plan never runs through the words. This is a rule, not a chart trick: it is how the game keeps from claiming a number the record does not support.
* This plan is an ink vertical at its error, dashed 4 on and 4 off, on the plus side when the plan was high, and the legend's `.swatch-plan` uses the same dash. The cursor is a solid `--border-strong` hairline that stays in the plot, so the two are never confused.
* Every chart has a reserved readout strip (`.chart-readout`) between its title and the plot, filled by the `setCursor` hook with the x value in words ("plan 5% high") and both series, named. It is a fixed strip so it never covers the data it reads and nothing jumps. Screen readers get the same words from a visually hidden `aria-live="polite"` region that updates 600 ms after the cursor last moved, so a sweep across the chart is one announcement, not nine. The touch readout needs a check on a real phone before anything is hosted. Headless Chromium only proves the hook fires. Each chart box carries `role="img"` and an `aria-label`, and each chart has a "Show as table" disclosure, at least 2 rem tall, with the same numbers in a `table.results`.
* The uPlot legend is hidden. The legend is HTML with the line pattern (the dashed swatch matches the chart's 8 on, 6 off dash) and the marker shown, words in ink, and the series color on `--series`.
* The x axis for the guard rail is the planner's error from minus 20% to plus 20%, with ticks every 10%, a signed "0%", and a proper minus sign. The axis label is "planner's error, percent of plan". The convention, plus means the plan was high, is stated once in the legend so the label never clips on a phone.
* Each chart draws the objective as a faint dotted reference line in `--muted`, labelled "objective: at least 0.90" or "objective: at most 15.0". The label is painted after the series on a `--surface` patch, on the failing side of its line and at the edge where no series, grid line or plan line runs: right and below for output, left and above for floor WIP. The WIP chart's range runs to 18 so the line sits inside the plot.
* Floor WIP shows one decimal everywhere: the table, the readout, the twin table and the prediction field.
* The legend's band entry shows one swatch per series color and reads "shaded: 95% intervals, 200 replications".
* The "Show as table" twin sits in a `.table-scroll` with short headers ("Rate at plan", "Cap 12") and the full names in its caption, so it never overflows a phone plate. The screenshot script fails if any plate, section or chart overflows with every disclosure open.
* On a phone the readout strip reserves three lines, so the plot never shifts when a value appears.
* Units live in the chart title: "Output" with "share of the ceiling", "Floor WIP" with "jobs, or grows".
* The Summary's live charts on the Watch screen, `liveChart` in `src/ui/charts.ts`, follow these rules with a few of their own. A line that carries two readings, the time on the floor and the time from order, draws the first as the line itself (2.5 px, its method dash, its marker) and the second as a 1.25 px hairline in the same colour with no marker, over a shade of that colour at 16% down to the first. Weight tells the two apart, so the hairline is solid. When Line B shares Line A's colour, its floor line is the short dotted dash with hollow marks, and its hairline takes long thin dashes (7 on, 3 off), which its weight keeps clear of that dotted dash. With no orders waiting the two readings meet and the shade has no width. The captions over the figures lead with the same samples (`liveKey`), on one row each, and the note under them always says what the gap is.
* A second reading never flattens the first: the scale reaches at most 3.4 times the highest own reading, so the line on the floor keeps a quarter of the plot. A second reading past the top leaves the plot there, and a row of small marks pointing up over the plot, in its line's colour, says it runs on above. The figures, the readout and the table always give the true value.
* A live chart's x axis says "Round" in the corner under its y axis, Archivo 600 at 12 px in `--muted`, on the row of the axis numbers, so no chart grows. An axis number keeps 20 px clear of the word. Axis text is 12 px. Dashes are scaled by the pixel ratio, since uPlot hands them to the canvas in device pixels, and the chart is built again when the ratio changes.
* The readout stands between rows of words, never across one. On a big screen it grows down from the tile's top to the first clear space its words fit over. On a phone it stands just over the chart, where the finger is, and grows up. A touch keeps it up until a tap lands elsewhere.
* The Summary's charts share the rail's spare height, up to 96 px, so the rail never scrolls on a big screen. On a short window, before a chart drops under 60 px, the notes under the first two readings give way, then the tiles pack closer and, with two lines, the time tile's chips go, since its captions wear the same marks. The note under the times stays.

## Form controls

All native, all restyled in `styles.css`, so keyboard, screen readers and the phone keyboard behave normally.

* Text, number, select and textarea: 40 px tall, 1.5 px `--border-strong`, radius 8, `--surface` fill. Hover darkens the border to ink, focus swaps it for `--focus` with a soft ring. Number inputs are Archivo with tabular figures. A unit sits inside the field on the right through `.input-unit`.
* Select has an inline SVG chevron, recolored per theme. No third party icon.
* Checkbox and radio are drawn with `appearance: none`: 20 px, checked state fills with signal yellow and an ink mark that settles in with `--ease-settle`. Focus is a solid 3 px `--focus` ring at a 2 px offset, so it reads at 3 to 1 on any surface.
* Range: a 6 px track that fills in ink up to the value, a 24 px square grip in signal yellow with a bottom edge, an ink notch on the track at the plan value, and a scale row under it whose plan label sits exactly under the notch. The grip's centre travels from half a grip in to half a grip from the end, so the notch and the label are placed on that travel from `--plan-frac` on the lever, not on the raw track width. Focus shows one ring, on the grip only. The `--fill` custom property is set by script. The lever not in play gets `.is-off`: it collapses to one line, "Release rate: not in play", with its input disabled, so the form shows one decision.
* Segmented control (`.seg`) is a group of native radios with `role="radiogroup"`, each radio filling its label so the whole segment is the hit target. Segments are 36 px tall on their own and a full 40 px control height inside a field, where the control fills the row and shares it evenly. A lever choice is a `fieldset.field` with a `legend`, so the group has one name. `.field` and `.seg-host` are inline size containers, and below 360 px of container width a `.short` word replaces the `.full` label, with the full name on the input's `aria-label`.
* Label and value pairs that must stay paired on a phone use `dl.facts`, a two column grid.
* Number inputs carry `inputmode="decimal"` or `"numeric"`. A code input carries `inputmode="text"`, `autocomplete="off"` and `spellcheck="false"`. A field shows its unit once, inside the input, never also in the label. Placeholders use `--muted`, which passes 4.5 to 1.
* A field in error carries `aria-invalid` on the input only, which gives it a `--down` border and ring, turns the field's label red through `.field:has([aria-invalid="true"])`, and sits above a sentence in `.error-text` that says what to do. On focus the red border stays and the focus ring appears outside it.
* Buttons: `.btn` is the plate button, `.btn-primary` is signal yellow, `.btn-quiet` has no border and a dotted underline, `.btn-danger` is outlined in `--down`. One primary per screen, and below 480 px a large primary spans the full width. Disabled is 45% opacity with the cursor saying so. `.is-loading` hides the label, shows a ring at full color, and carries `aria-disabled` and `tabindex="-1"` so it leaves the tab order.
* Under `forced-colors: active` the chosen segment, the checked checkbox and radio, the primary button, the slider grip and the player's row bar (with `forced-color-adjust: none` on the cell) take the system Highlight and Button colors, so the state survives Windows high contrast. The loading ring keeps a GrayText edge with a ButtonFace top. Method markers, Andon dots and legend swatches also keep their drawn shape and color, since they carry meaning.
* An `output` puts a space before its unit ("12 cards"), so a screen reader never runs them together.

## Tables

`table.results` has a visually hidden `caption`, `scope="col"` on every header, a ruled head, right aligned numbers in Archivo, units on a second line of the header (the wait column's reads "order to shipment, rounds, or growth per round"), and an interval line under each value capped at 20 characters so a long note wraps instead of widening the table. Only intervals wrap. Your row is a 10% signal tint with a signal rule above and below and a 3 px bar on the left.

Below 820 px a table with `.stackable` turns each row into a record: the chip with its verdict beside it, then the four numbers in a two by two grid, each with its label from `data-label` and its interval under. The header is visually hidden but still read. Nothing scrolls sideways and no number is cut.

An attempt that has not happened yet is a `.chip-pending`: muted words, dashed edge, full opacity.

## States

Every screen has these three, and no screen shows raw error text.

* **Loading:** a sentence that says what is running and how far it is, a `progress` element, and a skeleton of the shape to come. The gear turns unless motion is reduced.
* **Empty:** a dashed plate with a heading, one sentence that says what to do, and the primary action.
* **Failure:** a plate with a 6 px `--down` left edge, a heading in `--down` with the lamp, a sentence that says what happened and what the player keeps, a primary retry and a secondary way on, and the technical detail behind a `details` disclosure. A live failure carries `role="alert"`. A static sample does not.

Evidence words are tags, so a reader sees how much to trust a number: `measured` in run green, `arithmetic` in CONWIP blue, `exploratory` in amber, `failed its test` in down red, and `sample` as a dashed outline for anything not from the engine. Every number in the showcase carries `sample`, and so do the button and state sections.

## The factory floor

The 3D board follows these, and the static drawing in the showcase is the reference for proportion and material.

* **Machines** are slate steel blocks with a lighter top face and a darker right face, a hazard stripe at the base, a stamped nameplate on the floor in front ("Station 1" in ink, "press, running" in `--floor-label`) and an Andon lamp stack on the right: a 22 by 62 housing with three 14 unit lamps, red at the top. Station 1 is a press with a ram, Station 2 a robot arm on a faced column, Station 3 a packer with a hood. Every solid gets the same three face treatment, and nothing on a machine is yellow except the hazard stripe, so yellow keeps meaning signal.
* **Jobs** are kraft crates with an ink edge and a stencil ring. A job inside a machine sits on the machine's bed. A job carrying a card shows the card tag at its corner.
* **Cards** are blue card stock with a punched hole and a white stripe. Move cards in 2 card kanban are a lighter notched card with a hatched strip, so the two types differ in shape and pattern, not only in tint. Free cards sit in a tray on the floor lane below the station's nameplate, with "2 of 20 free", where the player's eye lands after the station name.
* **Queues** lie on a buffer table in rows of five, front row first, each further row stepped back and up by a full crate height. No row may hide more than the bottom quarter of the row behind it. A count badge floats above the table. Past the badge limit the board shows a few crates and the number, never a tower.
* **Breakdowns:** the red lamp lights and pulses, and a red tag on the floor says "Down, 2 rounds left". The machine itself does not change color, so the scene stays calm and the lamp does the signalling. The 3D board may add smoke as a particle effect. The flat drawing does not, since flat puffs read as clip art.
* **Shipping** is a roller dock door with a hazard strip, an outbound pallet of crates in front of it, and a count badge. Raw stock is a pallet of crates labelled "always available" when the setting says so.
* Numbers, nameplates and tags are HTML over the canvas in the real board, so they stay sharp on a phone and readable by a screen reader.
* **Below 1000 px** the drawing's own text, badges, down tag and tray hide, because on a tablet they would render under 12 px, and an HTML strip under the drawing (`.floor-labels`) carries the nameplates, the down tag and the counts at 13 and 14 px. The screenshot script measures every rendered floor text at 768 and 820 and fails under 12 px.
* **On a phone** (720 px and below) the drawing fits the three stations with their lamps (drawing units 130 to 900) to the screen width and shows units 92 to 340 tall, so nothing a player needs is cut off or faded. Raw stock and the dock sit one swipe away on each side, with a 1 rem fade on both edges and a hint saying so. The real board does the same: camera on the three stations, words in HTML.
* **The lane** is the one yellow on the floor that is not a signal. A painted lane on a real floor is yellow, and it stays yellow here at 80% so the signal stays brighter. This is the recorded exception to "one signal".

## Art and font licenses

| Asset | Source | License |
| --- | --- | --- |
| Archivo | Omnibus Type, via Google Fonts, `@fontsource-variable/archivo` 5.3.0 | SIL OFL 1.1, text in `src/ui/fonts/LICENSE-Archivo.txt` |
| Atkinson Hyperlegible Next | Braille Institute, via Google Fonts, `@fontsource-variable/atkinson-hyperlegible-next` 5.3.0 | SIL OFL 1.1, text in `src/ui/fonts/LICENSE-AtkinsonHyperlegibleNext.txt` |
| Floor drawing, crate, card, lamp and gear icons | Drawn for this project in `spike/style_showcase.html`. Decorative inline copies carry `aria-hidden` | Part of this repository |
| uPlot | Leon Sorokin, npm `uplot` 1.6 | MIT, bundled |

Any model pack or icon added later gets a row here before it is used.

## Dark only, set by Sagar on 2026-11-03

The site always uses the night tokens. `src/entries/main.ts` sets `data-theme="dark"` at startup, `index.html` carries it before the first paint, there is no theme switch in the header or in hand play, and no choice is saved. The 3D stage always uses its night palette. The light tokens stay in `styles.css` and the showcase, unused by the site, until Sagar brings the day theme back.

## Added with the first screens

*   **Legend toggles.** On the experiment screen each legend entry is a checkbox that shows or hides its series. Its checked state is ink, not signal, so the yellow stays for the one primary action. Variants of one method differ by marker fill (filled or hollow) and dash, as well as by name: release on arrival is dotted with a downward triangle, a cap rescaled by the error is a short dash.
*   **Level states in a table.** A settled level is a figure with its interval and tag. A growing floor reads "grows +0.0068 per round" in `--amber`. A level that is not yet settled reads "not yet settled" in muted italic, with no number, and the row's note under it says why. Rows group by the point on the sweep axis.
*   **A disabled segment** keeps its radio hidden and dims its label, since the base `input:disabled` rule would otherwise show the radio.

## What is still open

* The 3D board has not been built against this yet. The materials, the row of five rule and the lamp stack are specified here, and the first board screenshots are where the direction gets its real test.
* The graphics gate in `docs/goal.md` still applies before anything is hosted.
