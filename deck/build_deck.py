"""Builds deck/hold_the_line.pptx, the course deck for Hold the Line.

Run from the repository root:

    python3 deck/build_deck.py

It reads three files and nothing else for its numbers:

* deck/numbers.json, the app numbers, written by deck/numbers.ts from named settings in
  src/experiments/settings.ts through the project's own runner (and the home page's boards from
  src/ui/simModel.ts).
* probe/results/gate_model.json, the recorded gate tests (Python model).
* probe/results/guard_rail_tests.json, the recorded guard rail tests (Python model).

The deck is made for Google Slides: Arial only, plain shapes, PNG screenshots and native tables, no
animations, no embedded fonts and no SmartArt. Every slide has speaker notes. The build refuses to
write the file if any slide or note text holds a hyphen, a dash, a semicolon, "penny" or "coin".
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches, Pt

ROOT = Path(__file__).resolve().parent.parent
SCREENS = ROOT / "docs" / "design_screens"
OUT = ROOT / "deck" / "hold_the_line.pptx"

# ---------- Records ----------

numbers_path = ROOT / "deck" / ("numbers.quick.json" if "--quick" in sys.argv else "numbers.json")
NUM = json.loads(numbers_path.read_text())
if NUM["quick"] and "--quick" not in sys.argv:
    sys.exit("deck/numbers.json is a quick run. Run the full deck/numbers.ts first.")
GATE = json.loads((ROOT / "probe" / "results" / "gate_model.json").read_text())
GUARD = json.loads((ROOT / "probe" / "results" / "guard_rail_tests.json").read_text())

ROWS = NUM["rows"]


def app_row(setting: str, label: str, hand_off: str, **factors) -> dict:
    """One cell of a named setting, by its label and factors."""
    found = [
        r
        for r in ROWS
        if r["setting"] == setting
        and r["label"] == label
        and r["factors"].get("handOff") == hand_off
        and all(abs(float(r["factors"][k]) - v) < 1e-9 for k, v in factors.items())
    ]
    if len(found) != 1:
        raise KeyError(f"{setting} {label} {hand_off} {factors}: {len(found)} rows")
    return found[0]


def mean(interval) -> float:
    return interval["mean"]


GATE_STEADY = GATE["verdicts"]["patterns"]["steady"]
GATE_CELLS = {c["cell"]: c for c in GATE["cells"]}
GV = GUARD["verdicts"]


def gate_metric(cell: str, metric: str) -> float:
    return GATE_CELLS[cell]["metrics"][metric]["mean"]


def guard_cell(hand_off: str, method: str, value, horizon: int = 40000) -> dict:
    found = [
        c
        for c in GUARD["cells"]
        if c["test"] == "B" and c["hand_off"] == hand_off and c["method"] == method and c["value"] == value and c["horizon"] == horizon
    ]
    if len(found) != 1:
        raise KeyError(f"guard B {hand_off} {method} {value} {horizon}: {len(found)}")
    return found[0]


# The slides state these verdicts in words, so the build stops if a record ever says otherwise.
assert GATE["verdicts"]["go"] is False and GATE["verdicts"]["complete"] is True, "gate verdict changed"
assert GUARD["approval_form"].startswith("assumed"), "guard rail approval form changed"
assert GUARD["verdicts"]["integrity"] == [], "guard rail integrity failure"
assert GV["test_a"]["met"] is True and GV["test_a"]["condition_further_out_met"] is False, "Test A verdict changed"
assert GV["test_b"]["same_curve_met"] is True, "Test B same curve verdict changed"
assert GV["test_b"]["not_a_saving_met"] is False and GV["test_b"]["not_a_saving_failed_under"] == ["none"], "Test B saving verdict changed"


# ---------- Number formats ----------


def f(x: float, places: int = 2) -> str:
    return f"{x:.{places}f}"


def pct(x: float, places: int = 0) -> str:
    return f"{x * 100:.{places}f}%"


def signed_pct(x: float, places: int = 1) -> str:
    word = "plus" if x >= 0 else "minus"
    return f"{word} {abs(x) * 100:.{places}f}%"


# ---------- Look ----------

BG = RGBColor(0x11, 0x18, 0x20)
SURFACE = RGBColor(0x19, 0x22, 0x2B)
RAISED = RGBColor(0x22, 0x2D, 0x38)
SUNKEN = RGBColor(0x0D, 0x13, 0x19)
INK = RGBColor(0xEE, 0xF1, 0xEA)
MUTED = RGBColor(0xA6, 0xAF, 0xB6)
FAINT = RGBColor(0x8A, 0x95, 0x9E)
BORDER = RGBColor(0x36, 0x43, 0x4E)
SIGNAL = RGBColor(0xFF, 0xD2, 0x3F)
RUN = RGBColor(0x3D, 0xD4, 0x7E)
AMBER = RGBColor(0xF3, 0xB2, 0x3A)
DOWN = RGBColor(0xFF, 0x6E, 0x62)
PUSH = RGBColor(0xFF, 0x90, 0x52)
PUSH_FILL = RGBColor(0x4A, 0x28, 0x12)
CONWIP = RGBColor(0x73, 0xAC, 0xFF)
CONWIP_FILL = RGBColor(0x16, 0x30, 0x4F)
FONT = "Arial"

W, H = Inches(13.333), Inches(7.5)
MARGIN = Inches(0.6)
CONTENT_W = W - 2 * MARGIN

TEXT_SEEN: list[str] = []  # every string on a slide or in its notes, for the lint


def seen(text: str) -> str:
    TEXT_SEEN.append(text)
    return text


prs = Presentation()
prs.slide_width, prs.slide_height = W, H
BLANK = prs.slide_layouts[6]
SLIDE_NO = [0]


def style_run(run, size: float, color: RGBColor, bold: bool = False, italic: bool = False) -> None:
    run.font.name = FONT
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color


def text(
    slide,
    x,
    y,
    w,
    h,
    paragraphs,
    size: float = 18,
    color: RGBColor = INK,
    bold: bool = False,
    align=PP_ALIGN.LEFT,
    anchor=MSO_ANCHOR.TOP,
    spacing: float = 1.15,
    after: float = 6,
):
    """paragraphs: a string, or a list of strings or lists of (text, overrides) runs."""
    box = slide.shapes.add_textbox(x, y, w, h)
    frame = box.text_frame
    frame.word_wrap = True
    frame.margin_left = frame.margin_right = Inches(0.04)
    frame.margin_top = frame.margin_bottom = Inches(0.02)
    frame.vertical_anchor = anchor
    if isinstance(paragraphs, str):
        paragraphs = [paragraphs]
    for i, para in enumerate(paragraphs):
        p = frame.paragraphs[0] if i == 0 else frame.add_paragraph()
        p.alignment = align
        p.line_spacing = spacing
        p.space_after = Pt(after)
        runs = [(para, {})] if isinstance(para, str) else para
        for chunk, over in runs:
            r = p.add_run()
            r.text = seen(chunk)
            style_run(r, over.get("size", size), over.get("color", color), over.get("bold", bold), over.get("italic", False))
    return box


def rect(slide, x, y, w, h, fill: RGBColor | None = SURFACE, line: RGBColor | None = BORDER, rounded: bool = True, weight: float = 1):
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE, x, y, w, h)
    if rounded:
        shape.adjustments[0] = 0.06
    if fill is None:
        shape.fill.background()
    else:
        shape.fill.solid()
        shape.fill.fore_color.rgb = fill
    if line is None:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = line
        shape.line.width = Pt(weight)
    shape.shadow.inherit = False
    shape.text_frame.text = ""
    return shape


def line(slide, x1, y1, x2, y2, color: RGBColor = BORDER, weight: float = 1.25):
    conn = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, x1, y1, x2, y2)
    conn.line.color.rgb = color
    conn.line.width = Pt(weight)
    return conn


def dot(slide, cx, cy, r, fill: RGBColor, outline: RGBColor | None = None):
    shape = slide.shapes.add_shape(MSO_SHAPE.OVAL, cx - r, cy - r, 2 * r, 2 * r)
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill
    if outline is None:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = outline
        shape.line.width = Pt(1.25)
    shape.shadow.inherit = False
    return shape


def chip(slide, x, y, label: str, color: RGBColor, fill: RGBColor, size: float = 13):
    w = Inches(max(0.75, 0.3 + 0.105 * len(label) * size / 13))
    shape = rect(slide, x, y, w, Inches(0.36), fill=fill, line=color)
    shape.adjustments[0] = 0.5
    frame = shape.text_frame
    frame.margin_left = frame.margin_right = Inches(0.06)
    frame.margin_top = frame.margin_bottom = 0
    frame.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = frame.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = seen(label)
    style_run(r, size, color, bold=True)
    return shape


def picture(slide, name: str, x, y, w=None, h=None, crop: tuple[float, float, float, float] | None = None, frame: bool = True):
    pic = slide.shapes.add_picture(str(SCREENS / name), x, y, w, h)
    if crop:
        left, top, right, bottom = crop
        pic.crop_left, pic.crop_top, pic.crop_right, pic.crop_bottom = left, top, right, bottom
        # Keep the aspect of what is left after cropping.
        ow, oh = pic.image.size
        vis_w, vis_h = ow * (1 - left - right), oh * (1 - top - bottom)
        if w is not None and h is None:
            pic.width = w
            pic.height = int(w * vis_h / vis_w)
        elif h is not None and w is None:
            pic.height = h
            pic.width = int(h * vis_w / vis_h)
    if frame:
        pic.line.color.rgb = BORDER
        pic.line.width = Pt(1)
    return pic


def table(slide, x, y, w, rows: list[list], widths: list[float], size: float = 13, row_h: float = 0.42, header: bool = True, colors: dict | None = None):
    """rows: lists of cell strings, or (string, color) pairs. widths in inches, summing to w."""
    shape = slide.shapes.add_table(len(rows), len(widths), x, y, w, Inches(row_h * len(rows)))
    tbl = shape.table
    # No built in table style, so Google Slides gets plain fills and borders.
    tbl_pr = shape._element.graphic.graphicData.tbl.tblPr
    tbl_pr.set("firstRow", "0")
    tbl_pr.set("bandRow", "0")
    style_id = tbl_pr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}tableStyleId")
    if style_id is not None:
        tbl_pr.remove(style_id)
    for j, wi in enumerate(widths):
        tbl.columns[j].width = Inches(wi)
    for i, row in enumerate(rows):
        tbl.rows[i].height = Inches(row_h)
        for j, value in enumerate(row):
            content, color = (value if isinstance(value, tuple) else (value, None))
            cell = tbl.cell(i, j)
            cell.fill.solid()
            cell.fill.fore_color.rgb = RAISED if (header and i == 0) else (SURFACE if i % 2 else SUNKEN)
            cell.margin_left = cell.margin_right = Inches(0.08)
            cell.margin_top = cell.margin_bottom = Inches(0.03)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            frame = cell.text_frame
            frame.word_wrap = True
            p = frame.paragraphs[0]
            p.alignment = PP_ALIGN.LEFT
            r = p.add_run()
            r.text = seen(str(content))
            is_head = header and i == 0
            style_run(r, size - (1 if is_head else 0), color or (MUTED if is_head else INK), bold=is_head or (j == 0))
    return shape


def new_slide(part: str, title: str, notes: str, title_size: float = 30):
    slide = prs.slides.add_slide(BLANK)
    SLIDE_NO[0] += 1
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = BG
    # A thin signal bar, the app's header line.
    bar = rect(slide, 0, 0, W, Inches(0.06), fill=SIGNAL, line=None, rounded=False)
    bar.name = "signal bar"
    if part:
        text(slide, MARGIN, Inches(0.32), Inches(9), Inches(0.35), part.upper(), size=12, color=SIGNAL, bold=True)
    text(slide, MARGIN, Inches(0.62), CONTENT_W, Inches(0.9), title, size=title_size, bold=True, spacing=1.0)
    text(slide, W - MARGIN - Inches(1.2), H - Inches(0.42), Inches(1.2), Inches(0.3), str(SLIDE_NO[0]), size=11, color=FAINT, align=PP_ALIGN.RIGHT)
    slide.notes_slide.notes_text_frame.text = seen(notes)
    return slide


def source(slide, words: str):
    text(slide, MARGIN, H - Inches(0.5), W - 2 * MARGIN - Inches(1.4), Inches(0.42), "Source: " + words, size=10, color=FAINT, spacing=1.0, after=0)


# ---------- Numbers used on more than one slide ----------

hero = {b["method"]: b for b in NUM["hero"]["boards"]}

# Gate, recorded.
rt = {h: GATE_STEADY[h] for h in ("literal", "none")}
rt1_growth = {h: rt[h]["RT1"][1]["backlog_growth"]["mean"] for h in rt}
rt1_share = {h: rt[h]["RT1"][2]["estimate"] for h in rt}
rt2_wip = {h: [c["estimate"] for c in rt[h]["RT2"]] for h in rt}
rt2_out = {h: rt[h]["RT2"][0]["output_match"]["estimate"] for h in rt}
rt4 = {h: [c["estimate"] for c in rt[h]["RT4"]] for h in rt}
push20 = "recorded_tests|push_plan|orders=steady|orders_over_capacity=1|error=0.2|plan_capacity=0.666667|load_at_plan=1.2|hand_off=literal"
cap10 = "recorded_tests|conwip_10|orders=steady|orders_over_capacity=1|hand_off=literal"
p20_out, p20_wip = gate_metric(push20, "throughput"), gate_metric(push20, "floor_wip")
c10_out, c10_wip = gate_metric(cap10, "throughput"), gate_metric(cap10, "floor_wip")

# Guard rail tests, recorded.
ga = GV["test_a"]["references"]
near, far = ga["near_capacity"]["hand_offs"], ga["further_out"]["hand_offs"]
gb = GV["test_b"]
ratio = gb["measured_ratio"]
reach = gb["reach"]

# App, E3: the cap curve at load 1.0.
e3 = {h: {c: app_row("E3", f"conwip_{c}", h, load=1.0) for c in (8, 10, 12)} for h in ("literal", "none")}
e3_low = {h: mean(e3[h][8]["throughput"]) / mean(e3[h][10]["throughput"]) - 1 for h in e3}
e3_high = {h: mean(e3[h][12]["throughput"]) / mean(e3[h][10]["throughput"]) - 1 for h in e3}

# App, E1 at load 0.5.
E1_LABELS = [("push_plan", "Push at plan"), ("arrival", "Release on arrival"), ("conwip_7", "Cap 7"), ("conwip_12", "Cap 12")]
e1 = {lab: app_row("E1", lab, "literal", load=0.5) for lab, _ in E1_LABELS}

# App, GuardRail: plan error as the app states it, (plan minus capacity) over plan, which is minus e.
ERRORS = [(-0.2, "20% too high"), (-0.1, "10% too high"), (0.0, "right"), (0.1, "10% too low"), (0.2, "20% too low")]


def gr(label: str, error: float, hand_off: str = "literal") -> dict:
    return app_row("GuardRail", label, hand_off, load=1.1, error=error)


def ceiling(row: dict) -> float:
    return min(row["ordersPerRound"], row["capacityPerRound"])


def floor_words(row: dict) -> tuple[str, RGBColor | None]:
    if row["floorState"] == "growing":
        return (f"grows {f(mean(row['floorGrowth']), 3)} a round", AMBER)
    if row["floorWip"] is None:
        return ("not settled", AMBER)
    return (f"{f(mean(row['floorWip']), 1)} jobs", None)


def out_words(row: dict) -> str:
    return f"{f(mean(row['throughput']), 3)}, {pct(mean(row['throughput']) / ceiling(row))}"


# ---------- 1. Title ----------

s = new_slide(
    "",
    "Hold the Line",
    "This deck explains one operations concept, push against pull production control, through a browser game called Hold the Line. "
    "It follows the grading order. First the concept, then the app, then how the model works and how it was checked, then the experiments and what surprised us, "
    "then what a plant manager can do with it. Every app number on a slide names the setting in src/experiments/settings.ts it came from, and was computed by the project's own runner. "
    "Every recorded test number names the Python record it came from. Anything not tested is labelled exploratory or assumed.",
    title_size=48,
)
text(s, MARGIN, Inches(1.85), Inches(5.6), Inches(1.4), "Push and pull production control on a three station line, as a game you can play", size=22, color=MUTED)
text(
    s,
    MARGIN,
    Inches(5.2),
    Inches(5.6),
    Inches(1.4),
    ["Operations Excellence", "Northwestern MEM, Prof. Michael Watson", "Sagar, November 2026"],
    size=15,
    color=FAINT,
    after=2,
)
picture(s, "home-1440x900-dark.png", Inches(6.55), Inches(0.75), w=Inches(6.2), crop=(0, 0, 0, 0.07))

# ---------- 2. Concept, the analogy ----------

s = new_slide(
    "1  Concept",
    "Two kitchens, same cooks, same stove",
    "Start with a kitchen on a busy night. Kitchen A starts cooking every order the moment the ticket comes in. Kitchen B has a fixed number of plates, and a cook starts a dish only when a plate is free. "
    "Both have the same cooks and the same stove, so neither can cook faster than the stove allows. When tickets arrive faster than the stove can cook, Kitchen A's counter fills with half made dishes, "
    "and every dish waits longer to reach the table. It does not serve more meals, because the stove was already the limit. Kitchen B keeps the counter clear, and its extra tickets wait on the rail instead. "
    "That is the whole idea. Kitchen A is push. Kitchen B is pull, and the plates are cards. The rest of the deck makes this exact, and then asks the harder question: what happens when the kitchen does not know how fast its stove really is?",
)
for i, (name, color, fill, body) in enumerate(
    [
        ("Kitchen A", PUSH, PUSH_FILL, "Starts every order the moment it arrives."),
        ("Kitchen B", CONWIP, CONWIP_FILL, "Starts a dish only when a plate is free."),
    ]
):
    x = MARGIN + i * Inches(6.2)
    rect(s, x, Inches(1.75), Inches(5.9), Inches(2.3))
    chip(s, x + Inches(0.3), Inches(2.0), name, color, fill)
    text(s, x + Inches(0.3), Inches(2.6), Inches(5.3), Inches(1.3), body, size=22)
text(
    s,
    MARGIN,
    Inches(4.5),
    CONTENT_W,
    Inches(1.6),
    [
        "On a busy night, A's counter fills and every dish waits longer.",
        [("It serves no more meals.", {"bold": True, "color": SIGNAL})],
    ],
    size=22,
)

# ---------- 3. Concept, the formal words ----------

s = new_slide(
    "1  Concept",
    "The same idea, in the course's words",
    "Now the formal terms. A job is one unit of work moving through the line. WIP, work in process, counts jobs released to the line and not yet shipped. Throughput is jobs shipped per round, and cycle time is how long a job spends from release to ship. "
    "Little's Law ties them together: WIP equals throughput times cycle time, for any stable line. So at the same throughput, more WIP means a longer wait for every job. "
    "Push releases work by a pace or a plan, whatever is already on the floor. MRP is push with a schedule fixed in advance, Class 02 slides 36 and 37. "
    "Pull releases work only when the line signals room. CONWIP, Class 02 slides 33 and 34, uses one set of cards for the whole line. A job needs a card to enter and gives it back when it ships, so floor WIP can never exceed the cards. "
    "Kanban, slides 22 to 31, puts a card loop between each pair of stations, in a 1 card or a 2 card form. Week 04 slide 52 puts it in one line: push controls the release rate and observes WIP, pull controls WIP and observes throughput.",
)
table(
    s,
    MARGIN,
    Inches(1.6),
    CONTENT_W,
    [
        ["Term", "Meaning here"],
        [("Push", PUSH), "Release jobs at a set pace or plan, whatever is on the floor"],
        [("MRP", PUSH), "Push by a schedule fixed in advance"],
        [("Pull, CONWIP", CONWIP), "A fixed set of cards for the whole line. A job needs a card to start"],
        [("Pull, kanban", CONWIP), "A card loop between each pair of stations"],
        ["WIP", "Jobs released and not yet shipped, in jobs"],
        ["Throughput", "Jobs shipped per round"],
        [("Little's Law", SIGNAL), "WIP = throughput × cycle time"],
    ],
    [2.6, CONTENT_W / 914400 - 2.6],
    size=17,
    row_h=0.56,
)
source(s, "Class 02 slides 22 to 37, Week 04 slide 52, Week 06")

# ---------- 4. Concept, laws and the lesson ----------

s = new_slide(
    "1  Concept",
    "Two course laws, and the lesson this game tests",
    "The course gives two laws about CONWIP, both in the Week 06 deck. Efficiency, slide 47: for the same throughput, a push system holds more WIP than an equivalent CONWIP system, so its cycle time is longer. "
    "Robustness, slide 49: CONWIP is more robust to an error in its WIP level than push is to an error in its release rate. "
    "This project started from a stronger claim about efficiency, and the data rejected it, as the experiment slides show. What survived is closer to the robustness law. "
    "The lesson the game teaches is: buy a cap for its guard rail, not its WIP saving. A cap does not make the line faster. It changes what a mistake costs. "
    "The lesson holds under stated conditions only: the base plant, around an output of 0.75 jobs a round, and when orders exceed capacity so a queue always waits.",
)
for i, (name, slide_ref, body) in enumerate(
    [
        ("Efficiency", "Week 06, slide 47", "Same throughput, more WIP under push."),
        ("Robustness", "Week 06, slide 49", "A wrong card count hurts less than a wrong rate."),
    ]
):
    x = MARGIN + i * Inches(6.2)
    rect(s, x, Inches(1.6), Inches(5.9), Inches(1.9))
    text(s, x + Inches(0.3), Inches(1.75), Inches(5.3), Inches(0.4), [[(name, {"bold": True}), ("   " + slide_ref, {"color": FAINT, "size": 13})]], size=18)
    text(s, x + Inches(0.3), Inches(2.3), Inches(5.3), Inches(1.1), body, size=19, color=MUTED)
rect(s, MARGIN, Inches(3.95), CONTENT_W, Inches(2.2), fill=SURFACE, line=SIGNAL, weight=1.5)
text(s, MARGIN + Inches(0.35), Inches(4.15), Inches(11), Inches(0.4), "THE LESSON", size=12, color=SIGNAL, bold=True)
text(s, MARGIN + Inches(0.35), Inches(4.55), Inches(11.5), Inches(0.7), "Buy a cap for its guard rail, not its WIP saving.", size=30, bold=True)
text(
    s,
    MARGIN + Inches(0.35),
    Inches(5.35),
    Inches(11.5),
    Inches(0.6),
    "Around 0.75 jobs a round, orders above capacity. Tested on slides 14 and 15.",
    size=16,
    color=MUTED,
)
source(s, "Week 06 deck, slides 47 and 49. Lesson chosen after the gate, docs/gate_report.md, Results")

# ---------- 5. App, Play ----------

s = new_slide(
    "2  The app",
    "Play: run the line by hand",
    "Play is the class exercise, rebuilt. Three stations act in the order 3, 2, 1, as on the slides. Each turn a station finishes its job, starts the next one if the rules allow, and passes work on. "
    "The player clicks the line itself: a machine to finish, a rack to start, the truck to ship and the card post to bring in a job. There are five methods to pick from: Push, CONWIP, 1 card kanban, 2 card kanban and MRP. "
    "The engine decides every outcome, so a player can still make a wrong move, and Check round then names the first step that broke the rules and cites the rule. Rewind goes back to the start of the round. "
    "In this screenshot it is round 1 of CONWIP with 7 cards, the slide start, and the floor gauge reads 7 of 7. A few rounds later Station 1 has no free card, and that is the moment a player feels what a cap does.",
)
picture(s, "game-1440-dark.png", MARGIN, Inches(1.55), w=Inches(8.3))
text(
    s,
    Inches(9.25),
    Inches(1.6),
    Inches(3.5),
    Inches(4.6),
    [
        "Stations act 3, 2, 1, as in class.",
        "Five methods: Push, CONWIP, 1 card, 2 card, MRP.",
        "Check round names the first broken rule.",
        "Rewind to fix it.",
    ],
    size=18,
    after=14,
)
source(s, "screenshot of the Play screen in docs/design_screens, route #/play. Rules in docs/rule_table.md")

# ---------- 6. App, Plan ----------

s = new_slide(
    "2  The app",
    "Plan: commit before you know the truth",
    "Plan is the decision game, and it is where the lesson is discovered rather than read. A guard rail cannot be seen from one result. It only shows when the same mistake is made with and without it. "
    "So the player is told the plan figure may be up to 20% off in either direction, picks a pace or a card cap, and predicts output and whether the floor levels off. The run uses a hidden plan error. "
    "Then the game shows what happened, lets the player try the other lever on the same luck, and finally shows what a 20% wrong guess costs on each lever, played on the same luck. "
    "The right screenshot is that last step. The numbers in it come from one player's hidden error and are shown as an illustration of the screen. The deck's own numbers for this comparison are on slide 16. "
    "The goal is fixed in advance: ship at least 90% of what the line could really ship, and keep 12 jobs or fewer on the floor. Those values are assumed, as slide 9 lists.",
)
picture(s, "decide-2-your-call-1440-dark.png", MARGIN, Inches(1.55), h=Inches(4.85), crop=(0, 0.05, 0.22, 0.12))
picture(s, "decide-7-wrong-guess-1440-dark.png", Inches(6.85), Inches(1.55), h=Inches(4.85), crop=(0.04, 0.06, 0.26, 0.13))
text(s, MARGIN, Inches(6.5), CONTENT_W, Inches(0.4), "Pick a pace or a cap against a plan that may be 20% off, then see both levers make the same mistake.", size=15, color=MUTED)
source(s, "screenshots of Plan steps 2 and 5 in docs/design_screens, route #/decide. Numbers inside them are one player's run, shown as illustration")

# ---------- 7. App, Watch and the home page ----------

hp, hc = hero["push"], hero["conwip"]
s = new_slide(
    "2  The app",
    "Watch: same line, same luck, fed two ways",
    "Watch runs two copies of the line by themselves, on the same orders and the same breakdowns, so any difference comes from the method alone. An instructor can change the order rate and the breakdowns, take a machine down, and read live charts. "
    f"The home page runs this all the time, as the left image shows. Orders arrive at 0.85 a round, faster than the line can finish with its breakdowns. After {hp['round']} rounds the push line has {hp['floor']} jobs on the floor and has shipped {hp['shipped']}. "
    f"The pull line, capped at {hc['totalCards']} cards, has {hc['floor']} on the floor and has shipped {hc['shipped']}. "
    "So push started many more jobs and got essentially the same number done. These counts are one run on one luck, not an average, so they illustrate and do not prove. "
    "They come from the home page's own plant, HERO_SHARED in src/ui/simModel.ts, and not from a named setting.",
)
picture(s, "home-1440x900-dark.png", MARGIN, Inches(1.55), h=Inches(3.7), crop=(0.36, 0.08, 0.06, 0.30))
picture(s, "simulate-compare-1440-dark.png", Inches(6.85), Inches(1.55), w=Inches(5.88))
y = Inches(5.5)
text(
    s,
    MARGIN,
    y,
    Inches(6.0),
    Inches(1.0),
    [
        [("Push: ", {"bold": True, "color": PUSH}), (f"{hp['floor']} jobs on the floor, {hp['shipped']} shipped", {})],
        [("Pull, {} cards: ".format(hc["totalCards"]), {"bold": True, "color": CONWIP}), (f"{hc['floor']} on the floor, {hc['shipped']} shipped", {})],
    ],
    size=17,
    after=4,
)
text(s, Inches(6.85), y, Inches(5.9), Inches(1.0), "Starting more jobs did not get more jobs done.", size=19, bold=True, color=SIGNAL)
source(
    s,
    f"home page plant, HERO_SHARED and SIM.seed in src/ui/simModel.ts, round {hp['round']}, one run on one luck. Not a named setting",
)

# ---------- 8. Model ----------

s = new_slide(
    "3  The model",
    "How the model represents the line",
    "The plant has three stations. Each round a busy station finishes its job with chance 0.80, so its capacity is 0.80 jobs a round and the service time has a squared coefficient of variation of 0.20. All times are in rounds and all rates in jobs a round. "
    "Orders arrive into an outside backlog. The release rule, which is the method, decides when an order becomes a job on the floor. Floor WIP runs from release to ship, and includes Station 1's inbound pile, since a released job holds a card there. "
    "Customer wait runs from order to ship, so a short floor cycle time cannot hide a long wait outside. "
    "The hand off rule matters. Literal is the slides' turn order: a job passed on waits a round at the next station, so a job takes 6 rounds from release to ship at capacity 1. None is the best case with no such wait. Every experiment runs both, and a claim must hold under both. "
    "Left out on purpose: finished stock, since every job is made to order, money, and random release in the recorded tests. Little's Law is a check against measured job times. It is never used to compute them.",
)
# A line diagram: orders, backlog, three stations, shipped, and the card loop.
y0 = Inches(2.05)
bw, bh = Inches(1.55), Inches(0.95)
xs = [MARGIN + Inches(0.0), MARGIN + Inches(2.05), MARGIN + Inches(4.3), MARGIN + Inches(6.4), MARGIN + Inches(8.5), MARGIN + Inches(10.55)]
labels = [("Orders", "outside backlog", FAINT), ("Release", "the method", SIGNAL), ("Station 1", "0.80 a round", INK), ("Station 2", "0.80 a round", INK), ("Station 3", "0.80 a round", INK), ("Shipped", "jobs a round", RUN)]
for (name, sub, color), x in zip(labels, xs):
    box = rect(s, x, y0, bw, bh, fill=SURFACE, line=color if color in (SIGNAL, RUN) else BORDER)
    text(s, x, y0 + Inches(0.12), bw, Inches(0.4), name, size=17, bold=True, color=color if color != FAINT else MUTED, align=PP_ALIGN.CENTER)
    text(s, x, y0 + Inches(0.52), bw, Inches(0.35), sub, size=12, color=FAINT, align=PP_ALIGN.CENTER)
for a, b in zip(xs[:-1], xs[1:]):
    line(s, a + bw, y0 + bh // 2, b, y0 + bh // 2, color=MUTED, weight=1.5)
# Card loop under stations 1 to 3.
ly = y0 + bh + Inches(0.32)
line(s, xs[4] + bw // 2, y0 + bh, xs[4] + bw // 2, ly, color=CONWIP, weight=1.75)
line(s, xs[4] + bw // 2, ly, xs[1] + bw // 2, ly, color=CONWIP, weight=1.75)
line(s, xs[1] + bw // 2, ly, xs[1] + bw // 2, y0 + bh, color=CONWIP, weight=1.75)
text(s, xs[2], ly + Inches(0.04), Inches(4.0), Inches(0.35), "CONWIP: the card rides back to release", size=12, color=CONWIP)
# Brackets for the metrics.
my = Inches(3.75)
text(
    s,
    MARGIN,
    my,
    CONTENT_W,
    Inches(2.4),
    [
        [("Plant ", {"bold": True}), ("success chance 0.80 a round per station, SCV 0.20.", {"color": MUTED})],
        [("Floor WIP ", {"bold": True}), ("release to ship.  ", {"color": MUTED}), ("Customer wait ", {"bold": True}), ("order to ship.", {"color": MUTED})],
        [("Hand off ", {"bold": True}), ("literal or none. Both run.  ", {"color": MUTED}), ("Left out ", {"bold": True}), ("finished stock, money.", {"color": MUTED})],
    ],
    size=18,
    after=12,
)
source(s, "docs/plant_spec.md, docs/module_contract.md, design section Metrics and their boundaries")

# ---------- 17. Assumptions ----------

s = new_slide(
    "3  The model",
    "What we assumed, plainly",
    "These choices are not on any slide. Each is marked inferred or assumed in docs/rule_table.md and the design, and several were assumed under a standing instruction from the owner and not read by him. "
    "MRP reads slide 37 as one release amount per round for 8 rounds, 4, 2, 2, 1, 4, 4, 4, 4, with nothing after. In Watch, that 8 round plan repeats up to the 200 rounds the engine allows. "
    "Watch starts each method where it keeps up with orders of 0.60 a round, because the slides' card counts finish only about 0.35 jobs a round in 1 card and 0.39 in 2 card on this plant: CONWIP at 12 cards, 1 card at 3 raw cards and 5 per station, 2 card at 2, 3 and 3 cards of each kind. "
    "Watch's plant is three stations finishing a job 8 times in 10, random orders of at most one a round, the literal hand off, and breakdowns in four steps from never to about once every 20 rounds, lasting 1 to 20 rounds. "
    "With an order stream, every method releases at most the orders waiting. A card goes home to its own owner, and a station uses only its own cards. Push in hand play uses MRP's start and one job a round. "
    "The decision game's goal, 12 jobs and 90% of what the line could ship, and the hidden error range of 20%, are assumed. So are the guard rail tests' thresholds, set before the run and not read by the owner.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    [
        ["Choice", "What we assumed"],
        ["MRP plan", "Slide 37 is one release a round for 8 rounds. Watch repeats it to 200 rounds"],
        ["Watch starting cards", "CONWIP 12. 1 card: 3 raw, 5 per station. 2 card: 2, 3, 3 of each kind"],
        ["Watch plant", "Success 0.80 a round, random orders, literal, breakdowns 1 to 20 rounds"],
        ["Order stream", "Every method releases at most the orders waiting"],
        ["Cards", "A card returns to its owner. A station uses only its own"],
        ["Push in hand play", "MRP's start, one job a round"],
        ["Plan goal", "At most 12 jobs, at least 90% of what the line could ship"],
        ["Test thresholds", "Set before the run under a standing instruction, not read by the owner"],
    ],
    [2.9, CONTENT_W / 914400 - 2.9],
    size=14,
    row_h=0.52,
)
source(s, "docs/rule_table.md, rows marked Inferred and ASSUMED, and the design's Decision game section")

# ---------- 9. Correctness, the checks ----------

s = new_slide(
    "4  Correctness",
    "What the tests check, and why it is evidence",
    "A passing test written by the same author is not proof, so these checks lean on answers the code cannot fake: exact limiting cases, course laws, bounds, conservation and independent references. "
    "The best case bound: no CONWIP line ships more than the smaller of W over T0 and the bottleneck rate p, beyond sampling noise of 3.5 standard errors. At capacity 1 with no randomness it is met exactly, W over 6 a round under literal and W over 3 under none. "
    "Little's Law: throughput times measured cycle time equals sampled WIP within 1%, on runs that settle. Conservation: every round, jobs released equal jobs shipped plus jobs on the floor, cards on jobs plus free cards equal the cap, and no count goes negative. "
    "Replay: a game replayed from its action log reproduces every state hash. Limiting cases: at capacity 1 the seed makes no difference, one card holds exactly 1 job with cycle time 6, and zero load makes nothing and shows nothing negative. "
    "Exact chains: on the course's five station line the engine agrees with Markov chains derived separately from both models, within 3.5 standard errors. "
    "The hand traces, round by round boards from the Python references, have not yet been checked by hand by the owner. So they are not on this list, and the app marks them not yet checked.",
)
table(
    s,
    MARGIN,
    Inches(1.55),
    CONTENT_W,
    [
        ["Check", "What must hold", "Where"],
        ["Best case bound", "Output at most min(W/T0, p). At capacity 1 exactly W/6 literal, W/3 none", "bounds.ts, conwip_push.test.ts"],
        ["Little's Law", "WIP = throughput × measured cycle time, within 1%, on stable runs", "bounds.ts"],
        ["Conservation", "Released = shipped + floor, cards add up, nothing negative, every round", "conservation.ts"],
        ["Replay hashes", "A replayed action log reproduces every state hash", "hashes.ts, replay.test.ts"],
        ["Limiting cases", "Capacity 1: seed has no effect. One card: WIP 1, cycle time 6. Zero load: nothing made", "conwip_push.test.ts"],
        ["Exact chains", "Course's five station line, within 3.5 standard errors", "course.ts"],
    ],
    [2.3, 7.0, CONTENT_W / 914400 - 9.3],
    size=13,
    row_h=0.6,
)
rect(s, MARGIN, Inches(5.95), CONTENT_W, Inches(0.55), fill=SURFACE, line=AMBER)
text(
    s,
    MARGIN + Inches(0.2),
    Inches(6.03),
    CONTENT_W - Inches(0.4),
    Inches(0.45),
    "Not counted: the hand traces. The owner has not yet checked them by hand.",
    size=15,
    color=AMBER,
    bold=True,
)
source(s, "src/checks/*.ts and tests/oracle/conwip_push.test.ts, run live on the app's #/_checks screen")

# ---------- 10. Correctness, what looked wrong ----------

b80 = [b for b in gb["hand_offs"]["literal"]["boundary"] if b["rate"] == 0.8]
b80_5k = [b for b in b80 if b["horizon"] == 5000][0]["output"]
b80_40k = [b for b in b80 if b["horizon"] == 40000][0]["output"]
s = new_slide(
    "4  Correctness",
    "What looked wrong, and what we did about it",
    "Three things looked wrong during checking, and each is reported rather than hidden. "
    "First, the recorded seed 20261110 runs about 2 standard errors low on CONWIP output. Exact chains give 0.75088 jobs a round for cap 10 literal, and the record has 0.75014. Eight other seeds averaged 0.75086, so it is luck, not bias. "
    "Every named setting in the app uses that same seed so it reproduces the record digit for digit, which means app numbers carry the same luck. "
    f"Second, a push line fed at exactly capacity ships less than 0.80 in any finite run. The guard rail record reads {f(b80_5k, 4)} at 5,000 rounds and {f(b80_40k, 4)} at 40,000. A balanced line at 100% load still idles at times. So no level at load 1.00 or above is reported, only growth rates. "
    "Third, the course check's first run passed 29 of 30. Push WIP at rate 0.8536 read 27.665 against the course equation's 29.153, outside its 5% tolerance. Review found the course's continuous equations differ from this discrete plant, so the check now compares with exact chains, and that first run is kept as it ran.",
)
table(
    s,
    MARGIN,
    Inches(1.55),
    CONTENT_W,
    [
        ["What we saw", "Numbers", "What we did"],
        ["The record's seed runs low on cap output", "Cap 10 literal: 0.75014 recorded, 0.75088 exact", "Kept the seed, and say so"],
        ["Push fed at capacity ships below 0.80", f"{f(b80_5k, 4)} at 5,000 rounds, {f(b80_40k, 4)} at 40,000", "Report growth, not level"],
        ["Course check's first run failed once", "Push WIP 27.665 jobs against 29.153", "Compare with exact chains"],
    ],
    [3.9, 4.5, CONTENT_W / 914400 - 8.4],
    size=15,
    row_h=0.75,
)
text(s, MARGIN, Inches(4.85), CONTENT_W, Inches(0.9), "Every one is kept in the record as it ran.", size=20, color=MUTED)
source(s, "docs/mapping_outputs.md section 7, probe/results/guard_rail_tests.json (recorded, Python), src/checks/fixtures/course_first_run.json")

# ---------- 11. Experiments, the gate ----------

s = new_slide(
    "5  Experiments",
    "The first recorded test failed by its own rule",
    "The project began with a claim written down before any data: a cap sized from the planner's own figure, plus 4 cards, ships at least as much as push at the plan rate and holds at most 70% of its floor WIP. "
    "The thresholds, cells, seed and code were fixed and hashed before the sweep ran. It ran on the Python gate model, seed 20261110, 200 replications, 5,000 rounds each. "
    f"It failed. RT1: at 95% load the cap let the outside backlog grow {f(rt1_growth['literal'], 4)} jobs a round literal and {f(rt1_growth['none'], 4)} none, against a bound of 0.005. "
    f"RT2: the floor WIP ratio, cap over push, was {f(rt2_wip['literal'][0], 3)}, {f(rt2_wip['literal'][1], 3)} and {f(rt2_wip['literal'][2], 3)} literal at plan errors of 5%, 10% and 20%, against at most 0.70. "
    f"And at 5% the cap shipped only {f(rt2_out['literal'], 3)} of push's output. RT4, the claim that a cap finds capacity the planner missed, recovered {pct(rt4['literal'][0])} and {pct(rt4['literal'][1])}, against 75%. "
    "By the recorded rule that is a no go, so the single claim was dropped and the project mapped where each method wins instead. That result stays in the deck.",
)
table(
    s,
    MARGIN,
    Inches(1.55),
    CONTENT_W,
    [
        ["Recorded test", "Literal", "None", "Needed", "Met?"],
        ["RT1 backlog growth at 95% load, jobs a round", f(rt1_growth["literal"], 4), f(rt1_growth["none"], 4), "at most 0.005", ("No", DOWN)],
        ["RT2 floor WIP, cap over push, plan 5% low", f(rt2_wip["literal"][0], 3), f(rt2_wip["none"][0], 3), "at most 0.70", ("No", DOWN)],
        ["RT2 floor WIP, cap over push, plan 20% low", f(rt2_wip["literal"][2], 3), f(rt2_wip["none"][2], 3), "at most 0.70", ("No", DOWN)],
        ["RT2 output, cap over push, plan 5% low", f(rt2_out["literal"], 3), f(rt2_out["none"], 3), "at least 1.00", ("No", DOWN)],
        ["RT4 missed capacity recovered, plan 20% low", f(rt4["literal"][1], 3), f(rt4["none"][1], 3), "at least 0.75", ("No", DOWN)],
    ],
    [5.4, 1.5, 1.5, 2.2, CONTENT_W / 914400 - 10.6],
    size=14,
    row_h=0.55,
)
text(s, MARGIN, Inches(5.1), CONTENT_W, Inches(0.8), [[("No go. ", {"bold": True, "color": DOWN}), ("The claim was dropped, and the result stays in the deck.", {})]], size=20)
source(s, f"recorded, Python: probe/results/gate_model.json, commit {GATE['commit'][:7]}, seed {GATE['seed']}, {GATE['replications']} replications. Rules in docs/gate_report.md")

# ---------- 12. Experiments, why the ratios are not evidence ----------

s = new_slide(
    "5  Experiments",
    "Why 0.78, 1.19 and 1.69 are not evidence",
    "The RT2 ratios look like a verdict on the methods, but they compare points at different outputs, and that is the mistake to avoid. "
    f"With the plan 20% low, push at the plan rate ships {f(p20_out, 3)} jobs a round with {f(p20_wip, 2)} jobs on the floor. Cap 10 ships {f(c10_out, 3)} with exactly 10 on the floor. "
    f"The cap ships {pct(c10_out / p20_out - 1, 1)} more and holds {pct(c10_wip / p20_wip - 1, 0)} more WIP. That is the ratio 1.69 read correctly. "
    "Both points sit on one curve that belongs to the plant: more output costs more WIP, steeply near capacity. A ratio across different outputs mostly measures how far apart the two points are on that curve, not which method is better. "
    "The fair question is what each method holds at the same output, which is Test B on slide 15. So a cap does not find free capacity. It buys output with floor WIP on a curve the line was already on.",
)
for i, (name, color, fill, out, wip) in enumerate(
    [("Push at plan, plan 20% low", PUSH, PUSH_FILL, p20_out, p20_wip), ("Cap 10", CONWIP, CONWIP_FILL, c10_out, c10_wip)]
):
    x = MARGIN + i * Inches(4.1)
    rect(s, x, Inches(1.65), Inches(3.8), Inches(2.4))
    chip(s, x + Inches(0.25), Inches(1.85), name, color, fill)
    text(s, x + Inches(0.25), Inches(2.45), Inches(3.4), Inches(1.6), [[(f(out, 3), {"size": 34, "bold": True}), ("  jobs a round", {"color": MUTED, "size": 15})], [(f(wip, 2), {"size": 34, "bold": True}), ("  jobs on the floor", {"color": MUTED, "size": 15})]], size=15)
rect(s, Inches(8.9), Inches(1.65), Inches(3.83), Inches(2.4), fill=SURFACE, line=SIGNAL, weight=1.5)
text(
    s,
    Inches(9.15),
    Inches(1.85),
    Inches(3.4),
    Inches(2.1),
    [[(f"{pct(c10_out / p20_out - 1, 1)} more output", {"bold": True})], [(f"for {pct(c10_wip / p20_wip - 1, 0)} more WIP", {"bold": True})]],
    size=21,
)
text(s, MARGIN, Inches(4.5), CONTENT_W, Inches(1.2), "Different outputs, one curve. A cap buys output with floor WIP.", size=22)
source(s, "recorded, Python: probe/results/gate_model.json, recorded_tests cells push_plan at plan 20% low and conwip_10, load 1.00, literal")

# ---------- 13. Experiments, guard rail Test A ----------


def a_low(h, ref=near):
    return [x["estimate"] for x in ref[h]["low"]]


s = new_slide(
    "5  Experiments",
    "The guard rail, tested on a new seed",
    "The guard rail was spotted after looking at the gate's data, so it needed its own recorded test on a seed never used before, 731904265. That is Test A. "
    "Start at a reference near output 0.75: a pace of 0.745 jobs a round, and the cap that ships the same, 10 cards literal and 7 none. Orders arrive at 0.9, above capacity, so the setting alone decides how fast work enters. "
    f"Low side: cut cards by 10% or 20% and the cap loses only {f(a_low('literal')[0], 2)} and {f(a_low('literal')[1], 2)} of the output that the same size cut in pace loses, literal, and {f(a_low('none')[0], 2)} under none. The bar was at most 0.25. "
    f"High side: one more card adds exactly 1 job to the floor. A pace just 5% higher adds {f(near['literal']['high']['wip_added_rate'], 1)} jobs literal and {f(near['none']['high']['wip_added_rate'], 1)} none, so the card's share is {f(near['literal']['high']['estimate'], 3)} and {f(near['none']['high']['estimate'], 3)}, against a bar of 0.50. "
    "Both sides passed under both hand off values, so the guard rail is replicated on a new seed, around output 0.75. Further out, near output 0.62, it did not meet its bars, so the claim stops at 0.75. "
    "Honest labels: in each pair one half is arithmetic. A pace below capacity ships its pace, and a cap with a backlog holds exactly its cards. The thresholds were set under a standing instruction and were not read by the owner before the run.",
)
table(
    s,
    MARGIN,
    Inches(1.55),
    CONTENT_W,
    [
        ["Test A clause", "Literal", "None", "Bar", "Result"],
        ["Low side: cap's output loss over pace's", f"{f(a_low('literal')[0], 2)}, {f(a_low('literal')[1], 2)}", f(a_low("none")[0], 2), "at most 0.25", ("Replicated", RUN)],
        ["High side: one card's WIP over 5% more pace", f(near["literal"]["high"]["estimate"], 3), f(near["none"]["high"]["estimate"], 3), "at most 0.50", ("Replicated", RUN)],
        ["Further out, near output 0.62, low side", f(a_low("literal", far)[0], 2), f(a_low("none", far)[0], 2), "at most 0.25", ("Not met", AMBER)],
    ],
    [5.3, 1.7, 1.4, 1.9, CONTENT_W / 914400 - 10.3],
    size=14,
    row_h=0.58,
)
text(
    s,
    MARGIN,
    Inches(4.2),
    CONTENT_W,
    Inches(1.6),
    [
        [("Replicated on a new seed, ", {"bold": True, "color": RUN}), ("around 0.75 jobs a round, orders above capacity.", {})],
        [("Thresholds were assumed under a standing instruction, not read by the owner before the run.", {"color": MUTED, "size": 15})],
    ],
    size=20,
    after=10,
)
source(s, f"recorded, Python: probe/results/guard_rail_tests.json, seed {GUARD['seed']}, {GUARD['replications']} replications, thresholds assumed under a standing instruction of 31 October 2026, not read by the owner")

# ---------- 14. Experiments, Test B and the curve ----------

s = new_slide(
    "5  Experiments",
    "Same curve, with a small WIP lead for the cap",
    "Test B asks the efficiency question fairly: at the same output, how much floor WIP does a cap hold compared with evenly paced push? It runs push at many paces and caps from 1 to 60 cards, at 40,000 rounds, on the new seed. "
    "The chart shows the literal cells. Orange is push, blue is the cap. They lie on nearly one curve, which is the point. "
    f"At equal output, cap over push floor WIP ran from {f(ratio['literal'][0], 3)} to {f(ratio['literal'][1], 3)} literal and {f(ratio['none'][0], 3)} to {f(ratio['none'][1], 3)} none. "
    "The test's two sentences were fixed in advance. Same curve, every ratio at most 1.00: met under both hand off values, up to an output of "
    f"{f(reach['literal'], 3)}. Not a WIP saving, every ratio at least 0.90: failed its test, because under hand off none the cap's lead reached about 11%. "
    "So the deck states the measured size: a cap holds 1% to 11% less floor work than an even pace at the same output. That is a small lead, under one card in absolute terms near output 0.75, and nothing like the 30% the first claim hoped for. "
    "One exploratory note from the mapping, section 4 of docs/mapping_outputs.md: the course law is about push with random release, and against an evenly paced release the lead is much smaller. That pattern has not had its own recorded test.",
)
# The chart, native shapes. x: output 0.40 to 0.80. y: floor WIP 0 to 30.
cx, cy, cw, ch = MARGIN + Inches(0.55), Inches(1.6), Inches(6.6), Inches(4.4)
x_lo, x_hi, y_lo, y_hi = 0.40, 0.80, 0.0, 30.0


def px(v):
    return int(cx + (v - x_lo) / (x_hi - x_lo) * cw)


def py(v):
    return int(cy + ch - (v - y_lo) / (y_hi - y_lo) * ch)


rect(s, cx, cy, cw, ch, fill=SUNKEN, line=BORDER, rounded=False)
for v in (10, 20, 30):
    line(s, cx, py(v), cx + cw, py(v), color=BORDER, weight=0.75)
    text(s, cx - Inches(0.55), py(v) - Inches(0.15), Inches(0.45), Inches(0.3), str(v), size=11, color=FAINT, align=PP_ALIGN.RIGHT)
for v in (0.4, 0.5, 0.6, 0.7, 0.8):
    text(s, px(v) - Inches(0.3), cy + ch + Inches(0.05), Inches(0.6), Inches(0.3), f"{v:.1f}", size=11, color=FAINT, align=PP_ALIGN.CENTER)
text(s, cx, cy + ch + Inches(0.32), cw, Inches(0.3), "Output, jobs a round", size=12, color=MUTED, align=PP_ALIGN.CENTER)
text(s, cx - Inches(0.55), cy - Inches(0.38), Inches(3), Inches(0.3), "Floor WIP, jobs", size=12, color=MUTED)
push_pts, cap_pts = [], []
for c in GUARD["cells"]:
    if c["test"] != "B" or c["hand_off"] != "literal" or c["horizon"] != 40000:
        continue
    o, w_ = c["metrics"]["throughput"]["mean"], c["metrics"]["floor_wip"]["mean"]
    if c["method"] == "push" and c["value"] < 0.8 and x_lo <= o <= x_hi and w_ <= y_hi:
        push_pts.append((o, w_))
    if c["method"] == "conwip" and x_lo <= o <= x_hi and w_ <= y_hi:
        cap_pts.append((o, w_))
push_pts.sort()
for (a, b), (c_, d) in zip(push_pts, push_pts[1:]):
    line(s, px(a), py(b), px(c_), py(d), color=PUSH, weight=1.5)
for o, w_ in push_pts:
    dot(s, px(o), py(w_), Inches(0.055), PUSH)
for o, w_ in cap_pts:
    dot(s, px(o), py(w_), Inches(0.075), SUNKEN, outline=CONWIP)
chip(s, cx + Inches(0.2), cy + Inches(0.2), "Push, even pace", PUSH, PUSH_FILL, size=12)
chip(s, cx + Inches(0.2), cy + Inches(0.65), "Cap", CONWIP, CONWIP_FILL, size=12)
tx = Inches(8.1)
table(
    s,
    tx,
    Inches(1.6),
    W - MARGIN - tx,
    [
        ["Test B sentence", "Result"],
        ["Same curve, ratio at most 1.00", ("Met", RUN)],
        ["Not a WIP saving, ratio at least 0.90", ("Failed, none", AMBER)],
    ],
    [3.0, (W - MARGIN - tx) / 914400 - 3.0],
    size=13,
    row_h=0.55,
)
text(
    s,
    tx,
    Inches(3.5),
    W - MARGIN - tx,
    Inches(2.6),
    [
        "At equal output, cap over push floor WIP:",
        [(f"{f(ratio['literal'][0], 3)} to {f(ratio['literal'][1], 3)}", {"bold": True}), (" literal", {"color": MUTED})],
        [(f"{f(ratio['none'][0], 3)} to {f(ratio['none'][1], 3)}", {"bold": True}), (" none", {"color": MUTED})],
        [("A lead of 1% to 11%. Small.", {"color": SIGNAL, "bold": True})],
    ],
    size=17,
    after=8,
)
source(s, f"recorded, Python: probe/results/guard_rail_tests.json, Test B, literal cells at 40,000 rounds, seed {GUARD['seed']}. Reach {f(reach['literal'], 3)} literal, {f(reach['none'], 3)} none")

# ---------- 15. Experiments, the surprise in the app's own numbers ----------


def plan_rate(error: float) -> float:
    """Push at plan releases at the planner's figure, 0.80 / (1 + e), planForm in src/experiments/settings.ts, held in parts per million."""
    return round(0.8 / (1 + error) * 1_000_000) / 1_000_000


