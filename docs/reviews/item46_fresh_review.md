# Item 46 fresh review

A fresh Opus reviewer checked the design against `docs/gate_report.md` and `docs/mapping_outputs.md` on 2026-11-03, reading only, with no simulation. It found no blockers, six majors and three minors. All are fixed in the design, `docs/plant_spec.md` and `docs/data_model.md` in the same change.

| # | Severity | Finding | Fix |
| --- | --- | --- | --- |
| 1 | Major | Cap 12 at plus 15% straddles RT1's bound, so "every row" overstated it | Marked as a straddle, "8 of 9", and the verdict is judged on the interval over replications |
| 2 | Major | The Problem section called an exploratory, equal output figure a recorded result | Reworded: RT2 failed at different outputs, and the equal output figures are labeled exploratory, both hand off values |
| 3 | Major | Lesson text depended on Test A only | One state per half of the lesson, with Test B's reach rule and a void state |
| 4 | Major | No rule for "settles or keeps growing" | The game's settle rule is stated, stored as `decision.settleGrowthMax`, and contrasted with Test B's |
| 5 | Major | Play never showed the same size mistake on both levers, and the panel invited "a cap finds capacity" | The reveal now plays the same 20% mistake on both levers, the panel marks push at the cap's output and carries Insight 2 |
| 6 | Major | The objective cannot show where pull loses | The reveal shows customer wait against release on arrival in rows below capacity, and says the verdict cannot show it |
| 7 | Minor | Stale items not named | Fixed or listed under "Stale" in "Plan check after the gate", and the success form is kept behind a setting |
| 8 | Minor | The planner sized cap's 7 rows rest on one measured point | Said so |
| 9 | Minor | Push at plan also moves with the bar, and RT4's none figures were left out | Both fixed |

Not fixable here: the engine change itself, `CLAUDE.md`, and whether the TypeScript engine's luck moves cells near a bound.
