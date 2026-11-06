# Home page design spec

Route `#/`, `src/ui/home.ts`, styles under `/* Home */` in `styles.css`. Desktop, dark only. `floor.ts` and `floor.svg` leave the home page.

## 1. Direction

The home page is the lesson, running. The hero is a live 3D stage with two copies of the line on the same luck, push on top and CONWIP below. Orders come in faster than the line can finish, so the top floor visibly fills with crates while the bottom stays at 12, and the two "shipped" counts stay about equal. A visitor who reads nothing still sees it. The words beside it give one big way in, Play, with the other two routes under it. The feeling matches the simulate screen: a quiet night shift, projected. One line switching method every minute was rejected, since the lesson is a comparison.

## 2. Layout

Shell `main.shell` (max 1320, gutters 16), header 60. Below it `div.home`, a grid with row gap 48 and top padding 28.

**Hero** `.home-hero`: grid `400px minmax(0, 1fr)`, column gap 40, items start.

Left `.home-hero-text`, gap 16: `span.nameplate`, `h1` (clamp 2.25rem to 2.75rem, line height 1.05), `p.lede` (max 36ch), `.home-cta` row (`a.btn.btn-primary.btn-lg[data-cta=play]` plus `span.muted`, gap 16), then `.home-routes`: two `.home-route` plates stacked, gap 12, padding 14px 16px. About 470 tall.

Right `.home-stage`: two `.home-board` rows, gap 12, height **520 at 1440x900** (boards 254) and **440 at 1280x800** (boards 214, via `@media (max-height: 820px)`, which also drops row gap to 32). Board: relative, `var(--sunken)` fill, `1px solid var(--border)`, radius `var(--r-3)`, overflow hidden, canvas absolute filling it. `span.chip` top left (10px, 12px). `.home-board-nums` top right (10px, 14px): two figures, `b` 28px Archivo 800 tabular over `small` text-xs muted, gap 20.

Above the fold: Play at about y 330 and stage bottom y 608 at 1440x900, y 320 and y 528 at 1280x800.

**What you'll learn** `.home-learn`: `h2` text-xl, then a `ul` of three rows, chip plus sentence, gap 12, starting about y 660 (1440) or 580 (1280). Footer unchanged minus "For instructors".

## 3. Copy, word for word

- Nameplate: `Push and Pull Production Control Simulator`
- Headline: `Push work in, or pull it through.`
- Subline: `Same line, same luck, fed two ways. Push keeps starting jobs, so the floor fills up and every job waits longer. Pull caps the floor with cards and ships about as much. Run it yourself and see why.`
- Button: `Play`. Beside it: `Run the line by hand. About five minutes.`
- Route 2 title: `Plan a shift`. Line: `Your planner's capacity guess may be off by 20%. Pick a card count or a release pace and see what a wrong guess costs.` Meta: `Five steps. About ten minutes.`
- Route 3 title: `Run a simulation`. Line: `The line runs by itself. Compare two methods on the same luck, take machines down and watch the live numbers.` Meta: `Built for instructors to project.`
- Board chips: `Push` and `CONWIP, 12 cards`. Figures: `{n} on the floor`, `{n} shipped`.
- Heading: `What you'll learn`
  - chip-push `Push`: `Keep releasing work and the floor fills. Jobs wait longer and you ship no more.`
  - chip-conwip `Pull`: `Cap the floor with cards. You ship about the same with far less waiting.`
  - chip-neutral `Little's Law`: `Jobs on the floor equal what you ship a round times how long a job takes. Cap the floor and the wait falls with it.`

## 4. The three routes

Play is the only yellow button on the page, `btn-primary btn-lg`, `href="#/play"`. Each secondary route is a `.home-route` plate: title as `a[data-route=decide|simulate]` in Archivo 700 text-md, line text-sm muted, meta text-xs faint. Only the title is a link, so a test finds one link per route.

## 5. Behaviour

Model: two `SimLine`s from `simModel.ts`, `defaultChoice("push")` and `defaultChoice("conwip")`, shared `{ ordersPpm: 850_000, breakdownPpm: 40_000, breakdownRounds: 3 }` (each machine breaks about once every 25 rounds for 3 rounds, so the line has a breakdown about every 11 rounds), seed `SIM.seed`. A unit test asserts `lineCapacity(shared) < 0.85`. Both lines step 120 rounds before the first draw, so the gap shows at once. Each board gets its own `Stage`: `view: "side"`, `board` from `setupOf(line)` and views from `viewOf(line)` (both private in `simulate.ts`: lift them unchanged into `simModel.ts`), `lite` when `navigator.webdriver` or `?quality=lite`, `still` when `?still`, margins `{ top: 48, bottom: 8, left: 8, right: 8 }`. Crates past the rack's slots are not drawn, the figure says the real count.

Live: a `setTimeout` loop at 850 ms steps both lines and calls `show(view, true)`. At round 360 `.home-stage.is-fading` fades it out over `--dur-2`, both lines rebuild at round 120, `show(view, false)`, fade in. The loop pauses while `document.hidden` or an `IntersectionObserver` reports the hero under 25% visible. Under `prefers-reduced-motion` or `?still` it never starts: both boards show the round 240 frame once, and still calls `freeze()`. `.home[data-hero]` is `live`, `still` or `flat`, and each board carries `data-method`, `data-round`, `data-floor`, `data-shipped`.

Fallback: without WebGL or with `?flat`, each board is a `createFloor` board rendered once at round 240, no loop, same chips and figures.

Accessibility: canvas aria hidden, `.home-stage` is `role="group"` labelled `Two copies of the same line on the same luck, push on top and CONWIP below`, and each board keeps a `p.visually-hidden` sentence, no live region.

`destroy()`: clear the timeout, disconnect the observer, remove the visibility listener, `stage.destroy()` or `floor.destroy()` on both boards.

## 6. Tokens

Reused classes: `shell`, `nameplate`, `lede`, `muted`, `btn`, `btn-primary`, `btn-lg`, `plate`, `chip`, `chip-push`, `chip-conwip`, `chip-neutral`, `visually-hidden`. Reused tokens: `--sunken`, `--border`, `--faint`, `--r-3`, `--font-display`, `--text-*`, `--dur-2`, `--ease-out`.

New classes, with every value given in section 2: `home`, `home-hero`, `home-hero-text`, `home-cta`, `home-routes`, `home-route`, `home-stage`, `home-stage.is-fading` (opacity 0, `transition: opacity var(--dur-2) var(--ease-out)`), `home-board`, `home-board-nums`, `home-learn`. The old `.home-hero`, `.home-start`, `.btn-start`, `.floor-frame` and `.floor-art` rules go.

## 7. Acceptance checks

1. At 1440x900 and 1280x800, `[data-cta=play]` and both `.home-board` boxes sit inside the viewport at `scrollY` 0.
2. `[data-cta=play]` reads `Play` and its `href` ends `#/play`.
3. Exactly one `[data-route=decide]` ending `#/decide` and one `[data-route=simulate]` ending `#/simulate`.
4. No `-`, `–`, `—` or `;` in the text of `h1, .lede, .home-cta, .home-route, .home-learn`.
5. Live: `data-hero=live`, `data-round` 120 or more, and after 3 s the push board's `data-floor` exceeds the CONWIP board's, which never exceeds 12.
6. `?still`: `data-hero=still`, `data-round` 240, two screenshots 1 s apart match.
7. `?flat`: `data-hero=flat`, no canvas, two boards with chips and figures.
8. Leaving for `#/simulate` and returning twice leaves no stray canvas or running timer.
