# Handoff: the simulation mode, `build/simulate`

Work in progress. The independent reviews are running, and this file is finished once their blockers and majors are fixed.

## What was built so far

* `#/simulate`, "Run a simulation", linked in the header next to "Learn the line" and "Plan a shift", and from the footer's "For instructors".
* The old experiments screen moved to the unlinked `#/_experiments`. An old `#/experiments` link lands on `#/simulate`.

## Test lines so far

* `npm run build`: "built in 956ms".
* `npm run lint`: "no dependency violations found (80 modules, 225 dependencies cruised)".
* `npm test`: "Test Files 16 passed (16)", "Tests 613 passed (613)".
* `npx playwright test`: "44 passed (9.4m)", Chromium only, since WebKit is not installed here.