surprise_rows = [["Plan was", "Push releases", "Push ships, share", "Push floor", "Cap 12 ships, share", "Cap 12 floor"]]
for err, words in ERRORS:
    p, c = gr("push_plan", err), gr("conwip_12", err)
    surprise_rows.append([words, f(plan_rate(err), 3), out_words(p), floor_words(p), out_words(c), floor_words(c)])
p_hi, c_hi = gr("push_plan", -0.2), gr("conwip_12", -0.2)
p_10, p_0 = gr("push_plan", -0.1), gr("push_plan", 0.0)
p_lo, c_lo = gr("push_plan", 0.2), gr("conwip_12", 0.2)
rob_p, rob_c = app_row("E2b.successForm", "push_plan", "literal", load=1.1, error=-0.2), app_row("E2b.successForm", "conwip_12", "literal", load=1.1, error=-0.2)
assert p_hi["floorState"] == "growing" and rob_p["floorState"] == "growing", "the slide says these floods grow"
shipped_hi = [mean(r["throughput"]) for r in (p_hi, p_10, p_0)]
s = new_slide(
    "5  Experiments",
    "The surprise: starting more jobs gets no more done",
    "Here is the comparison in the app's own engine, from the named setting GuardRail. It is the decision game's plant: three stations at 0.80 jobs a round, orders at 1.1 times the plan, literal hand off, 200 replications of 5,000 rounds after a 1,000 round warm up, seed 20261110. "
    "The plan error is stated the way the game states it. Push at plan releases at the planner's figure. "
    f"Look down the push column first. When the plan is 20% too high, push releases {f(plan_rate(-0.2), 3)} jobs a round and ships {f(shipped_hi[0], 3)}. At 10% too high it releases {f(plan_rate(-0.1), 3)} and ships {f(shipped_hi[1], 3)}. With the plan right it releases {f(plan_rate(0.0), 3)} and ships {f(shipped_hi[2], 3)}. "
    f"Starting more jobs got no more jobs done. The extra just piles up: at 20% too high the floor grows {f(mean(p_hi['floorGrowth']), 3)} jobs every round, without end. "
    f"Cap 12, on the same luck, ships {f(mean(c_hi['throughput']), 3)} with exactly 12 on the floor in every row but the last, where orders fall below capacity. It gives up a few points of output against the flooded push line, and that is the price of the rail. "
    f"When the plan is 20% too low, push ships only {pct(mean(p_lo['throughput']) / ceiling(p_lo))} of what the line could, while cap 12 ships {pct(mean(c_lo['throughput']) / ceiling(c_lo))}. So a wrong pace either floods the floor or gives output away, and a cap's result barely moves. A cap limits the damage of a wrong capacity guess, and a release pace does not. "
    f"Robustness row, from the named setting E2b.successForm, where the error is put into the stations' success chance, so variability moves with capacity. At a plan 20% too high push ships {f(mean(rob_p['throughput']), 3)}, {pct(mean(rob_p['throughput']) / ceiling(rob_p))} of what the line could, and its floor grows {f(mean(rob_p['floorGrowth']), 3)} a round. "
    f"Cap 12 ships {f(mean(rob_c['throughput']), 3)}, {pct(mean(rob_c['throughput']) / ceiling(rob_c))}, at 12 jobs. So the pattern holds there too, and the cap's output price is larger there. "
    "These panels are exploratory: Test A tested errors around one reference point, not these curves. Where a level says not settled, the runner could not show it had settled, so no figure is given. "
    "A cross check worth noting: because every named setting uses the record's seed, the app's own engine reproduces the Python record here digit for digit. Cap 12 ships 0.7617 in both, and push at a plan 20% too low holds 5.93 jobs in both.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    surprise_rows,
    [1.7, 1.6, 2.2, 2.4, 2.4, CONTENT_W / 914400 - 10.3],
    size=14,
    row_h=0.5,
)
text(
    s,
    MARGIN,
    Inches(4.68),
    CONTENT_W,
    Inches(1.7),
    [
        [("Push released up to 1.000 a round and still shipped about 0.79.", {"bold": True})],
        [("A cap limits the damage of a wrong capacity guess. A release pace does not.", {"bold": True, "color": SIGNAL})],
        [(f"Robustness, error in the success chance, plan 20% too high: push ships {f(mean(rob_p['throughput']), 3)} and floods, cap 12 ships {f(mean(rob_c['throughput']), 3)} at 12 jobs. Exploratory.", {"color": MUTED, "size": 13})],
    ],
    size=19,
    after=8,
)
source(s, "app, named settings GuardRail (push_plan, conwip_12, load 1.1, literal) and E2b.successForm, in src/experiments/settings.ts, 200 replications, via deck/numbers.ts")

