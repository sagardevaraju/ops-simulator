# Design system

The visual direction for the Push and Pull Production Control Simulator, and the tokens and components that carry it. The tokens live in `src/ui/styles.css`. The working reference is `spike/style_showcase.html`, run with `npm run dev` and opened at `/spike/style_showcase.html`. Screenshots of it at 1440 and 390 pixels wide, in both themes, are in `docs/design_screens/`. Every screen built after this inherits these rules.

## The direction: shop floor signage

A real factory floor is designed to be read from across a room by someone in a hurry: painted lanes, hazard stripes, Andon lamp stacks, stamped nameplates, kanban cards on a board. That is the vocabulary here. It fits a game about a production line, it is honest about the subject, and it gives practitioners something they recognize rather than a dashboard with a factory theme painted on.

Three choices carry it:

1. **Plates and nameplates, not cards.** Structure comes from rules and stamped labels. A section opens with a 2 pixel ink rule and its heading. Controls and results sit on a white plate with one hairline border. Not every block is a plate, so plates mean something.
2. **One signal.** Signal yellow is the only loud color. It marks the one primary action on a screen, the chosen segment, the slider grip and the player's own row. Everything else is ink, steel and concrete, so the yellow is never lost.
3. **The floor is the hero.** Machines are slate steel with a hazard stripe at the base. Jobs are kraft crates. Cards are blue card stock with a punched hole. Queues lie flat in rows of five. The 3D board in Three.js follows the same materials, so the chart, the form and the floor feel like one object.

Light is the day shift: concrete floor, white plates, near black ink. Dark is the night shift: blue black with the same yellow and the same crates. The user's system preference applies unless `data-theme` on `<html>` says otherwise, and `color-scheme` follows it so native parts such as scrollbars and date pickers match.

What it avoids on purpose: cream and terracotta, tracked out capital labels, identical rounded cards with the same soft shadow, gradients as decoration, a monospace face for data, and arrows appended to buttons.

## Type

Two families, both under the SIL Open Font License 1.1, bundled in `src/ui/fonts/` with their license texts beside them. Nothing loads from a third party at runtime.

| Role | Family | Why |
| --- | --- | --- |
| Display, numbers, buttons, labels, chart axes | Archivo, variable, weight 100 to 900 and width 62% to 125% | A grotesque built for signage. The width axis gives headings a slightly wide stance and big numerals a condensed one, from one 90 KB file |
| Sentences, hints, table text | Atkinson Hyperlegible Next, variable, weight 200 to 800, with italic | Designed by the Braille Institute for legibility. Distinct letterforms stop 1, l and I or 0 and O from being confused, which matters in a game about counting |

Scale, in rem: 0.8125, 0.875, 1, 1.125, 1.375, 1.75, 2.25, 3. Body is 1 rem at line height 1.5. Headings use Archivo at 700 or 800 with tight tracking and line height 1.1. Measure is 68 characters.

Numbers that are data always sit in Archivo with `font-variant-numeric: tabular-nums`, through `.num`, `.numeral`, `output` or `td.num`. The big numeral is Archivo at 800, width 90%, with its unit beside it in the body face at small size and muted color. Numbers in prose stay in the body face.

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