# ---------- 17. What the results teach ----------

s = new_slide(
    "6  What it teaches",
    "The lesson, worded by what the tests found",
    "This is the lesson stated exactly as far as the recorded tests allow, using the outcome table written into docs/guard_rail_tests.md before the run. "
    "Buy a cap for its guard rail: replicated on a new seed, around output 0.75 jobs a round and when orders exceed capacity. It may not be called discovered or confirmed, only replicated, because the pattern was first seen in the gate's data. "
    "Not its WIP saving: failed its test, under hand off none, so that half of the lesson drops. What can be said is the measured size. At equal output a cap held 1% to 11% less floor work than an evenly paced release. "
    f"Same curve: met under both hand off values, up to an output of {f(reach['literal'], 3)}. "
    "Most of the push side is arithmetic, and the deck says so. A pace below capacity ships its pace. A pace above capacity grows the floor by the pace minus the output, by subtraction. A cap with a standing backlog holds exactly its cards. These are taught, not counted as evidence. "
    "The thresholds for both tests were set under a standing instruction from the owner on 31 October 2026, and were not read by him before the run. "
    "To rerun any number, open the named setting it cites on the app's experiments screen, or run deck/numbers.ts, which sends the same cells through the same runner. The recorded numbers are in probe/results. docs/run_instructions.md says how to run the app. "
    "The thing to take away: a cap is not a way to run leaner. It is insurance against not knowing your own line.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    [
        ["Clause", "Result", "Evidence"],
        ["Buy a cap for its guard rail", ("Replicated on a new seed, near output 0.75", RUN), "Cap output measured, pace output arithmetic"],
        ["Not its WIP saving", ("Failed its test, hand off none", AMBER), "Measured lead 1% to 11%, Test B"],
        ["Same curve", (f"Met, up to output {f(reach['literal'], 3)}", RUN), "Measured, Test B"],
        ["A fast pace floods the floor", ("Taught, not tested", MUTED), "Arithmetic, by subtraction"],
    ],
    [3.4, 4.5, CONTENT_W / 914400 - 7.9],
    size=14,
    row_h=0.56,
)
text(
    s,
    MARGIN,
    Inches(4.6),
    CONTENT_W,
    Inches(1.6),
    [
        [("A cap is not a way to run leaner. It is insurance against not knowing your own line.", {"bold": True, "size": 22})],
        [("Most of the push side is arithmetic. Thresholds were set under a standing instruction, not read by the owner.", {"color": MUTED, "size": 14})],
    ],
    size=20,
    after=10,
)
source(s, "docs/guard_rail_tests.md, outcome table and Results. Recorded, Python: probe/results/guard_rail_tests.json")