### Signal and Andon

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--signal` | #f5c518 | #ffd23f | Primary action, chosen segment, slider grip, your row |
| `--run` | #1b7f43 | #3dd47e | Running, met, measured |
| `--amber` | #946000 | #f3b23a | Starved or blocked, exploratory |
| `--down` | #c4281f | #ff6e62 | Down, failed, errors |
| `--focus` | #1c57c9 | #73acff | Keyboard focus ring |

Andon colors mean status only. They never stand for a method.

### Methods

Each method has a hue, a line pattern and a marker. Color is never the only cue.

| Method | Light | Dark | Line | Marker |
| --- | --- | --- | --- | --- |
| Push, a release rate | `--push` #c44c05 | #ff9052 | Solid | Triangle |
| CONWIP, a card cap | `--conwip` #1c57c9 | #73acff | Dashed | Square |
| Kanban, cards per loop | `--kanban` #0b7a6b | #45cebc | Dash and dot | Circle |
| MRP, a schedule | `--mrp` #6b3dcc | #b9a2ff | Dotted | Diamond |

Push orange against CONWIP blue is the pair that stays apart under deuteranopia, protanopia and tritanopia. Kanban teal and MRP violet sit on the other diagonal of that space. Release on arrival is a push setting, so it takes the push hue with the chip text saying so.

### Floor materials

`--crate` #c8955a with `--crate-top` and `--crate-edge` for the oblique faces, `--card-stock` #2f6fd6 for production cards and `--card-stock-move` for move cards, `--steel`, `--steel-light` and `--steel-dark` for machines, `--floor-paint` for the floor. Dark mode lifts `--steel-dark` so machine frames keep separating from the floor.

### Contrast, checked

WCAG 2 ratios computed from the hex values above. AA is 4.5 for text and 3 for lines and controls.

| Pair | Light | Dark |
| --- | --- | --- |
| Ink on page | 14.7 | 15.7 |
| Ink on surface | 17.7 | 14.1 |
| Muted on surface | 6.7 | 7.2 |
| Signal ink on signal yellow | 10.8 | 12.2 |
| Run text on surface | 5.0 | 8.4 |
| Amber text on surface | 5.4 | 8.6 |
| Down text on surface | 5.7 | 5.9 |
| Push text on surface | 4.8 | 7.2 |
| CONWIP text on surface | 6.5 | 7.0 |
| Kanban text on surface | 5.2 | 8.3 |
| MRP text on surface | 6.6 | 7.4 |
| Push line on page | 4.0 | 8.0 |
| CONWIP line on page | 5.4 | 7.7 |
| Crate on page | 2.2 | 7.8 |

Every text pair passes AA in both themes. The crate on the light floor is below 3, which is why every crate carries an ink edge and a stencil ring, and why a queue never relies on the crate's fill alone. Tags with a colored fill use the darker text token on its own light fill, which stays above 4.5.

## How a color blind user reads the screen

**Push from a cap.** Three cues agree on every surface. The chip carries a marker and the words "release rate" or "card cap". The chart line is solid for a rate and dashed for a cap, with triangle and square markers drawn on the data points. The legend repeats both. A player who cannot see orange from blue still reads the triangle, the dashes and the word.

**A queue.** Crates lie flat in rows of five with a gap, so 12 is five, five and two, and subitizing does the work. Every queue has a count badge in ink on light, or light on ink, always on. Crates have an ink outline and a stencil ring, so adjacent crates separate without hue. The board's acceptance test under Goals in the design still applies: within 2 jobs on a queue of 12 or fewer at 375 pixels wide with numbers hidden, and the badge always visible with numbers on.

**Status.** Andon lamps use position as well as color: red at the top, amber in the middle, green at the bottom, as on a real lamp stack, and the lit one gets a glow ring. In text, the `.andon` dot always sits beside a word.

## Spacing, radius and elevation

Space is a 4 pixel grid: `--s-1` 4 through `--s-16` 64. Plates pad 20, sunken plates 16. Sections stack at 32. The page gutter is 16 and never less than the device's safe area.

Radius says what a thing is. Controls are 8 (`--r-2`). Plates are 14 (`--r-3`). Tags and small marks are 4 (`--r-1`). Count badges and chips are pills. Nothing else is rounded.

Elevation is nearly flat. A plate has one hairline border and a two part shadow that reads as the plate sitting on the floor. Buttons have a 3 pixel bottom edge instead of a shadow, which presses to 1.5 pixels with a 1.5 pixel drop. That is the one tactile cue, and it is the same on every pressable thing.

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

* Axis text is Archivo 12 px in `--muted`. Grid and ticks are `--border` at 1 px. No chart border, no background.
* Series are 2.5 px. A rate is solid, a cap is dashed `[8, 6]`. Markers are drawn in a `draw` hook: triangles for push, squares for CONWIP, filled in the method color with a `--surface` outline so they sit on top of the line.
* An interval is a band between two hidden series, filled with the method color at 20% alpha, labelled in the legend as "95% interval, 200 replications" or whatever the run used.
* Where a quantity grows without limit, there is no level to plot. The region is shaded in `--amber-fill` with the words "floor grows, level depends on run length" in `--amber`. This is a rule, not a chart trick: it is how the game keeps from claiming a number the record does not support.
* The revealed plant is a dashed ink vertical.
* The uPlot legend is hidden. The legend is HTML, with the line pattern and the marker shown, so it is readable by screen readers and matches the chips.
* The x axis for the guard rail is the planner's error from minus 20% to plus 20%, with ticks every 10% and a proper minus sign.
* Units live in the chart title: "Output" with "share of the ceiling", "Floor WIP" with "jobs, or grows".

## Form controls

All native, all restyled in `styles.css`, so keyboard, screen readers and the phone keyboard behave normally.

* Text, number, select and textarea: 40 px tall, 1.5 px `--border-strong`, radius 8, `--surface` fill. Hover darkens the border to ink, focus swaps it for `--focus` with a soft ring. Number inputs are Archivo with tabular figures. A unit sits inside the field on the right through `.input-unit`.
* Select has an inline SVG chevron, recolored per theme. No third party icon.
* Checkbox and radio are drawn with `appearance: none`: 20 px, checked state fills with signal yellow and an ink mark that settles in with `--ease-settle`.
* Range: a 6 px track that fills in ink up to the value, a 24 px square grip in signal yellow with a bottom edge, and a scale row under it that marks the plan value in ink. The `--fill` custom property is set by script.
* Segmented control (`.seg`) is a group of native radios. The chosen one lights in signal yellow with an inset bottom edge. Inside a field it fills the row and shares it evenly.
* A field in error gets `aria-invalid`, a `--down` border and ring, and a sentence in `.error-text` that says what to do.
* Buttons: `.btn` is the plate button, `.btn-primary` is signal yellow, `.btn-quiet` has no border, `.btn-danger` is outlined in `--down`. One primary per screen. Disabled is 45% opacity with the cursor saying so. `.is-loading` hides the label and shows a ring.

## States

Every screen has these three, and no screen shows raw error text.

* **Loading:** a sentence that says what is running and how far it is, a `progress` element, and a skeleton of the shape to come. The gear turns unless motion is reduced.
* **Empty:** a dashed plate with a heading, one sentence that says what to do, and the primary action.
* **Failure:** a plate with a 6 px `--down` left edge, a heading in `--down` with the lamp, a sentence that says what happened and what the player keeps, a primary retry and a secondary way on, and the technical detail behind a `details` disclosure.

Evidence words are tags, so a reader sees how much to trust a number: `measured` in run green, `arithmetic` in CONWIP blue, `exploratory` in amber, `failed its test` in down red, and `sample` as a dashed outline for anything not from the engine. Every number in the showcase carries `sample`.

## The factory floor

The 3D board follows these, and the static drawing in the showcase is the reference for proportion and material.

* **Machines** are slate steel blocks with a lighter top face and a darker right face, a hazard stripe at the base, a stamped nameplate on the floor in front ("Station 1" in ink, "press, running" muted) and an Andon lamp stack on the right. Station 1 is a press with a ram, Station 2 a robot arm, Station 3 a packer with a hood.
* **Jobs** are kraft crates with an ink edge and a stencil ring. A job inside a machine sits on the machine's bed. A job carrying a card shows the card tag at its corner.
* **Cards** are blue card stock with a punched hole and a white stripe. Move cards in 2 card kanban are a lighter notched card with a hatched strip, so the two types differ in shape and pattern, not only in tint. Free cards sit in a tray in front of their station with "2 of 20 free".
* **Queues** lie on a buffer table in rows of five, front row first, each further row stepped back and up. A count badge floats above the table. Past the badge limit the board shows a few crates and the number, never a tower.
* **Breakdowns:** the red lamp lights and pulses, smoke rises from the machine, and a red tag on the floor says "Down, 2 rounds left". The machine itself does not change color, so the scene stays calm and the lamp does the signalling.
* **Shipping** is a dock door with a count badge. Raw stock is a pallet of crates labelled "always available" when the setting says so.
* Numbers, nameplates and tags are HTML over the canvas in the real board, so they stay sharp on a phone and readable by a screen reader. On a phone the board frames the three stations and lets the raw stock and dock sit outside the frame.

## Art and font licenses

| Asset | Source | License |
| --- | --- | --- |
| Archivo | Omnibus Type, via Google Fonts, `@fontsource-variable/archivo` 5.3.0 | SIL OFL 1.1, text in `src/ui/fonts/LICENSE-Archivo.txt` |
| Atkinson Hyperlegible Next | Braille Institute, via Google Fonts, `@fontsource-variable/atkinson-hyperlegible-next` 5.3.0 | SIL OFL 1.1, text in `src/ui/fonts/LICENSE-AtkinsonHyperlegibleNext.txt` |
| Floor drawing, crate, card, lamp and gear icons | Drawn for this project in `spike/style_showcase.html` | Part of this repository |
| uPlot | Leon Sorokin, npm `uplot` 1.6 | MIT, bundled |

Any model pack or icon added later gets a row here before it is used.

## What is still open

* The 3D board has not been built against this yet. The materials, the row of five rule and the lamp stack are specified here, and the first board screenshots are where the direction gets its real test.
* The phone layout of the floor in the showcase scrolls sideways. The real board frames the stations instead, as item 27 in the design plans.
* Independent designer reviews on the Fable model, at desktop and phone widths, have not run on this showcase. The graphics gate in `docs/goal.md` still applies before anything is hosted.