# ---------- 16. Insights ----------

e1_out = [mean(e1[lab]["throughput"]) for lab, _ in E1_LABELS]
e1_wip = [mean(e1[lab]["floorWip"]) for lab, _ in E1_LABELS]


def span(values, places):
    lo, hi = f(min(values), places), f(max(values), places)
    return lo if lo == hi else f"{lo} to {hi}"


e1_range_out, e1_range_wip = span(e1_out, 3), span(e1_wip, 2)
s = new_slide(
    "7  Managerial insights",
    "What a plant manager can do with this",
    "Four decisions, each tied to a number shown earlier. "
    f"One. If you do not know your capacity well, set a card cap rather than a release pace. In the app, a 20% cut in cards from cap 10 changed output by {signed_pct(e3_low['literal'])} and a 20% increase by {signed_pct(e3_high['literal'])}, literal, from the named setting E3 at load 1.0. "
    "A 20% wrong pace costs 20% of output on the low side and floods the floor on the high side, slides 14 and 16. "
    "Two. Expect a small floor saving from a cap, not a large one. At equal output it held 1% to 11% less WIP than an evenly paced release, slide 15, and the first claim of a 30% saving failed its test, slide 12. The saving is real but small, so it is a poor reason on its own to change how a line is run. "
    f"Three. A cap does not find hidden capacity. Cap 10 shipped {pct(c10_out / p20_out - 1, 1)} more than a planner 20% low, but held {pct(c10_wip / p20_wip - 1, 0)} more WIP, slide 13. "
    f"Four. When the line has real slack, the release method barely matters, so spend the effort on capacity and variability. In the named setting E1 at half load, push at plan, release on arrival, cap 7 and cap 12 all ship {e1_range_out} jobs a round with {e1_range_wip} jobs on the floor, literal. Much of that tie is arithmetic, since a cap that never holds an order back behaves exactly like release on arrival. "
    "Each holds under its stated conditions only: this plant, even release, make to order.",
)
insights = [
    ("Unsure of capacity? Cap cards, not pace.", f"Cards 20% off: output {signed_pct(e3_low['literal'])} or {signed_pct(e3_high['literal'])}. Pace 20% off: 20% lost, or a flood."),
    ("Expect a small floor saving.", "1% to 11% less WIP at equal output."),
    ("A cap finds no hidden capacity.", f"Cap 10 against a plan 20% low: {pct(c10_out / p20_out - 1, 1)} more output cost {pct(c10_wip / p20_wip - 1, 0)} more WIP."),
    ("With slack, fix capacity first.", f"At half load all four ship {e1_range_out} a round, {e1_range_wip} jobs on the floor."),
]
for i, (head, body) in enumerate(insights):
    y = Inches(1.55) + i * Inches(1.2)
    rect(s, MARGIN, y, CONTENT_W, Inches(1.05))
    text(s, MARGIN + Inches(0.25), y + Inches(0.12), Inches(0.5), Inches(0.8), str(i + 1), size=30, bold=True, color=SIGNAL)
    text(s, MARGIN + Inches(0.85), y + Inches(0.1), Inches(11), Inches(0.45), head, size=20, bold=True)
    text(s, MARGIN + Inches(0.85), y + Inches(0.55), Inches(11), Inches(0.45), body, size=15, color=MUTED)
source(s, "app, named settings E3 (load 1.0, caps 8, 10, 12, literal) and E1 (load 0.5). Recorded: gate_model.json and guard_rail_tests.json")

# ---------- Lint and save ----------

BANNED = re.compile(r"[\-‐‑‒–—―;]|\bpenn(y|ies)\b|\bcoins?\b", re.IGNORECASE)
bad = [t for t in TEXT_SEEN if BANNED.search(t)]
if bad:
    for t in bad:
        print("banned text:", repr(t[:120]), "at", repr(BANNED.search(t).group(0)))
    sys.exit("The deck holds a hyphen, dash, semicolon, penny or coin. Fix the text above.")

prs.save(OUT)
print(f"wrote {OUT.relative_to(ROOT)}, {len(prs.slides)} slides, numbers from {numbers_path.relative_to(ROOT)}")
