"""Builds deck/hold_the_line.pptx, the course deck for Hold the Line.

Run from the repository root:

    python3 deck/build_deck.py

It reads four files and nothing else for its numbers:

* deck/mrp_vs_cards.json, the MRP against cards comparison replicated 2,000 times, the card count
  sweep and the Little's Law check, written by deck/mrp_vs_cards.ts through SimLine in
  src/ui/simModel.ts, the model the Watch screen runs.
* deck/numbers.json, the guard rail numbers, written by deck/numbers.ts from named settings in
  src/experiments/settings.ts through the project's own runner.
* probe/results/gate_model.json, the recorded gate tests (Python model).
* probe/results/guard_rail_tests.json, the recorded guard rail tests (Python model).

Screenshots come from docs/readme (made from the trailer) and deck/images (the live correctness
page and one browser test screenshot). deck/images/play-kanban2-1440-dark.png is a copy of the
screenshot tests/e2e/modes.spec.ts writes to docs/design_screens, which git does not track. Copy it
again if that screen changes. Every name on them is made up.

The deck is made for Google Slides and PowerPoint: Arial only, plain shapes, pictures and native
tables, no animations, no embedded fonts and no SmartArt. Every slide has speaker notes. The build
refuses to write the file if any slide or note text holds a hyphen, a dash, a semicolon, "penny" or
"coin", or any text smaller than 12 points.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import datetime
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.dml import MSO_LINE
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "deck" / "hold_the_line.pptx"
SITE = "https://hold-the-line-beta.vercel.app"

# ---------- Records ----------

quick = "--quick" in sys.argv
numbers_path = ROOT / "deck" / ("numbers.quick.json" if quick else "numbers.json")
mv_path = ROOT / "deck" / ("mrp_vs_cards.quick.json" if quick else "mrp_vs_cards.json")
NUM = json.loads(numbers_path.read_text())
MV = json.loads(mv_path.read_text())
if (NUM["quick"] or MV["quick"]) and not quick:
    sys.exit("A number file is a quick run. Run the full deck/numbers.ts and deck/mrp_vs_cards.ts first.")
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


def iv(i: dict, places: int = 1) -> str:
    """A mean with its 95% interval, in words."""
    return f"{f(i['mean'], places)} ({f(i['lo'], places)} to {f(i['hi'], places)})"


def comma(n: int) -> str:
    return f"{n:,}"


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
KANBAN = RGBColor(0x45, 0xCE, 0xBC)
MRP = RGBColor(0xB9, 0xA2, 0xFF)
FONT = "Arial"
MIN_PT = 12

W, H = Inches(13.333), Inches(7.5)
MARGIN = Inches(0.6)
CONTENT_W = W - 2 * MARGIN

TEXT_SEEN: list[str] = []  # every string on a slide or in its notes, for the lint
SIZES_SEEN: list[float] = []  # every font size used, for the 12 point floor


def seen(text: str) -> str:
    TEXT_SEEN.append(text)
    return text


prs = Presentation()
# Links take the theme's link color, so set it to the deck's blue instead of the default pure blue
from pptx.opc.constants import RELATIONSHIP_TYPE as _RT
_theme = prs.slide_master.part.part_related_by(_RT.THEME)
_xml = _theme.blob.decode()
_xml = re.sub(r"<a:hlink>.*?</a:hlink>", '<a:hlink><a:srgbClr val="73ACFF"/></a:hlink>', _xml, flags=re.S)
_xml = re.sub(r"<a:folHlink>.*?</a:folHlink>", '<a:folHlink><a:srgbClr val="73ACFF"/></a:folHlink>', _xml, flags=re.S)
_theme._blob = _xml.encode()
prs.slide_width, prs.slide_height = W, H
# The blank template carries its own author and a 2013 date, so set ours.
prs.core_properties.author = prs.core_properties.last_modified_by = "Sagar Devaraju"
prs.core_properties.title = "Hold the Line"
prs.core_properties.created = prs.core_properties.modified = datetime.now()
BLANK = prs.slide_layouts[6]
SLIDE_NO = [0]


def style_run(run, size: float, color: RGBColor, bold: bool = False, italic: bool = False) -> None:
    SIZES_SEEN.append(size)
    run.font.name = FONT
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color


def text(slide, x, y, w, h, paragraphs, size: float = 18, color: RGBColor = INK, bold: bool = False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spacing: float = 1.15, after: float = 6):
    """paragraphs: a string, or a list of strings or lists of (text, overrides) runs. An override may carry a link."""
    box = slide.shapes.add_textbox(int(x), int(y), int(w), int(h))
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
            if "link" in over:
                r.hyperlink.address = over["link"]
    return box


def rect(slide, x, y, w, h, fill: RGBColor | None = SURFACE, line: RGBColor | None = BORDER, rounded: bool = True, weight: float = 1):
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE, int(x), int(y), int(w), int(h))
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


def line(slide, x1, y1, x2, y2, color: RGBColor = BORDER, weight: float = 1.25, dash=None):
    conn = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, int(x1), int(y1), int(x2), int(y2))
    conn.line.color.rgb = color
    conn.line.width = Pt(weight)
    if dash is not None:
        conn.line.dash_style = dash
    return conn


def dot(slide, cx, cy, r, fill: RGBColor, outline: RGBColor | None = None):
    shape = slide.shapes.add_shape(MSO_SHAPE.OVAL, int(cx - r), int(cy - r), int(2 * r), int(2 * r))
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


def picture(slide, path: str, x, y, w=None, h=None, crop: tuple[float, float, float, float] | None = None, frame: bool = True):
    """path is relative to the repository root. crop is left, top, right, bottom as shares of the image."""
    pic = slide.shapes.add_picture(str(ROOT / path), int(x), int(y), None if w is None else int(w), None if h is None else int(h))
    if crop:
        left, top, right, bottom = crop
        pic.crop_left, pic.crop_top, pic.crop_right, pic.crop_bottom = left, top, right, bottom
        # Keep the aspect of what is left after cropping.
        ow, oh = pic.image.size
        vis_w, vis_h = ow * (1 - left - right), oh * (1 - top - bottom)
        if w is not None and h is None:
            pic.width = int(w)
            pic.height = int(w * vis_h / vis_w)
        elif h is not None and w is None:
            pic.height = int(h)
            pic.width = int(h * vis_w / vis_h)
    if frame:
        pic.line.color.rgb = BORDER
        pic.line.width = Pt(1)
    return pic


def table(slide, x, y, w, rows: list[list], widths: list[float], size: float = 13, row_h: float = 0.42, header: bool = True):
    """rows: lists of cell strings, or (string, color) pairs. widths in inches, summing to w."""
    shape = slide.shapes.add_table(len(rows), len(widths), int(x), int(y), int(w), Inches(row_h * len(rows)))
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


def rest(widths: list[float], total=CONTENT_W) -> float:
    """The width left for a table's last column, in inches."""
    return total / 914400 - sum(widths)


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
    text(slide, W - MARGIN - Inches(1.2), H - Inches(0.45), Inches(1.2), Inches(0.3), str(SLIDE_NO[0]), size=12, color=FAINT, align=PP_ALIGN.RIGHT)
    slide.notes_slide.notes_text_frame.text = seen(notes)
    return slide


def source(slide, words: str):
    text(slide, MARGIN, H - Inches(0.5), W - 2 * MARGIN - Inches(1.4), Inches(0.42), "Source: " + words, size=12, color=FAINT, spacing=1.0, after=0)


def bullets(slide, x, y, w, h, items: list, size: float = 17, after: float = 12, color: RGBColor = INK):
    """Short lines, each with a small signal mark in front."""
    paras = []
    for item in items:
        runs = [(item, {})] if isinstance(item, str) else item
        paras.append([("■  ", {"color": SIGNAL, "size": max(MIN_PT, size * 0.7)})] + runs)
    return text(slide, x, y, w, h, paras, size=size, after=after, color=color)


class Chart:
    """A plain chart from shapes: a frame, grid lines, tick labels and axis titles."""

    def __init__(self, slide, x, y, w, h, xr, yr, xticks, yticks, xlabel, ylabel, xfmt=str, yfmt=str):
        self.s, self.x, self.y, self.w, self.h, self.xr, self.yr = slide, x, y, w, h, xr, yr
        rect(slide, x, y, w, h, fill=SUNKEN, line=BORDER, rounded=False)
        for v in yticks:
            line(slide, x, self.py(v), x + w, self.py(v), color=BORDER, weight=0.75)
            text(slide, x - Inches(0.75), self.py(v) - Inches(0.16), Inches(0.68), Inches(0.32), yfmt(v), size=12, color=FAINT, align=PP_ALIGN.RIGHT)
        for v in xticks:
            text(slide, self.px(v) - Inches(0.4), y + h + Inches(0.04), Inches(0.8), Inches(0.3), xfmt(v), size=12, color=FAINT, align=PP_ALIGN.CENTER)
        text(slide, x, y + h + Inches(0.32), w, Inches(0.3), xlabel, size=12, color=MUTED, align=PP_ALIGN.CENTER)
        text(slide, x - Inches(0.75), y - Inches(0.4), Inches(5), Inches(0.3), ylabel, size=12, color=MUTED)

    def px(self, v):
        return int(self.x + (v - self.xr[0]) / (self.xr[1] - self.xr[0]) * self.w)

    def py(self, v):
        return int(self.y + self.h - (v - self.yr[0]) / (self.yr[1] - self.yr[0]) * self.h)

    def series(self, pts, color, weight=2.25, dash=None, dots=False, r=Inches(0.05)):
        for (a, b), (c, d) in zip(pts, pts[1:]):
            line(self.s, self.px(a), self.py(b), self.px(c), self.py(d), color=color, weight=weight, dash=dash)
        if dots:
            for a, b in pts:
                dot(self.s, self.px(a), self.py(b), r, color)

    def key(self, x, y, entries, size=13):
        """A legend: a short line sample and a label for each entry, top down."""
        for i, (label, color, dash) in enumerate(entries):
            yy = y + i * Inches(0.34)
            line(self.s, x, yy + Inches(0.15), x + Inches(0.42), yy + Inches(0.15), color=color, weight=2.5, dash=dash)
            text(self.s, x + Inches(0.5), yy, Inches(3.6), Inches(0.3), label, size=size, color=INK)


# ---------- The MRP against cards numbers ----------

SC = {sc["id"]: sc for sc in MV["scenarios"]}
BUSY, SLACK = SC["busy"], SC["slack"]
LB = {ln["id"]: ln for ln in BUSY["lines"]}
LS = {ln["id"]: ln for ln in SLACK["lines"]}
RR = MV["readmeRound"]
REPS = MV["replications"]
ONE = MV["readmeSingleRun"]
FIRST = {r["id"]: r for r in MV["watchFirstLuck"]}


def at(lines: dict, lid: str, key: str, horizon: bool = False) -> dict:
    return lines[lid]["atHorizon" if horizon else "atReadmeRound"][key]


def m(lines: dict, lid: str, key: str, horizon: bool = False) -> float:
    return at(lines, lid, key, horizon)["mean"]


def traj(lines: dict, lid: str, what: str, rnd: int) -> float:
    t = lines[lid]["trajectory"]
    return t[what][t["round"].index(rnd)]


cap_busy = BUSY["capacityPerRound"]
load_busy = BUSY["ordersPerRound"] / cap_busy
load_slack = SLACK["ordersPerRound"] / cap_busy
gap = BUSY["mrpMinusOther"]["atReadmeRound"]["conwip"]["orderTime"]  # MRP minus cards, paired by run
gap_end = BUSY["mrpMinusOther"]["atHorizon"]["conwip"]["orderTime"]
ship_gap = BUSY["mrpMinusOther"]["atReadmeRound"]["conwip"]["shipped"]
cards_longer = -gap["mean"]
long_run = MV["longCardRun"]
sweep = {r["cards"]: r for r in MV["cardSweep"]["rows"]}
sweep_cap = MV["cardSweep"]["capacity"]

# ---------- The load sweep numbers ----------

lw_path = ROOT / "deck" / ("load_sweep.quick.json" if quick else "load_sweep.json")
LW = json.loads(lw_path.read_text())
assert LW["equivalence"]["identical"], "MRP and release on arrival must give the same rounds while the plan lasts"
LWR = {r["load"]: r for r in LW["rows"]}
LW_LOADS = [r["load"] for r in LW["rows"]]
CARD_LINES = ("conwip12", "conwip24")


def lw(load: float, lid: str) -> dict:
    return {ln["id"]: ln for ln in LWR[load]["lines"]}[lid]


def lwd(load: float, lid: str, key: str) -> dict:
    """Card line minus MRP, paired by seed."""
    return LWR[load]["cardsMinusMrp"][lid][key]


ceil12, ceil24 = sweep[12]["throughput"]["mean"], sweep[24]["throughput"]["mean"]
# The words on the load sweep, surprise, lessons and insights slides.
assert all(abs(lw(0.4, lid)["orderTime"]["mean"] - lw(0.4, "mrp")["orderTime"]["mean"]) < 0.1 and not lw(0.4, lid)["growing"] for lid in CARD_LINES), "at the lowest load the cards change nothing"
wins = [(load, lid) for load in LW_LOADS for lid in CARD_LINES if lwd(load, lid, "floorTime")["hi"] < 0 and lwd(load, lid, "orderTime")["hi"] <= 0 and lwd(load, lid, "throughput")["lo"] >= 0]
# Free wins exist only where the cards barely bind, and they are tiny. The slides say so.
win_max = max((-lwd(load, lid, "floorTime")["mean"] for load, lid in wins), default=0.0)
assert win_max < 0.05, f"a free floor time saving above 0.05 rounds: {wins}"
assert not [(load, lid) for load in LW_LOADS for lid in CARD_LINES if lwd(load, lid, "orderTime")["hi"] < 0], "the slides say cards never shortened the wait"
for load in (0.5, 0.55):
    assert lwd(load, "conwip12", "floorTime")["hi"] < 0 and lwd(load, "conwip12", "orderTime")["lo"] > 0, "12 cards cut floor time and lengthen the wait"
    assert abs(lwd(load, "conwip12", "throughput")["mean"]) < 0.001
assert lwd(0.6, "conwip24", "floorTime")["hi"] < 0 and lwd(0.6, "conwip24", "orderTime")["lo"] > 0 and abs(lwd(0.6, "conwip24", "throughput")["mean"]) < 0.001
for load in LW_LOADS:
    assert lw(load, "conwip12")["growing"] == (load > ceil12), "12 cards fall behind exactly where orders beat their ceiling"
    assert lw(load, "conwip24")["growing"] == (load > ceil24), "24 cards fall behind exactly where orders beat their ceiling"
    assert lw(load, "mrp")["growing"] == (load > 0.66), "MRP keeps up below capacity and falls behind at and above it"
assert lwd(0.6, "conwip12", "throughput")["hi"] < 0 and lwd(0.65, "conwip24", "throughput")["hi"] < 0, "over their ceiling, cards ship less than MRP"
mrp_floor_path = [traj(LB, "mrp", "floor", r) for r in (50, 100, 150, 200)]

# The slides state these in words, so the build stops if the numbers ever say otherwise.
assert load_busy > 1, "the busy setting must be over capacity, as the slides flag"
assert all(b > a for a, b in zip(mrp_floor_path, mrp_floor_path[1:])), "MRP's floor must keep growing"
assert at(LB, "conwip", "floor")["lo"] == at(LB, "conwip", "floor")["hi"] == 12, "the card floor must sit at 12"
assert gap["hi"] < 0 and gap_end["hi"] < 0, "the slides say the card line's orders wait longer"
assert cards_longer / m(LB, "mrp", "orderTime") < 0.03, "the slides call the order to ship gap under 3%"
assert ship_gap["lo"] > 0, "the slides say MRP ships a little more"
assert abs(long_run["ratio"]["mean"] - 1) < 0.001, "Little's Law on the long card runs"
assert at(LB, "mrp", "orderTime")["mean"] == at(LB, "mrp", "floorTime")["mean"], "MRP lets every order straight in here"
assert 0.15 < 12 / m(LB, "mrp", "floor") < 0.25, "the slides say the card floor is about a fifth of MRP's"
assert 0.3 < m(LB, "conwip", "floorTime") / m(LB, "mrp", "floorTime") < 0.4, "the slides say floor time is about a third"
# The README's single run reproduces from the Watch screen's first luck.
for lid in ("mrp", "conwip"):
    one, rep = ONE[lid], FIRST[lid]
    assert rep["shipped"] == one["shipped"] and rep["floor"] == one["floor"], f"README run {lid} counts"
    assert f(rep["floorTime"], 1) == f(one["floorTime"], 1) and f(rep["orderTime"], 1) == f(one["orderTime"], 1), f"README run {lid} times"
assert at(LB, "mrp", "shipped")["p90"] < ONE["mrp"]["shipped"], "the slides say the README run beat 9 in 10 runs"
assert abs(m(LS, "mrp", "orderTime") - m(LS, "conwip", "orderTime")) < 0.5, "with slack the slides call the waits equal"
assert sweep[12]["throughput"]["mean"] < 0.6, "the notes say 12 cards cannot keep up with orders of 0.60"

# ---------- Recorded numbers used on more than one slide ----------

rt = {h: GATE_STEADY[h] for h in ("literal", "none")}
rt1_growth = {h: rt[h]["RT1"][1]["backlog_growth"]["mean"] for h in rt}
rt2_wip = {h: [c["estimate"] for c in rt[h]["RT2"]] for h in rt}
rt4 = {h: [c["estimate"] for c in rt[h]["RT4"]] for h in rt}
push20 = "recorded_tests|push_plan|orders=steady|orders_over_capacity=1|error=0.2|plan_capacity=0.666667|load_at_plan=1.2|hand_off=literal"
cap10 = "recorded_tests|conwip_10|orders=steady|orders_over_capacity=1|hand_off=literal"
p20_out, p20_wip = gate_metric(push20, "throughput"), gate_metric(push20, "floor_wip")
c10_out, c10_wip = gate_metric(cap10, "throughput"), gate_metric(cap10, "floor_wip")

ga = GV["test_a"]["references"]
near, far = ga["near_capacity"]["hand_offs"], ga["further_out"]["hand_offs"]
gb = GV["test_b"]
ratio = gb["measured_ratio"]


def a_low(h, ref=near):
    return [x["estimate"] for x in ref[h]["low"]]


lead_lo = 1 - max(ratio["literal"][1], ratio["none"][1])
lead_hi = 1 - min(ratio["literal"][0], ratio["none"][0])
lead_words = f"{pct(lead_lo)} to {pct(lead_hi)}"

# App, E3: the cap curve at load 1.0.
e3 = {h: {c: app_row("E3", f"conwip_{c}", h, load=1.0) for c in (8, 10, 12)} for h in ("literal", "none")}
e3_low = {h: mean(e3[h][8]["throughput"]) / mean(e3[h][10]["throughput"]) - 1 for h in e3}
e3_high = {h: mean(e3[h][12]["throughput"]) / mean(e3[h][10]["throughput"]) - 1 for h in e3}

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


def plan_rate(error: float) -> float:
    """Push at plan releases at the planner's figure, 0.80 / (1 + e), planForm in src/experiments/settings.ts, held in parts per million."""
    return round(0.8 / (1 + error) * 1_000_000) / 1_000_000


p_hi, c_hi = gr("push_plan", -0.2), gr("conwip_12", -0.2)
p_lo, c_lo = gr("push_plan", 0.2), gr("conwip_12", 0.2)
assert p_hi["floorState"] == "growing", "the slide says this flood grows"
push_lo_lost = 1 - mean(p_lo["throughput"]) / ceiling(p_lo)

# ---------- 1. Title ----------

s = new_slide(
    "",
    "Hold the Line",
    "This deck explains one operations concept, push against pull production control, through a browser game called Hold the Line. "
    "It reads on its own, with no presenter, and follows the grading order. First the concept, then the app, then how the model works and how it was checked, "
    "then three experiments and what surprised us, then what a plant manager can do with it. "
    "Every number on a slide names where it came from. App numbers come from the app's own engine, through two scripts in the deck folder of the repository. "
    "Recorded test numbers come from the Python records in probe/results. Anything not tested is labelled exploratory or assumed. "
    "The link on this slide opens the live game. Every name that appears on a screenshot is made up.",
    title_size=48,
)
text(s, MARGIN, Inches(1.85), Inches(5.6), Inches(1.6), "Push, MRP and pull production control on a small factory line, as a game you can play, watch and run with a class", size=22, color=MUTED)
text(s, MARGIN, Inches(3.75), Inches(5.6), Inches(0.5), [[("Play it live: Hold the Line on Vercel", {"link": SITE, "color": SIGNAL, "bold": True})]], size=18)
text(
    s,
    MARGIN,
    Inches(5.2),
    Inches(5.6),
    Inches(1.4),
    ["Operations Excellence, final project", "Northwestern MEM, Prof. Michael Watson, fall 2026", "Sagar Devaraju, December 2026"],
    size=15,
    color=FAINT,
    after=2,
)
picture(s, "docs/readme/hero.jpg", Inches(6.55), Inches(1.0), w=Inches(6.2))
text(s, Inches(6.55), Inches(4.6), Inches(6.2), Inches(0.4), "A still from the trailer: a push line filling its floor.", size=13, color=FAINT)

# ---------- 2. Concept, the analogy ----------

s = new_slide(
    "1  Concept",
    "Two kitchens, same cooks, same stove",
    "Start with a kitchen on a busy night. Kitchen A starts cooking every order the moment the ticket comes in. Kitchen B has a fixed number of plates, and a cook starts a dish only when a plate is free. "
    "Both have the same cooks and the same stove, so neither can cook faster than the stove allows. When tickets arrive faster than the stove can cook, Kitchen A's counter fills with half made dishes. "
    "It does not serve more meals, because the stove was already the limit. Kitchen B keeps the counter clear, and its extra tickets wait on the rail instead. "
    "Here is the twist this project found: the diners in Kitchen B do not get their food sooner. Their tickets just wait on the rail rather than on the counter. "
    "Kitchen A is push, and MRP is push with a plan. Kitchen B is pull, and the plates are cards. The rest of the deck makes this exact.",
)
for i, (name, color, fill, body) in enumerate(
    [
        ("Kitchen A", PUSH, PUSH_FILL, "Starts every order the moment it arrives."),
        ("Kitchen B", CONWIP, CONWIP_FILL, "Starts a dish only when a plate is free."),
    ]
):
    x = MARGIN + i * Inches(6.2)
    rect(s, x, Inches(1.75), Inches(5.9), Inches(2.1))
    chip(s, x + Inches(0.3), Inches(2.0), name, color, fill)
    text(s, x + Inches(0.3), Inches(2.6), Inches(5.3), Inches(1.1), body, size=22)
text(
    s,
    MARGIN,
    Inches(4.3),
    CONTENT_W,
    Inches(2.2),
    [
        "On a busy night, A's counter fills with half made dishes.",
        [("It serves no more meals than its stove allows.", {"bold": True, "color": SIGNAL})],
        [("And B's diners wait about as long, a little longer even. Their tickets wait on the rail instead.", {"color": MUTED})],
    ],
    size=22,
)

# ---------- 3. Concept, the formal words ----------

s = new_slide(
    "1  Concept",
    "The same idea, in the course's words",
    "Now the formal terms. A job is one unit of work moving through the line. WIP, work in process, counts jobs released to the line and not yet shipped. Throughput is jobs shipped per round. "
    "Cycle time is how long a job spends from release to shipment. This deck also tracks order to ship time, which adds the wait before release, because that is what a customer feels. "
    "Push releases work by a pace or a plan, whatever is already on the floor. MRP is push with a release plan fixed in advance, Class 02 slides 36 and 37. "
    "Pull releases work only when the line signals room. CONWIP, Class 02 slides 33 and 34, uses one set of cards for the whole line. A job needs a card to enter and gives it back when it ships, so the floor can never hold more jobs than cards. "
    "Kanban puts a card loop at each station. In 1 card kanban, slides 22, 30 and 31, a station's card comes home when the next station takes the job. In 2 card kanban, slides 26 to 28, a production card lets a station start a job and a move card lets it fetch one from the station before. "
    "Little's Law, Class 03 slides 14 and 15, ties the three together. All times in this deck are in rounds, and all rates in jobs a round.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    [
        ["Term", "Meaning here"],
        [("Push", PUSH), "Release jobs at a set pace, whatever is on the floor"],
        [("MRP", MRP), "Push by a release plan fixed in advance. Class 02, slides 36 and 37"],
        [("CONWIP", CONWIP), "One set of cards for the whole line. A job needs a card to start and frees it when it ships"],
        [("1 card kanban", KANBAN), "Each station has its own cards. A card comes home when the next station takes the job"],
        [("2 card kanban", KANBAN), "A production card lets a station start. A move card lets it fetch from the station before"],
        ["WIP", "Jobs released and not yet shipped, in jobs"],
        ["Throughput", "Jobs shipped per round"],
        ["Cycle time", "Rounds from release to shipment. Order to ship adds the wait before release"],
        [("Little's Law", SIGNAL), "WIP = throughput × cycle time. Class 03, slides 14 and 15"],
    ],
    [2.5, rest([2.5])],
    size=15,
    row_h=0.5,
)
source(s, "Class 02 slides 22 to 37, Class 03 slides 14 and 15")

# ---------- 4. Concept, Little's Law ----------

lr_tp, lr_ct = long_run["throughput"]["mean"], long_run["floorTime"]["mean"]
s = new_slide(
    "1  Concept",
    "Little's Law: why extra work only adds waiting",
    "Think of a coffee shop that serves 2 customers a minute, where each customer spends 5 minutes inside. At any moment about 10 people are inside. That is Little's Law: WIP equals throughput times cycle time. "
    "It holds for any line that has settled, whatever the rules inside it. The course calls it the F = ma of operations, Class 03 slide 15. "
    "Now the key step. A line's throughput is set by its slowest machine. Starting more jobs cannot raise it. So if WIP goes up and throughput stays put, cycle time has to go up. Extra work on the floor can only add waiting. "
    "Class 03 slide 18 puts it as finish more, start less. "
    f"On our line the law also gives a prediction we can test. The card line holds exactly 12 jobs on the floor and, measured over 20 long runs of {comma(long_run['rounds'])} rounds, ships {f(lr_tp, 3)} jobs a round. "
    f"So each job should spend 12 divided by {f(lr_tp, 3)}, which is {f(12 / lr_tp, 1)} rounds, on the floor. The measured time is {f(lr_ct, 2)} rounds. Slide 17 shows the full check.",
)
rect(s, MARGIN, Inches(1.6), Inches(5.9), Inches(4.75))
text(s, MARGIN + Inches(0.3), Inches(1.8), Inches(5.3), Inches(0.4), "THE COFFEE SHOP", size=12, color=SIGNAL, bold=True)
text(
    s,
    MARGIN + Inches(0.3),
    Inches(2.2),
    Inches(5.3),
    Inches(4.1),
    [
        "Serves 2 customers a minute. Each spends 5 minutes inside.",
        [("So about 10 people are inside.", {"bold": True})],
        [("WIP = throughput × cycle time", {"bold": True, "color": SIGNAL, "size": 24})],
        [("The slowest machine sets throughput. Starting more jobs can't raise it, so more WIP can only mean more waiting.", {"color": MUTED, "size": 17})],
        [("Finish more, start less. Class 03, slide 18", {"color": FAINT, "size": 14})],
    ],
    size=19,
    after=14,
)
x2 = MARGIN + Inches(6.2)
rect(s, x2, Inches(1.6), Inches(5.93), Inches(4.75), fill=SURFACE, line=CONWIP, weight=1.5)
text(s, x2 + Inches(0.3), Inches(1.8), Inches(5.3), Inches(0.4), "ON THIS LINE, AS A PREDICTION", size=12, color=CONWIP, bold=True)
text(
    s,
    x2 + Inches(0.3),
    Inches(2.2),
    Inches(5.4),
    Inches(4.1),
    [
        [("12 cards keep 12 jobs on the floor.", {})],
        [("The line ships ", {}), (f"{f(lr_tp, 3)}", {"bold": True}), (" jobs a round.", {})],
        [("Predicted time on the floor: 12 ÷ ", {}), (f(lr_tp, 3), {}), (" = ", {}), (f"{f(12 / lr_tp, 1)} rounds", {"bold": True, "color": SIGNAL})],
        [("Measured: ", {}), (f"{f(lr_ct, 2)} rounds", {"bold": True, "color": RUN})],
        [(f"20 runs of {comma(long_run['rounds'])} rounds each, on the busy settings of experiment 1.", {"color": MUTED, "size": 15})],
    ],
    size=19,
    after=14,
)
source(s, "Class 03 slides 14, 15 and 18. Measured: deck/mrp_vs_cards.json, longCardRun, from deck/mrp_vs_cards.ts")

# ---------- 5. Concept, course laws and what this project tests ----------

s = new_slide(
    "1  Concept",
    "Four course laws, and the two questions this game asks",
    "The Week 06 deck gives four claims about CONWIP against MRP, slides 46 to 49. Observability: in CONWIP you control WIP and observe throughput, in MRP you control throughput and observe WIP. "
    "Efficiency, slide 47: for the same throughput, push holds more WIP than an equivalent CONWIP line, so its cycle time is longer. "
    "Variability, slide 48: a WIP cap damps swings in cycle time. That slide ends with a question: what happens if you include time waiting to be released? "
    "Robustness, slide 49: CONWIP is more robust to an error in its WIP level than push is to an error in its release rate. "
    "This project asks two questions. First, slide 48's question, played out: on the same luck, do cards make customers faster, or only make the floor calmer? Experiment 1 answers it. "
    "Second, slide 49's law as a decision: when nobody knows the line's true capacity, which lever should a manager set? Experiment 3 answers it, with the lesson buy a cap for its guard rail, not its WIP saving. "
    "An earlier, stronger claim about the WIP saving failed its own recorded test, and slide 21 keeps that result.",
)
laws = [
    ("Observability", "slide 46", "Pull sets WIP and watches throughput. Push sets throughput and watches WIP."),
    ("Efficiency", "slide 47", "Same throughput, more WIP under push."),
    ("Variability", "slide 48", "A cap damps cycle time swings. What if you count the wait before release?"),
    ("Robustness", "slide 49", "A wrong card count hurts less than a wrong release rate."),
]
cw = (CONTENT_W - 3 * Inches(0.2)) // 4
for i, (name, ref, body) in enumerate(laws):
    x = MARGIN + i * (cw + Inches(0.2))
    rect(s, x, Inches(1.55), cw, Inches(2.25))
    text(s, x + Inches(0.2), Inches(1.7), cw - Inches(0.4), Inches(0.4), [[(name, {"bold": True}), ("  " + ref, {"color": FAINT, "size": 13})]], size=17)
    text(s, x + Inches(0.2), Inches(2.2), cw - Inches(0.4), Inches(1.5), body, size=15, color=MUTED)
rect(s, MARGIN, Inches(4.1), CONTENT_W, Inches(2.4), fill=SURFACE, line=SIGNAL, weight=1.5)
text(s, MARGIN + Inches(0.35), Inches(4.25), Inches(11), Inches(0.4), "WHAT THIS GAME ASKS", size=12, color=SIGNAL, bold=True)
text(
    s,
    MARGIN + Inches(0.35),
    Inches(4.65),
    Inches(11.5),
    Inches(1.8),
    [
        [("1. ", {"color": SIGNAL}), ("On the same luck, do cards make customers faster, or only the floor calmer?", {})],
        [("2. ", {"color": SIGNAL}), ("Not sure of your capacity? Set a pace or a card cap?", {})],
    ],
    size=22,
    bold=True,
    after=12,
)
source(s, "Week 06 deck, slides 46 to 49")

# ---------- 6. App, Play ----------

s = new_slide(
    "2  The app",
    "Play: run the line by hand",
    "Play is the class exercise, rebuilt as a game. Three stations act in the order 3, 2, 1, as on the slides. Each turn a station finishes its job, starts the next one if the rules allow, and passes work on. "
    "The player clicks the line itself: a machine to finish, a rack to start, the truck to ship and the card post to bring in a job. There are five methods: Push, CONWIP, 1 card kanban, 2 card kanban and MRP, each with the slides' own start. "
    "The engine decides every outcome, so a player can still make a wrong move. Check round then names the first step that broke the rules and cites the rule. Rewind goes back to fix it. "
    "In this screenshot a player runs CONWIP with 7 cards. Station 1 has no free card, so the post shows 0 of 7 and no new job may start until one ships. That is the moment a player feels what a cap does.",
)
picture(s, "docs/readme/play.jpg", MARGIN, Inches(1.55), w=Inches(8.3))
bullets(
    s,
    Inches(9.25),
    Inches(1.6),
    Inches(3.5),
    Inches(4.7),
    [
        "Stations act 3, 2, 1, as in class.",
        "Five methods: Push, CONWIP, 1 card kanban, 2 card kanban, MRP.",
        "Click the line: finish, start, bring in.",
        "Check round names the first broken rule. Rewind fixes it.",
    ],
    size=17,
    after=14,
)
source(s, "docs/readme/play.jpg, made from the trailer, route #/play. Rules in docs/rule_table.md")

# ---------- 7. App, kanban ----------

s = new_slide(
    "2  The app",
    "Kanban: a card loop at every station",
    "Both kanban forms are in Play and in Watch, each with its own cards drawn on the board. In 1 card kanban each station owns its cards. A card rides on the job to the next station's pile and comes home when that station takes the job. Raw cards let new jobs in at the front. "
    "In 2 card kanban there are two kinds. A pink production card lets a station start a job. A blue move card lets it fetch a finished job from the station before, and leaves the production card behind. The screenshot shows 2 card kanban in hand play, with the free cards counted at each station. "
    "A surprise from the slides' own rules. It is on the class exercise line, not the Watch plant: three stations, every machine finishes every round, no luck at all, the slides' turn order 3, 2, 1, and each finished job sits a round in the next pile, the literal hand off. "
    "The slides' 1 card setup has 7 cards: 3 raw cards at the front, then 1 at Station 1, 2 at Station 2 and 1 at Station 3. It ships only 0.5 jobs a round. CONWIP with the same 7 cards ships 1.0 jobs a round. "
    "The reason: a station's card rides on its job to the next pile and comes home only when the next station takes that job, a round later. A station with one card therefore starts a job only every other round, and Stations 1 and 3 each cap the line at 0.5. "
    "Place the same 7 cards as 1 raw card and 2 at each station, and each station always has a second card while the first is away. The line ships 1.0. So in kanban, where the cards sit matters as much as how many there are. "
    "This comes from the literal traces in docs/rule_table.md and the throughput table in tests/methods/modes.test.ts. The engine and the Python reference model agree on it, compared by code. Those traces have not yet been checked by hand, so this is a finding, not a hand check.",
)
picture(s, "deck/images/play-kanban2-1440-dark.png", MARGIN, Inches(1.55), w=Inches(7.2), crop=(0.0, 0.11, 0.0, 0.13))
x2 = Inches(8.1)
w2 = W - MARGIN - x2
text(
    s,
    x2,
    Inches(1.5),
    w2,
    Inches(1.9),
    [
        [("1 card  ", {"bold": True, "color": KANBAN}), ("A station's card comes home when the next station takes the job. Raw cards let jobs in.", {})],
        [("2 card  ", {"bold": True, "color": KANBAN}), ("A production card lets a station start. A move card lets it fetch from the station before.", {})],
    ],
    size=14,
    after=8,
)
rect(s, x2, Inches(3.2), w2, Inches(3.65), fill=SURFACE, line=SIGNAL, weight=1.5)
text(
    s,
    x2 + Inches(0.2),
    Inches(3.3),
    w2 - Inches(0.4),
    Inches(3.5),
    [
        [("A SURPRISE IN THE SLIDES' OWN RULES", {"color": SIGNAL, "bold": True, "size": 12})],
        [("Class exercise line: every machine finishes every round, no luck.", {"color": MUTED, "size": 13})],
        [("The slides' 1 card setup, 7 cards (3 raw, then 1, 2, 1 at Stations 1 to 3): 0.5 jobs a round. CONWIP with the same 7 cards: 1.0.", {"bold": True})],
        [("Why: ", {"bold": True, "color": SIGNAL}), ("a card comes home a round after its job leaves, so a one card station starts only every other round.", {})],
        [("1 raw and 2 at each station: the same 7 cards ship 1.0.", {"color": MUTED})],
    ],
    size=14,
    after=6,
)
source(s, "a 2 card kanban screenshot in deck/images. Traces: docs/rule_table.md, tests/methods/modes.test.ts")

# ---------- 8. App, Plan ----------

s = new_slide(
    "2  The app",
    "Plan: commit before you know the truth",
    "Plan is the decision game, and it is where the guard rail lesson is discovered rather than read. A guard rail cannot be seen from one result. It only shows when the same mistake is made with and without it. "
    "So the player is told the plan figure may be up to 20% off in either direction, picks a pace or a card cap, and predicts the output and whether the floor levels off. The run uses a hidden plan error. "
    "Then the game shows what happened, lets the player try the other lever on the same luck, and finally shows what a 20% wrong guess costs on each lever. "
    "The right screenshot is that last step, for one player's hidden error. Off by 20% either way, the card cap moved output by 2 points at most and the floor always levelled off. A pace 20% too fast never stopped filling the floor, and 20% too slow gave up 16 points. "
    "Those numbers are one player's run, shown as an illustration. The deck's own numbers for this comparison, over 200 runs, are on slide 20. "
    "The goal is fixed in advance: ship at least 90% of what the line could really ship, and keep 12 jobs or fewer on the floor. Those values are assumed, as slide 12 lists.",
)
picture(s, "docs/readme/plan-call.jpg", MARGIN, Inches(1.55), w=Inches(5.9))
picture(s, "docs/readme/plan.jpg", W - MARGIN - Inches(5.89), Inches(1.55), h=Inches(4.85))
text(
    s,
    MARGIN,
    Inches(5.05),
    Inches(5.9),
    Inches(1.4),
    [
        "Pick a pace or a card cap against a plan that may be 20% off.",
        [("Then see both levers make the same mistake, on the same luck.", {"color": SIGNAL, "bold": True})],
    ],
    size=16,
    after=8,
)
source(s, "the Plan screens in docs/readme, route #/decide. Numbers inside them are one player's run, shown as illustration")

# ---------- 9. App, Watch ----------

s = new_slide(
    "2  The app",
    "Watch: two lines, the same luck",
    "Watch runs one line or two by themselves. With two, both get exactly the same orders and the same breakdowns, so any difference comes from the method alone. "
    "Each line can run any of the five methods with its own settings. An instructor can change the order rate and how often and how long machines break down, take a machine down by hand, and run at four speeds. "
    "The Summary panel charts jobs shipped each round, jobs on the floor, and how long a job takes, both on the floor and from order to shipment. "
    "This frame is from the trailer. Line A runs MRP with the slides' plan 4, 2, 2, 1, 4, 4, 4, 4. Line B runs CONWIP with 12 cards. Station 3 has broken down on both at the same moment. "
    "MRP never looks at the floor, so it keeps starting jobs and its first rack stays full. The card line has no free card, so it starts nothing and its new orders wait outside. Experiment 1 runs this comparison 2,000 times.",
)
picture(s, "docs/readme/mrp-vs-cards-breakdown.jpg", MARGIN, Inches(1.55), w=Inches(7.9))
bullets(
    s,
    Inches(8.85),
    Inches(1.6),
    W - MARGIN - Inches(8.85),
    Inches(4.6),
    [
        "Same orders, same breakdowns on both lines.",
        "Any method on either line.",
        "Set orders and breakdowns, take a machine down, four speeds.",
        "Summary charts output, floor and both times.",
    ],
    size=16,
    after=14,
)
text(
    s,
    MARGIN,
    Inches(6.1),
    Inches(7.9),
    Inches(0.6),
    [[("Station 3 is down on both. ", {"bold": True}), ("MRP keeps starting jobs. The cards stop, and orders wait outside.", {"color": MUTED})]],
    size=15,
)
source(s, "a trailer still in docs/readme, route #/simulate")

# ---------- 10. App, class play and the trailer ----------

s = new_slide(
    "2  The app",
    "Play it as a class",
    "An instructor starts a class and gets one code to share. Students join in groups, and each group plays one board together, each person taking their own stations and their own turns. "
    "The instructor's screen, left, shows every group's round and output in one table, can open a chat with any group, and can switch to a projector view for the debrief. Here the instructor has sent Group 1 the message two minutes left. "
    "The student's board, right, shows the same message in the group chat, with the group's latest moves. "
    "Solo play runs entirely in the browser and sends nothing anywhere. Group play sends names, moves and chat to a small class server, which clears them every night. "
    "There is also a trailer page with a 40 second video of the whole story, and every frame of it written out in words for anyone who cannot play it. "
    "Every name on these screens is made up, and the class code is cropped out.",
)
picture(s, "docs/readme/class-instructor.jpg", MARGIN, Inches(1.55), w=Inches(5.95), crop=(0.0, 0.333, 0.02, 0.0))
picture(s, "docs/readme/class-student.jpg", MARGIN + Inches(6.2), Inches(1.55), w=Inches(5.93))
text(s, MARGIN, Inches(4.7), Inches(5.95), Inches(0.4), "The instructor sees every group and can message any of them.", size=13, color=FAINT)
text(s, MARGIN + Inches(6.2), Inches(4.7), Inches(5.93), Inches(0.4), "A student's board, with the group's moves and the message.", size=13, color=FAINT)
bullets(
    s,
    MARGIN,
    Inches(5.25),
    CONTENT_W,
    Inches(1.4),
    [
        "One class code. Groups share a board, each person on their own stations.",
        "Solo play sends nothing. Group play data is cleared every night.",
    ],
    size=16,
    after=8,
)
source(s, "the class screens in docs/readme, made from the trailer, routes #/admin and #/join. Names are made up")

# ---------- 11. Model ----------

s = new_slide(
    "3  The model",
    "How the model represents the line",
    "The plant has three stations. Each round a busy station finishes its job with chance 0.80, so a station that never breaks has a capacity of 0.80 jobs a round. "
    "In Watch, each machine can also break down at the start of a round and stay down for a set number of rounds. "
    "Capacity with breakdowns can be worked out by hand. A machine is up a share of the time equal to (1 minus q) over (1 minus q plus q times L), where q is the chance it breaks in a round and L is how long it stays down. "
    f"With a breakdown about once every 30 rounds lasting 5 rounds, that is 29/30 over 34/30, about 0.853, so capacity is 0.80 times 0.853, or {f(cap_busy, 3)} jobs a round. The engine's own formula gives the same. "
    "Orders arrive at random, at most one a round, into an outside list of waiting orders. The method decides when an order becomes a job on the floor. "
    "Floor WIP runs from release to shipment. Order to ship time adds the wait outside, so a short floor time cannot hide a long wait for the customer. "
    "The hand off rule matters. Literal is the slides' turn order: a job passed on waits a round at the next station. None is the best case with no such wait. Watch and Play use literal. The recorded tests run both, and a claim must hold under both. "
    "Left out on purpose: finished stock, since every job is made to order, and money. Little's Law is used as a check against measured times, never to compute them.",
)
y0 = Inches(1.75)
bw, bh = Inches(1.55), Inches(0.95)
xs = [MARGIN + Inches(0.0), MARGIN + Inches(2.05), MARGIN + Inches(4.3), MARGIN + Inches(6.4), MARGIN + Inches(8.5), MARGIN + Inches(10.55)]
labels = [("Orders", "wait outside", FAINT), ("Release", "the method", SIGNAL), ("Station 1", "0.80 when up", INK), ("Station 2", "0.80 when up", INK), ("Station 3", "0.80 when up", INK), ("Shipped", "jobs a round", RUN)]
for (name, sub, color), x in zip(labels, xs):
    rect(s, x, y0, bw, bh, fill=SURFACE, line=color if color in (SIGNAL, RUN) else BORDER)
    text(s, x, y0 + Inches(0.12), bw, Inches(0.4), name, size=17, bold=True, color=color if color != FAINT else MUTED, align=PP_ALIGN.CENTER)
    text(s, x, y0 + Inches(0.52), bw, Inches(0.35), sub, size=13, color=FAINT, align=PP_ALIGN.CENTER)
for a, b in zip(xs[:-1], xs[1:]):
    line(s, a + bw, y0 + bh // 2, b, y0 + bh // 2, color=MUTED, weight=1.5)
ly = y0 + bh + Inches(0.32)
line(s, xs[4] + bw // 2, y0 + bh, xs[4] + bw // 2, ly, color=CONWIP, weight=1.75)
line(s, xs[4] + bw // 2, ly, xs[1] + bw // 2, ly, color=CONWIP, weight=1.75)
line(s, xs[1] + bw // 2, ly, xs[1] + bw // 2, y0 + bh, color=CONWIP, weight=1.75)
text(s, xs[2], ly + Inches(0.04), Inches(4.5), Inches(0.35), "CONWIP: the card rides back to release", size=13, color=CONWIP)
text(
    s,
    MARGIN,
    Inches(3.65),
    CONTENT_W,
    Inches(2.9),
    [
        [("Breakdowns ", {"bold": True}), ("a machine breaks at a round's start with chance q and stays down L rounds.", {"color": MUTED})],
        [("Capacity, by hand ", {"bold": True}), (f"0.80 × (29/30) ÷ (29/30 + 5/30) = {f(cap_busy, 3)} jobs a round, for q = 1/30 and L = 5.", {"color": MUTED})],
        [("Floor time ", {"bold": True}), ("release to ship.  ", {"color": MUTED}), ("Order to ship ", {"bold": True}), ("adds the wait outside.", {"color": MUTED})],
        [("Hand off ", {"bold": True}), ("literal in the app, literal and none in the recorded tests.  ", {"color": MUTED}), ("Left out ", {"bold": True}), ("finished stock, money.", {"color": MUTED})],
    ],
    size=17,
    after=12,
)
source(s, "docs/plant_spec.md, docs/module_contract.md. Capacity: stationCapacity in src/core/metrics.ts")

# ---------- 12. Assumptions ----------

s = new_slide(
    "3  The model",
    "What we assumed, plainly",
    "These choices are not on any slide. Each is marked inferred or assumed in docs/rule_table.md and the design, and several were assumed under a standing instruction. "
    "MRP reads slide 37 as one release amount per round for 8 rounds, 4, 2, 2, 1, 4, 4, 4, 4. In Watch that 8 round plan repeats up to round 200, the most the engine allows, and then lets nothing new in. That is why experiment 1 stops at round 200. "
    "Every method releases at most the orders that are waiting. The MRP plan asks for 25 jobs every 8 rounds, more than orders bring, so in experiment 1 MRP lets every order straight in, exactly like release on arrival. "
    "Watch starts each card method where it keeps up with ordinary orders, because the slides' own card counts ship far less on this plant: CONWIP at 12 cards, 1 card kanban at 3 raw cards and 5 per station, 2 card kanban at 2, 3 and 3 cards of each kind. "
    "A card goes home to its own owner, and a station uses only its own cards. The decision game's goal, 12 jobs and 90% of what the line could ship, and the hidden error range of 20%, are assumed. So are the recorded tests' thresholds, which were fixed before any run.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    [
        ["Choice", "What we assumed"],
        ["MRP plan", "Slide 37 is one release a round for 8 rounds. Watch repeats it up to round 200"],
        ["Release limit", "Every method releases at most the orders waiting. Here MRP lets each order straight in"],
        ["Watch starting cards", "CONWIP 12. 1 card: 3 raw, 5 per station. 2 card: 2, 3, 3 of each kind"],
        ["Watch plant", "3 stations, success 0.80, random orders, literal hand off, breakdowns as set"],
        ["Cards", "A card returns to its owner. A station uses only its own"],
        ["Plan goal", "At most 12 jobs, at least 90% of what the line could ship"],
        ["Test thresholds", "Fixed before any run"],
    ],
    [3.0, rest([3.0])],
    size=15,
    row_h=0.58,
)
source(s, "docs/rule_table.md, rows marked Inferred and ASSUMED, src/ui/simModel.ts, and the design's Decision game section")

# ---------- 13. Correctness, the checks ----------

s = new_slide(
    "4  Correctness",
    "What the checks test, and why it is evidence",
    "A passing test written by the same author is not proof, so these checks lean on answers the code cannot fake: conservation, course laws, exact limiting cases and independent references. "
    "Conservation: every round of every run, jobs released equal jobs shipped plus jobs on the floor, orders in equal orders waiting plus released, cards on jobs plus free cards equal the cap, and no count goes negative. "
    "Best case bound: output never beats the smaller of W over T0 and the bottleneck rate, beyond 3.5 standard errors of noise. At capacity 1 with no randomness it is met exactly, W over 6 a round under literal and W over 3 under none. "
    "Little's Law: throughput times measured time on the floor equals average WIP within 1%. "
    "Exact chains: on the course's five station line, simulated output and WIP match Markov chains derived separately, within 3.5 standard errors. The course's own equations also reproduce the workbook's Robustness tab. "
    "All of these run in CI on every pull request, with the build, lint, the server tests and the Python reference tests, and they all pass on main. They also run live in the browser at the correctness page, shown on the right with all 12 checks passed. "
    "Also passing, but not counted here: round by round traces of CONWIP, both kanbans and MRP against the Python models in probe, the replay hash lists, and the gate cells. "
    "They pass, but have not yet been checked by hand, so they are not counted here.",
)
tw = Inches(7.45)
table(
    s,
    MARGIN,
    Inches(1.5),
    tw,
    [
        ["Check", "What must hold"],
        ["Conservation", "Every round: released = shipped + floor, cards add up, nothing negative"],
        ["Best case bound", "Output never beats min(W/T0, p). Exact at capacity 1: W/6 literal, W/3 none"],
        ["Little's Law", "Throughput × measured floor time = average WIP, within 1%"],
        ["Exact chains", "Course's five station line matches Markov chains, within 3.5 standard errors"],
        ["Course equations", "Reproduce the course workbook's Robustness tab"],
        ["CI", "Build, lint, unit, server and Python reference tests on every pull request"],
    ],
    [2.15, rest([2.15], tw)],
    size=14,
    row_h=0.6,
)
picture(s, "deck/images/checks_live.png", Inches(8.3), Inches(1.5), w=W - MARGIN - Inches(8.3))
text(s, Inches(8.3), Inches(4.25), W - MARGIN - Inches(8.3), Inches(0.7), "The live checks page: 9 quick and 3 longer checks, all passed.", size=13, color=FAINT)
rect(s, MARGIN, Inches(5.85), CONTENT_W, Inches(0.8), fill=SURFACE, line=AMBER)
text(
    s,
    MARGIN + Inches(0.2),
    Inches(5.93),
    CONTENT_W - Inches(0.4),
    Inches(0.7),
    [
        [("Not counted: ", {"bold": True, "color": AMBER}), ("traces of CONWIP, both kanbans and MRP against probe/, the replay hash lists and the gate cells. They pass, but have not yet been checked by hand, so they are not counted here.", {"color": AMBER})],
    ],
    size=14,
)
source(s, "src/checks/*.ts, tests/oracle, .github/workflows/ci.yml. Live page: route #/_checks, captured from main")

# ---------- 14. Correctness, what looked wrong ----------

b80 = [b for b in gb["hand_offs"]["literal"]["boundary"] if b["rate"] == 0.8]
b80_5k = [b for b in b80 if b["horizon"] == 5000][0]["output"]
b80_40k = [b for b in b80 if b["horizon"] == 40000][0]["output"]
s = new_slide(
    "4  Correctness",
    "What looked wrong, and what we did about it",
    "Four things looked wrong during checking, and each is reported rather than hidden. "
    "First, the README's MRP against cards table is one Watch run. The deck's script replays the Watch screen's first luck and gets exactly the same numbers, 103 and 101 shipped, 46 and 12 on the floor. "
    f"But that luck was good. Over {comma(REPS)} fresh runs MRP ships {f(m(LB, 'mrp', 'shipped'), 1)} jobs by round {RR} on average, and 103 beats more than 9 runs in 10. So the deck reports the replicated means and shows the single run only beside them. "
    "Second, the recorded seed 20261110 runs about 2 standard errors low on CONWIP output. Exact chains give 0.75088 jobs a round for cap 10 literal, and the record has 0.75014. Eight other seeds averaged 0.75086, so it is luck, not bias. The app's named settings keep that seed so they reproduce the record digit for digit. "
    f"Third, a push line fed at exactly capacity ships less than 0.80 in any finite run: {f(b80_5k, 4)} at 5,000 rounds and {f(b80_40k, 4)} at 40,000. So no level at load 1.00 or above is reported, only growth rates. "
    "Fourth, the course check's first run passed 29 of 30. Push WIP at rate 0.8536 read 27.665 against the course equation's 29.153. The course's continuous equations differ from this discrete plant, so the check now compares with exact chains, and that first run is kept as it ran.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    [
        ["What we saw", "Numbers", "What we did"],
        ["The README's Watch run was a lucky draw", f"MRP shipped 103. Mean of {comma(REPS)} runs: {f(m(LB, 'mrp', 'shipped'), 1)}", "Report the mean, show the run beside it"],
        ["The record's seed runs low on cap output", "Cap 10 literal: 0.75014 recorded, 0.75088 exact", "Kept the seed, and say so"],
        ["Push fed at capacity ships below 0.80", f"{f(b80_5k, 4)} at 5,000 rounds, {f(b80_40k, 4)} at 40,000", "Report growth, not level"],
        ["Course check's first run failed once", "Push WIP 27.665 jobs against 29.153", "Compare with exact chains"],
    ],
    [4.0, 4.6, rest([4.0, 4.6])],
    size=15,
    row_h=0.72,
)
text(s, MARGIN, Inches(5.35), CONTENT_W, Inches(0.9), "Every one is kept in the record as it ran.", size=20, color=MUTED)
source(s, "deck/mrp_vs_cards.json, docs/mapping_outputs.md section 7, probe/results and src/checks/fixtures")

# ---------- 15. Experiment 1, the table ----------


def cell(lid: str, key: str, places: int = 1) -> str:
    i = at(LB, lid, key)
    if i["lo"] == i["hi"]:
        return f"{f(i['mean'], places)}, always"
    return iv(i, places)


s = new_slide(
    "5  Experiments",
    "Experiment 1: MRP against cards, on the same luck",
    "This is the headline comparison. Two copies of the Watch line run side by side: MRP with the slides' plan, and CONWIP with 12 cards. Orders arrive at 0.95 a round, and each machine breaks down about once every 30 rounds for 5 rounds. "
    f"Flag first: the line can finish only {f(cap_busy, 3)} jobs a round, so orders run at {pct(load_busy)} of capacity. No method can keep up, and on both lines the total wait grows without end. The load is above 100% on purpose, to make the floor's behaviour visible. "
    f"The README's table is one run of {RR} rounds. Here the same comparison runs {comma(REPS)} times, each on fresh luck shared by both lines, through SimLine, the model the Watch screen itself runs. Each figure is the mean with a 95% interval, read the way the Watch Summary reads it at round {RR}. "
    f"Typical runs ship fewer jobs than the README's run: MRP {f(m(LB, 'mrp', 'shipped'), 1)} against 103, cards {f(m(LB, 'conwip', 'shipped'), 1)} against 101. MRP ships {f(ship_gap['mean'], 1)} more on average, about {pct(ship_gap['mean'] / m(LB, 'conwip', 'shipped'), 1)}. "
    f"MRP's floor holds {f(m(LB, 'mrp', 'floor'), 1)} jobs against the cards' 12, so the card floor holds about a fifth as much, not a quarter as in the single run. A job spends {f(m(LB, 'mrp', 'floorTime'), 1)} rounds on MRP's floor and {f(m(LB, 'conwip', 'floorTime'), 1)} on the card floor, about a third, not a half. "
    f"The last row is the honest one. From order to shipment, the card line's customers wait {f(m(LB, 'conwip', 'orderTime'), 1)} rounds against MRP's {f(m(LB, 'mrp', 'orderTime'), 1)}. The README says about the same, and that holds, but the card line is slightly slower, not equal. Slide 17 shows why, and the next slide asks whether any of this changes below capacity.",
)
rect(s, MARGIN, Inches(1.45), CONTENT_W, Inches(0.62), fill=SURFACE, line=AMBER)
text(
    s,
    MARGIN + Inches(0.2),
    Inches(1.55),
    CONTENT_W - Inches(0.4),
    Inches(0.5),
    [[("Flag: ", {"bold": True, "color": AMBER}), (f"orders 0.95 a round against a capacity of {f(cap_busy, 3)}, {pct(load_busy)} of capacity. No line can keep up, so the wait grows on both.", {"color": AMBER})]],
    size=15,
)
rows = [
    [f"At round {RR}", "MRP, README run", f"MRP, {comma(REPS)} runs", "Cards, README run", f"Cards, {comma(REPS)} runs"],
    ["Jobs shipped", "103", cell("mrp", "shipped"), "101", cell("conwip", "shipped")],
    ["Jobs on the floor", "46", cell("mrp", "floor"), "12", cell("conwip", "floor", 0)],
    ["Orders waiting outside", "0", cell("mrp", "waiting", 0), "36", cell("conwip", "waiting")],
    ["Rounds on the floor", "38.2", cell("mrp", "floorTime"), "18.0", cell("conwip", "floorTime")],
    [("Rounds from order to ship", SIGNAL), "38.2", (cell("mrp", "orderTime"), SIGNAL), "38.7", (cell("conwip", "orderTime"), SIGNAL)],
]
table(s, MARGIN, Inches(2.3), CONTENT_W, rows, [3.0, 1.75, 2.8, 1.75, rest([3.0, 1.75, 2.8, 1.75])], size=15, row_h=0.56)
text(
    s,
    MARGIN,
    Inches(5.85),
    CONTENT_W,
    Inches(0.8),
    [
        [("The cards hold a fifth of MRP's floor and cut floor time by about two thirds. ", {"bold": True}), ("Customers still wait slightly longer.", {"bold": True, "color": SIGNAL})],
        [("Means with 95% intervals. Both lines share each run's luck. MRP plan 4/2/2/1/4/4/4/4, cards 12, breakdowns once every 30 rounds for 5.", {"color": MUTED, "size": 13})],
    ],
    size=17,
    after=4,
)
source(s, f"deck/mrp_vs_cards.ts, {comma(REPS)} runs through SimLine in src/ui/simModel.ts. README run: README.md on main")

# ---------- 16. Where cards matter, a load sweep ----------

cap_lw = LW["capacity"]


def lw_cell(load: float, lid: str):
    ln = lw(load, lid)
    if ln["growing"]:
        grow = f"+{f(ln['totalGrowth']['mean'], 3)}"
        return (grow if lid == "mrp" else f"{f(ln['floorTime']['mean'], 0)} / {grow}", AMBER)
    return f"{f(ln['floorTime']['mean'], 0)} / {f(ln['orderTime']['mean'], 0)}"


d55, d60 = LWR[0.55]["cardsMinusMrp"]["conwip12"], LWR[0.6]["cardsMinusMrp"]["conwip24"]
s = new_slide(
    "5  Experiments",
    "Where cards matter: a load sweep",
    f"Experiment 1 runs at {pct(load_busy)} of capacity, where no line can keep up. This sweep asks the fair question: below capacity, where do cards cut floor time without costing output or customer time? "
    f"Same plant, same breakdowns, once every 30 rounds for 5 rounds, and the same luck: every line and every load uses the same {LW['seeds']} seeds. Each run warms up for {comma(LW['warmRounds'])} rounds and is measured over the next {comma(LW['measureRounds'])}. "
    "The app's MRP plan ends at round 200, and it lets in at least one job a round while at most one order arrives, so it releases every order on arrival. The long runs use the app's release on arrival rule, which matched the plan round for round on every load and seed tested over the first 200 rounds. "
    f"Each cell gives rounds on the floor, then rounds from order to ship. Where a line never levels off, the cell gives how many jobs its pile grows each round instead, in amber. 12 cards can ship at most {f(ceil12, 3)} a round and 24 cards {f(ceil24, 3)}, so they are flagged wherever orders beat that. "
    f"At {f(0.4, 2)} orders, {pct(0.4 / cap_lw)} of capacity, the cards never bind and all three lines are the same, {f(lw(0.4, 'mrp')['orderTime']['mean'], 1)} rounds from order to ship. "
    f"At {pct(0.55 / cap_lw)}, 12 cards bind. They cut floor time by {f(-d55['floorTime']['mean'], 1)} rounds, interval {f(-d55['floorTime']['hi'], 1)} to {f(-d55['floorTime']['lo'], 1)}, and floor work from {f(lw(0.55, 'mrp')['floorAvg']['mean'], 1)} to {f(lw(0.55, 'conwip12')['floorAvg']['mean'], 1)} jobs, at the same output. But customers wait {f(d55['orderTime']['mean'], 1)} rounds longer, interval {f(d55['orderTime']['lo'], 1)} to {f(d55['orderTime']['hi'], 1)}. "
    f"At {pct(0.6 / cap_lw)}, orders beat 12 cards' ceiling. That line ships {f(lw(0.6, 'conwip12')['throughput']['mean'], 3)} against {f(lw(0.6, 'mrp')['throughput']['mean'], 3)} and its order pile grows {f(lw(0.6, 'conwip12')['totalGrowth']['mean'], 3)} jobs a round. 24 cards keep up, cut floor time by {f(-d60['floorTime']['mean'], 1)} rounds and hold {f(lw(0.6, 'conwip24')['floorAvg']['mean'], 1)} jobs against {f(lw(0.6, 'mrp')['floorAvg']['mean'], 1)}, but customers wait {f(d60['orderTime']['mean'], 1)} rounds longer. "
    f"At {pct(0.65 / cap_lw)}, MRP still keeps up, shipping {f(lw(0.65, 'mrp')['throughput']['mean'], 3)} with about {f(lw(0.65, 'mrp')['floorAvg']['mean'], 0)} jobs on the floor, and its pile is not clearly growing after {comma(LW['measureRounds'])} rounds. Both card lines are over their ceilings and fall behind. "
    f"At {pct(0.68 / cap_lw)} and above nothing keeps up. MRP ships the most, about {f(lw(0.95, 'mrp')['throughput']['mean'], 3)}, and its floor grows. The cards hold the floor at their count and the orders pile up outside instead. "
    f"So the answer is: nowhere worth having. Where the cards cost customers nothing they barely bind, and the most they saved was {f(win_max, 2)} rounds on the floor. Wherever they saved real floor time and floor work, customers waited longer. Between a card count's ceiling and capacity the card line falls behind while MRP keeps up. The reason is the breakdowns. Cards stuck behind a broken machine stop the stations before it, and that lost work never comes back. "
    "This is the course's slide 47 and 48 pair in numbers. At equal output a cap holds a little less work on the floor. Count the time waiting to be released and the advantage goes to the customer's wait.",
)
ch = Chart(s, MARGIN + Inches(0.75), Inches(1.95), Inches(5.2), Inches(3.45), (0.35, 1.0), (0.35, 0.75), (0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0), (0.4, 0.5, 0.6, 0.7), "Orders a round", "Jobs shipped a round, long run", xfmt=lambda v: f"{v:.1f}", yfmt=lambda v: f"{v:.1f}")
line(s, ch.px(0.35), ch.py(cap_lw), ch.px(1.0), ch.py(cap_lw), color=FAINT, weight=1.5, dash=MSO_LINE.DASH)
text(s, ch.px(0.36), ch.py(cap_lw) - Inches(0.32), Inches(2.5), Inches(0.3), f"Capacity {f(cap_lw, 3)}", size=12, color=FAINT)
ch.series([(0.35, 0.35), (0.75, 0.75)], MUTED, weight=1.5, dash=MSO_LINE.ROUND_DOT)
ch.series([(ld, lw(ld, "mrp")["throughput"]["mean"]) for ld in LW_LOADS], MRP, weight=3.5, dots=True, r=Inches(0.06))
ch.series([(ld, lw(ld, "conwip24")["throughput"]["mean"]) for ld in LW_LOADS], CONWIP, weight=2.0, dash=MSO_LINE.DASH, dots=True, r=Inches(0.045))
ch.series([(ld, lw(ld, "conwip12")["throughput"]["mean"]) for ld in LW_LOADS], CONWIP, weight=2.0, dots=True, r=Inches(0.045))
ch.key(ch.px(0.68), ch.py(0.53), [("MRP", MRP, None), ("24 cards", CONWIP, MSO_LINE.DASH), ("12 cards", CONWIP, None), ("Orders", MUTED, MSO_LINE.ROUND_DOT)], size=12)
tx = Inches(7.15)
table(
    s,
    tx,
    Inches(1.5),
    W - MARGIN - tx,
    [["Orders a round", "MRP", "12 cards", "24 cards"]] + [[f"{f(ld, 2)}, {pct(ld / cap_lw)}", lw_cell(ld, "mrp"), lw_cell(ld, "conwip12"), lw_cell(ld, "conwip24")] for ld in LW_LOADS],
    [1.65, 1.2, 1.3, rest([1.65, 1.2, 1.3], W - MARGIN - tx)],
    size=13,
    row_h=0.37,
)
text(
    s,
    tx,
    Inches(4.92),
    W - MARGIN - tx,
    Inches(0.6),
    [[("Rounds on the floor / rounds from order to ship. ", {}), ("Amber +x: ", {"color": AMBER, "bold": True}), (f"falls behind, its pile grows x jobs a round. 12 cards ship at most {f(ceil12, 3)}, 24 cards {f(ceil24, 3)}.", {})]],
    size=12,
    color=FAINT,
)
text(
    s,
    MARGIN,
    Inches(6.05),
    CONTENT_W,
    Inches(0.9),
    [
        [("Cards never shortened the customer's wait. ", {"bold": True, "color": SIGNAL}), ("Below 80% of capacity they barely bind. Where they bind, floor time drops and the wait grows. Between their ceiling and capacity they fall behind while MRP keeps up.", {"bold": True})],
    ],
    size=16,
)
source(s, f"deck/load_sweep.ts, {LW['seeds']} runs of {comma(LW['measureRounds'])} rounds per load after a {comma(LW['warmRounds'])} round warm up, in deck/load_sweep.json with 95% intervals")

# ---------- 17. Experiment 1, where the work waits ----------

t_mrp = LB["mrp"]["trajectory"]
t_cw = LB["conwip"]["trajectory"]
s = new_slide(
    "5  Experiments",
    "The surprise: cards move the queue, they don't shrink it",
    f"The chart follows the mean of the {comma(REPS)} runs round by round, out to round 200, where the MRP plan ends. "
    f"MRP's floor never levels off. It holds about {f(mrp_floor_path[0], 0)} jobs at round 50, {f(mrp_floor_path[1], 0)} at 100, {f(mrp_floor_path[2], 0)} at 150 and {f(mrp_floor_path[3], 0)} at 200, so there is no steady state to report, only growth. "
    "The card line's floor sits at exactly 12 from the moment its cards are in use. The rest of its work waits outside as orders not yet started, and that pile grows instead. "
    "Add the card line's floor and its waiting orders, the dotted line, and it runs right alongside MRP's floor. That is the point. Both lines receive the same orders and ship almost the same number of jobs, so both carry almost the same pile of unfinished work. The cards only decide where it waits. "
    f"So customers wait about as long either way. Paired run by run, the card line's orders take {f(cards_longer, 2)} rounds longer at round {RR}, with an interval of {f(-gap['hi'], 2)} to {f(-gap['lo'], 2)}, and {f(-gap_end['mean'], 1)} longer by round 200. The gap is small, under 3%, but it is real, because the cards ship slightly less, as slide 19 explains. "
    "This answers the course's slide 48 question. Once you include the time waiting to be released, the cap's shorter floor time does not reach the customer when orders exceed capacity. "
    f"For contrast, with slack, at orders of 0.50 a round, {pct(load_slack)} of capacity, both floors level off, MRP at about {f(m(LS, 'mrp', 'floor'), 1)} jobs and cards at about {f(m(LS, 'conwip', 'floor'), 1)}, and order to ship is {f(m(LS, 'mrp', 'orderTime'), 1)} rounds against {f(m(LS, 'conwip', 'orderTime'), 1)}. With slack the method barely matters. The load sweep on slide 16 maps the whole range, and below capacity too, wherever the cards cut floor time the customers waited longer.",
)
ch = Chart(s, MARGIN + Inches(0.75), Inches(1.95), Inches(6.6), Inches(4.0), (0, 200), (0, 90), (0, 50, 100, 150, 200), (0, 20, 40, 60, 80), "Round", "Jobs, mean of runs")
rounds = [0] + t_mrp["round"]
ch.series(list(zip(rounds, [0] + t_mrp["floor"])), MRP, weight=2.75)
ch.series(list(zip(rounds, [0] + t_cw["floor"])), CONWIP, weight=2.75)
ch.series(list(zip(rounds, [0] + t_cw["waiting"])), CONWIP, weight=2.0, dash=MSO_LINE.DASH)
ch.series(list(zip(rounds, [0] + [a + b for a, b in zip(t_cw["floor"], t_cw["waiting"])])), MUTED, weight=2.0, dash=MSO_LINE.ROUND_DOT)
ch.key(ch.x + Inches(0.2), ch.y + Inches(0.15), [("MRP: jobs on the floor", MRP, None), ("Cards: jobs on the floor", CONWIP, None), ("Cards: orders waiting outside", CONWIP, MSO_LINE.DASH), ("Cards: floor plus outside", MUTED, MSO_LINE.ROUND_DOT)])
x2 = Inches(8.35)
w2 = W - MARGIN - x2
text(
    s,
    x2,
    Inches(1.6),
    w2,
    Inches(4.9),
    [
        [("MRP's floor never levels off: ", {"bold": True}), (f"{f(mrp_floor_path[0], 0)}, {f(mrp_floor_path[1], 0)}, {f(mrp_floor_path[2], 0)}, {f(mrp_floor_path[3], 0)} jobs at rounds 50, 100, 150, 200.", {"color": MUTED})],
        [("The card floor stays at 12. ", {"bold": True}), ("The rest waits outside as orders.", {"color": MUTED})],
        [("Same pile, different place. ", {"bold": True, "color": SIGNAL}), (f"Card customers wait {f(cards_longer, 1)} rounds longer at round {RR}, paired interval {f(-gap['hi'], 1)} to {f(-gap['lo'], 1)}.", {})],
        [("Below capacity too, ", {"bold": True}), ("slide 16 finds the same: wherever cards cut floor time, customers waited longer.", {"color": MUTED})],
    ],
    size=16,
    after=14,
)
source(s, f"deck/mrp_vs_cards.json, trajectory and paired differences, {comma(REPS)} runs. Week 06 deck, slide 48")

# ---------- 17. Little's Law on the card line ----------

rc_rate, rc_time = m(LB, "conwip", "rate"), m(LB, "conwip", "floorTime")
little_156 = LB["conwip"]["littleRatio"]
little_mrp = LB["mrp"]["littleRatio"]
s = new_slide(
    "5  Experiments",
    "Little's Law holds on the card line, from measured numbers",
    "Little's Law is a check here, never an input. The engine never uses it. It only records when each job started and when it shipped, and counts the jobs on the floor each round. "
    f"Over 20 long runs of {comma(long_run['rounds'])} rounds each, after a warm up of {long_run['warmRounds']} rounds, the card line shipped {f(lr_tp, 4)} jobs a round and each job spent {f(lr_ct, 2)} rounds on the floor. "
    f"Throughput times time on the floor is {f(lr_tp * lr_ct, 2)}, and the floor held exactly 12 jobs. The ratio of the two is {f(long_run['ratio']['mean'], 4)}, with an interval of {f(long_run['ratio']['lo'], 4)} to {f(long_run['ratio']['hi'], 4)}. "
    f"The same check over only the last 50 rounds of each short run, at round {RR}, gives {f(little_156['mean'], 3)}, with an interval of {f(little_156['lo'], 3)} to {f(little_156['hi'], 3)}. A short window is noisier, but it still lands on 1. Each run's product is taken first and then averaged. "
    f"Multiplying the two averages, {f(rc_rate, 3)} and {f(rc_time, 2)}, gives {f(rc_rate * rc_time, 2)} instead. That is not the law failing. Runs that ship faster also move each job through faster, so the average of the products sits below the product of the averages. The law holds run by run. "
    f"MRP is the instructive failure. Measured the same way, throughput times time on the floor covers only {pct(little_mrp['mean'])} of the jobs on its floor. "
    "The law has not broken. MRP's floor is still growing, so the jobs that shipped are not a fair sample of the jobs still piling up. Little's Law describes a line that has settled, and MRP's line here never settles. "
    "The checks page runs the same test, within 1%, on settled runs.",
)
cards3 = [
    ("Card line, 20 long runs", "throughput × time on the floor", f"{f(lr_tp, 3)} × {f(lr_ct, 2)}", f"= {f(lr_tp * lr_ct, 2)} jobs", "12 jobs on the floor", f"ratio {f(long_run['ratio']['mean'], 4)}", CONWIP, RUN),
    (f"Card line, round {RR}, last 50 rounds", "each run's throughput × time", f"{f(little_156['mean'] * 12, 2)} jobs", f"averaged over {comma(REPS)} runs", "12 jobs on the floor", f"ratio {f(little_156['mean'], 3)}", CONWIP, RUN),
    (f"MRP, round {RR}, last 50 rounds", "throughput × time on the floor", f"{f(m(LB, 'mrp', 'rate'), 3)} × {f(m(LB, 'mrp', 'floorTime'), 1)}", f"= {f(m(LB, 'mrp', 'rate') * m(LB, 'mrp', 'floorTime'), 1)} jobs", f"{f(m(LB, 'mrp', 'floorAvg'), 1)} jobs on the floor", f"ratio {f(little_mrp['mean'], 2)}, not settled", MRP, AMBER),
]
cw = (CONTENT_W - 2 * Inches(0.25)) // 3
for i, (head, label, prod, eq, floor_, ratio_, color, rcolor) in enumerate(cards3):
    x = MARGIN + i * (cw + Inches(0.25))
    rect(s, x, Inches(1.6), cw, Inches(3.4), fill=SURFACE, line=color, weight=1.25)
    text(s, x + Inches(0.25), Inches(1.75), cw - Inches(0.5), Inches(0.7), head, size=15, bold=True, color=color)
    text(s, x + Inches(0.25), Inches(2.4), cw - Inches(0.5), Inches(0.35), label, size=13, color=FAINT)
    text(s, x + Inches(0.25), Inches(2.75), cw - Inches(0.5), Inches(1.2), [[(prod, {"bold": True, "size": 26})], [(eq, {"size": 20})]], size=20, after=2)
    text(s, x + Inches(0.25), Inches(3.95), cw - Inches(0.5), Inches(1.0), [[("against ", {"color": MUTED}), (floor_, {})], [(ratio_, {"bold": True, "color": rcolor})]], size=16, after=4)
text(
    s,
    MARGIN,
    Inches(5.3),
    CONTENT_W,
    Inches(1.2),
    [
        [("The card line obeys the law to four decimals. ", {"bold": True}), ("MRP's floor never settles, so the law has no steady state to describe there.", {"color": MUTED})],
        [("Times come from each job's own start and ship rounds. The law is never used to compute them.", {"color": MUTED, "size": 14})],
    ],
    size=18,
    after=6,
)
source(s, "deck/mrp_vs_cards.json, longCardRun and littleRatio. Class 03 slides 14 and 15. Check: src/checks/bounds.ts")

# ---------- 18. Experiment 2, how many cards ----------

s12, s24, s48 = sweep[12], sweep[24], sweep[48]
share12 = s12["throughput"]["mean"] / sweep_cap
s = new_slide(
    "5  Experiments",
    "Experiment 2: how many cards does this line need?",
    "Class 02 slide 35 breaks a machine and asks where inventory piles up, and how you would choose the number of cards. This experiment answers it on the busy line of experiment 1. "
    f"Each point is CONWIP at one card count, run 20 times for {comma(MV['cardSweep']['rounds'])} rounds after a warm up, with orders always waiting, so the line ships as fast as its cards allow. "
    f"The surprise: 12 cards, the number Watch starts with, ships only {f(s12['throughput']['mean'], 3)} jobs a round in the long run, {pct(share12)} of the line's capacity of {f(sweep_cap, 3)}. "
    "The reason is the breakdowns. When a machine goes down for 5 rounds, the jobs in front of it keep their cards. Soon most of the 12 cards are stuck there, the machines before it run out of work, and that lost time never comes back. "
    f"More cards buy back the output, at a price in floor time, on one curve: 24 cards ship {pct(s24['throughput']['mean'] / sweep_cap)} of capacity with {f(s24['floorTime']['mean'], 1)} rounds on the floor, and 48 cards ship {pct(s48['throughput']['mean'] / sweep_cap)} with {f(s48['floorTime']['mean'], 1)} rounds. "
    "MRP's floor, which never stops growing, is in effect a line with unlimited cards, so its output creeps toward capacity while its floor time grows without end. That is why MRP ships a little more in experiment 1, and why its customers wait a little less. "
    f"It also means that with these breakdowns, 12 cards cannot keep up with orders of 0.60 a round, though the line's capacity is {f(sweep_cap, 2)}. "
    f"Kanban spreads its cards over loops. On experiment 1's luck at round {RR}, 1 card kanban shipped {f(m(LB, 'kanban1', 'shipped'), 1)} jobs and 2 card kanban {f(m(LB, 'kanban2', 'shipped'), 1)}, against CONWIP's {f(m(LB, 'conwip', 'shipped'), 1)}, each with about 10 jobs on the floor. Here loops cost a little output, and their customers wait longer, {f(m(LB, 'kanban1', 'orderTime'), 1)} and {f(m(LB, 'kanban2', 'orderTime'), 1)} rounds.",
)
pts = [(c, sweep[c]["throughput"]["mean"]) for c in sorted(sweep)]
ch = Chart(s, MARGIN + Inches(0.8), Inches(1.95), Inches(6.3), Inches(3.9), (0, 50), (0.3, 0.7), (0, 10, 20, 30, 40, 50), (0.3, 0.4, 0.5, 0.6, 0.7), "Cards", "Jobs shipped a round, long run", yfmt=lambda v: f"{v:.1f}")
line(s, ch.px(0), ch.py(sweep_cap), ch.px(50), ch.py(sweep_cap), color=MRP, weight=1.75, dash=MSO_LINE.DASH)
text(s, ch.px(13), ch.py(sweep_cap) - Inches(0.36), Inches(4.5), Inches(0.3), f"Capacity {f(sweep_cap, 3)}. More cards creep toward it", size=12, color=MRP)
ch.series(pts, CONWIP, weight=2.25, dots=True, r=Inches(0.055))
dot(s, ch.px(12), ch.py(s12["throughput"]["mean"]), Inches(0.1), SIGNAL)
text(s, ch.px(13.2), ch.py(s12["throughput"]["mean"]) + Inches(0.05), Inches(3.2), Inches(0.6), f"12 cards: {f(s12['throughput']['mean'], 3)}, {pct(share12)} of capacity", size=13, color=SIGNAL, bold=True)
tx = Inches(8.45)
table(
    s,
    tx,
    Inches(1.55),
    W - MARGIN - tx,
    [["Cards", "Share of capacity", "Rounds on floor"]] + [[str(c), pct(sweep[c]["throughput"]["mean"] / sweep_cap), f(sweep[c]["floorTime"]["mean"], 1)] for c in (6, 8, 12, 16, 24, 32, 48)],
    [0.9, 1.65, rest([0.9, 1.65], W - MARGIN - tx)],
    size=14,
    row_h=0.42,
)
text(
    s,
    tx,
    Inches(5.05),
    W - MARGIN - tx,
    Inches(1.5),
    [[(f"Kanban, round {RR}: ", {}), (f"1 card ships {f(m(LB, 'kanban1', 'shipped'), 1)}, 2 card {f(m(LB, 'kanban2', 'shipped'), 1)}, CONWIP {f(m(LB, 'conwip', 'shipped'), 1)}.", {"color": MUTED})]],
    size=14,
)
text(s, tx, Inches(5.85), W - MARGIN - tx, Inches(0.8), [[("12 cards give up ", {"bold": True}), (pct(1 - share12), {"bold": True, "color": SIGNAL}), (" of capacity when machines break for 5 rounds.", {"bold": True})]], size=16)
source(s, f"deck/mrp_vs_cards.json, cardSweep ({MV['cardSweep']['seeds']} runs of {comma(MV['cardSweep']['rounds'])} rounds per count) and kanban lines. Class 02 slide 35")

# ---------- 19. Experiment 3, the guard rail ----------

surprise_rows = [["Plan was", "Push releases", "Push ships, share", "Push floor", "Cap 12 ships, share", "Cap 12 floor"]]
for err, words in ERRORS:
    p, c = gr("push_plan", err), gr("conwip_12", err)
    surprise_rows.append([words, f(plan_rate(err), 3), out_words(p), floor_words(p), out_words(c), floor_words(c)])
p_10, p_0 = gr("push_plan", -0.1), gr("push_plan", 0.0)
rob_p, rob_c = app_row("E2b.successForm", "push_plan", "literal", load=1.1, error=-0.2), app_row("E2b.successForm", "conwip_12", "literal", load=1.1, error=-0.2)
assert rob_p["floorState"] == "growing", "the notes say this flood grows"
shipped_hi = [mean(r["throughput"]) for r in (p_hi, p_10, p_0)]
s = new_slide(
    "5  Experiments",
    "Experiment 3: what a wrong capacity guess costs",
    "Nobody knows their line's capacity exactly. This experiment gives a planner a capacity figure that is off, and compares two levers on the same luck: a release pace set from the figure, and a cap of 12 cards. "
    "It is the decision game's plant: three stations at 0.80 jobs a round, no breakdowns, orders at 1.1 times the plan, literal hand off, 200 runs of 5,000 rounds after a 1,000 round warm up, seed 20261110, from the named setting GuardRail. "
    f"Look down the push column first. When the plan is 20% too high, push releases {f(plan_rate(-0.2), 3)} jobs a round and ships {f(shipped_hi[0], 3)}. At 10% too high it releases {f(plan_rate(-0.1), 3)} and ships {f(shipped_hi[1], 3)}. With the plan right it releases {f(plan_rate(0.0), 3)} and ships {f(shipped_hi[2], 3)}. "
    f"Starting more jobs got no more jobs done. The extra just piles up: at 20% too high the floor grows {f(mean(p_hi['floorGrowth']), 3)} jobs every round, without end. "
    f"Cap 12, on the same luck, ships {f(mean(c_hi['throughput']), 3)} with exactly 12 on the floor in every row but the last, where orders fall below capacity. It gives up a few points of output against the flooded push line, and that is the price of the rail. "
    f"When the plan is 20% too low, push ships only {pct(mean(p_lo['throughput']) / ceiling(p_lo))} of what the line could, while cap 12 ships {pct(mean(c_lo['throughput']) / ceiling(c_lo))}. So a wrong pace either floods the floor or gives output away, and a cap's result barely moves. "
    f"A robustness run, from the named setting E2b.successForm, puts the error into the stations' success chance instead. At a plan 20% too high push ships {f(mean(rob_p['throughput']), 3)} and its floor grows {f(mean(rob_p['floorGrowth']), 3)} a round, while cap 12 ships {f(mean(rob_c['throughput']), 3)} at 12 jobs. The pattern holds there too. "
    "These rows are exploratory: the recorded Test A, next slide, tested errors around one reference point, not these rows. As a cross check, the app's engine reproduces the Python record here digit for digit, because every named setting uses the record's seed.",
)
table(s, MARGIN, Inches(1.5), CONTENT_W, surprise_rows, [1.7, 1.6, 2.2, 2.4, 2.4, rest([1.7, 1.6, 2.2, 2.4, 2.4])], size=14, row_h=0.5)
text(
    s,
    MARGIN,
    Inches(4.7),
    CONTENT_W,
    Inches(1.8),
    [
        [(f"Push released up to {f(plan_rate(-0.2), 3)} a round and still shipped about {f(shipped_hi[0], 2)}.", {"bold": True})],
        [("A cap limits the damage of a wrong capacity guess. A release pace does not.", {"bold": True, "color": SIGNAL})],
        [("Exploratory rows. No breakdowns here, so the cap ships near capacity.", {"color": MUTED, "size": 14})],
    ],
    size=19,
    after=8,
)
source(s, "app, named settings GuardRail and E2b.successForm in src/experiments/settings.ts, 200 runs, via deck/numbers.ts")

# ---------- 20. The recorded tests behind experiment 3 ----------

s = new_slide(
    "5  Experiments",
    "Behind experiment 3: a claim that failed, and one that held",
    "The project began with a stronger claim, written down before any data: a cap sized from the planner's own figure, plus 4 cards, ships at least as much as push at the plan rate and holds at most 70% of its floor WIP. "
    "The thresholds, cells, seed and code were fixed before the sweep ran, on the Python gate model, seed 20261110, 200 runs of 5,000 rounds. "
    f"It failed. At 95% load the cap let the outside backlog grow {f(rt1_growth['literal'], 4)} jobs a round, against a bound of 0.005. The floor WIP ratio, cap over push, was {f(rt2_wip['literal'][0], 2)} to {f(rt2_wip['literal'][2], 2)}, against at most 0.70. "
    f"Those ratios also compare points at different outputs. With the plan 20% low, push ships {f(p20_out, 3)} with {f(p20_wip, 2)} jobs on the floor and cap 10 ships {f(c10_out, 3)} with 10. The cap ships {pct(c10_out / p20_out - 1, 1)} more for {pct(c10_wip / p20_wip - 1, 0)} more WIP. Both points sit on one curve, so a cap does not find hidden capacity. "
    f"By the recorded rule that is a no go, so the claim was dropped. The guard rail was spotted in that data, so it got its own recorded test on a new seed, {GUARD['seed']}. "
    f"Test A: near output 0.75, cutting cards by 10% or 20% cost only {f(a_low('literal')[0], 2)} and {f(a_low('literal')[1], 2)} of the output that the same cut in pace costs, literal, and {f(a_low('none')[0], 2)} under none, against a bar of 0.25. One more card adds exactly 1 job, while 5% more pace adds {f(near['literal']['high']['wip_added_rate'], 1)}. Replicated. Further out, near output 0.62, it did not meet its bars, so the claim stops at 0.75. "
    f"Test B: at equal output, cap over push floor WIP ran from {f(ratio['literal'][0], 3)} to {f(ratio['literal'][1], 3)} literal and {f(ratio['none'][0], 3)} to {f(ratio['none'][1], 3)} none. Same curve: met. Not a WIP saving, every ratio at least 0.90: failed under none. So a cap holds {lead_words} less floor work at equal output. "
    "The thresholds for both tests were fixed on 31 October 2026, before any run.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    [
        ["Recorded test", "What it asked", "Result"],
        ["Gate RT1", "Cap keeps backlog growth at 95% load under 0.005 a round", (f"Failed: {f(rt1_growth['literal'], 4)} literal, {f(rt1_growth['none'], 4)} none", DOWN)],
        ["Gate RT2", "Cap holds at most 70% of push's floor WIP", (f"Failed: {f(rt2_wip['literal'][0], 2)} to {f(rt2_wip['literal'][2], 2)} literal", DOWN)],
        ["Gate RT4", "Cap recovers 75% of capacity the planner missed", (f"Failed: {pct(rt4['literal'][0])} and {pct(rt4['literal'][1])} literal", DOWN)],
        ["Test A, new seed", "A wrong card count costs at most a quarter of a wrong pace, near output 0.75", (f"Replicated: {f(a_low('literal')[0], 2)} and {f(a_low('literal')[1], 2)} literal", RUN)],
        ["Test A, further out", "The same, near output 0.62", (f"Not met: {f(a_low('literal', far)[0], 2)} literal", AMBER)],
        ["Test B, new seed", "Same curve, and cap WIP at least 90% of push at equal output", (f"Same curve met. Lead {lead_words}, failed under none", AMBER)],
    ],
    [2.6, 5.4, rest([2.6, 5.4])],
    size=14,
    row_h=0.56,
)
text(
    s,
    MARGIN,
    Inches(5.65),
    CONTENT_W,
    Inches(1.0),
    [
        [("No go on the first claim. ", {"bold": True, "color": DOWN}), ("What held is the guard rail, and a small WIP lead.", {"bold": True})],
        [("The thresholds were fixed before any run.", {"color": MUTED, "size": 14})],
    ],
    size=19,
    after=4,
)
source(s, f"recorded, Python: gate_model.json (seed {GATE['seed']}) and guard_rail_tests.json (seed {GUARD['seed']}) in probe/results")

# ---------- 21. What the results teach ----------

s = new_slide(
    "6  What it teaches",
    "The lessons, worded by what the tests found",
    "This slide states each lesson only as far as the evidence allows. "
    f"Cards move the queue, they do not shrink it: replicated over {comma(REPS)} runs of the app's own Watch model. With orders above capacity the card floor holds 12 jobs against MRP's {f(m(LB, 'mrp', 'floor'), 0)} and growing, yet the card line's customers wait {f(cards_longer, 1)} rounds longer from order to shipment. "
    f"The load sweep extends that to every load tried, from {pct(LW_LOADS[0] / cap_lw)} to {pct(LW_LOADS[-1] / cap_lw)} of capacity: there was no load where cards cut floor time without the customers waiting longer, and between a card count's ceiling and capacity the card line fell behind while MRP kept up. "
    "Little's Law holds on the card line to four decimals, from measured times, and MRP's line has no steady state for it to describe. "
    f"The card count is a dial between output and floor time. With 5 round breakdowns 12 cards ship {pct(share12)} of capacity and 24 cards {pct(s24['throughput']['mean'] / sweep_cap)}, at about twice the floor time. "
    "Buy a cap for its guard rail: replicated on a new seed, around output 0.75 jobs a round and when orders exceed capacity. It may be called replicated, not discovered, because the pattern was first seen in the gate's data. "
    f"Not its WIP saving: failed its test under hand off none, so that half drops. The measured size is a lead of {lead_words} at equal output. "
    f"A fast pace floods the floor: shown in experiment 3. With the plan 20% too high, push released {f(plan_rate(-0.2), 3)} jobs a round, shipped {f(mean(p_hi['throughput']), 3)}, and its floor grew {f(mean(p_hi['floorGrowth']), 3)} jobs every round, the pace minus the output, as the arithmetic says. "
    "The thing to take away: a cap is not a way to run leaner or to deliver faster. It keeps the floor calm, makes a wrong capacity guess cheap, and moves the waiting to where a manager can see it.",
)
table(
    s,
    MARGIN,
    Inches(1.5),
    CONTENT_W,
    [
        ["Lesson", "Result", "Evidence"],
        ["Cards move the queue, not shrink it", (f"Replicated: floor 12 against {f(m(LB, 'mrp', 'floor'), 0)}, wait {f(cards_longer, 1)} rounds longer", RUN), f"App model, {comma(REPS)} runs"],
        ["Cards never shortened the wait", (f"Held at all {len(LW_LOADS)} loads, {pct(LW_LOADS[0] / cap_lw)} to {pct(LW_LOADS[-1] / cap_lw)} of capacity", RUN), "App model, load sweep"],
        ["Little's Law on the card line", (f"Holds: ratio {f(long_run['ratio']['mean'], 4)}", RUN), "Measured job times"],
        ["Card count trades output for floor time", (f"12 cards {pct(share12)}, 24 cards {pct(s24['throughput']['mean'] / sweep_cap)} of capacity", RUN), "App model, 20 long runs a count"],
        ["Buy a cap for its guard rail", ("Replicated on a new seed, near output 0.75", RUN), "Recorded, Test A"],
        ["Not its WIP saving", (f"Failed its test. Lead {lead_words}", AMBER), "Recorded, Test B"],
        ["A fast pace floods the floor", (f"Shown: push floor grows {f(mean(p_hi['floorGrowth']), 3)} a round", RUN), "App model, experiment 3"],
    ],
    [3.9, 5.0, rest([3.9, 5.0])],
    size=14,
    row_h=0.5,
)
text(
    s,
    MARGIN,
    Inches(5.75),
    CONTENT_W,
    Inches(1.0),
    [[("A cap is not a way to run leaner or deliver faster. It keeps the floor calm and makes a wrong guess cheap.", {"bold": True})]],
    size=20,
)
source(s, "deck/mrp_vs_cards.json, deck/numbers.json, docs/guard_rail_tests.md outcome table. Recorded, Python: probe/results")

# ---------- 22. Insights ----------

s = new_slide(
    "7  Managerial insights",
    "What a plant manager can do with this",
    "Five decisions, each tied to a number shown earlier. Each holds under its stated conditions only: this three station line, make to order, the breakdowns and order rates given. "
    f"One. Do not expect cards to deliver faster, at any load. On the same luck, above capacity, the card line held 12 jobs on the floor against MRP's {f(m(LB, 'mrp', 'floor'), 0)}, but its customers waited {f(cards_longer, 1)} rounds longer. Below capacity the load sweep found the same: at {pct(0.55 / cap_lw)} of capacity 12 cards cut {f(-d55['floorTime']['mean'], 1)} rounds of floor time and added {f(d55['orderTime']['mean'], 1)} rounds to the wait. "
    "What the cards buy is a floor that stays calm and a queue that sits in the order book, where it costs less to hold, is easy to see, and can be managed with honest due dates. "
    f"Two. Fix the overload itself. At {pct(load_busy)} of capacity every method falls behind, and no release rule changes that. Add capacity, cut the breakdowns, or quote longer dates. Well below capacity the release rule barely matters: at {pct(0.4 / cap_lw)} all three lines tie at {f(lw(0.4, 'mrp')['orderTime']['mean'], 1)} rounds from order to shipment. "
    f"Three. Size the cards for your breakdowns. 12 cards ship {pct(share12)} of capacity when machines go down for 5 rounds at a time. 24 cards ship {pct(s24['throughput']['mean'] / sweep_cap)}, at {f(s24['floorTime']['mean'], 1)} rounds on the floor instead of {f(s12['floorTime']['mean'], 1)}. Shorter breakdowns need fewer cards. And keep the count's ceiling above your orders: at {pct(0.6 / cap_lw)} of capacity 12 cards fell behind while MRP and 24 cards kept up. "
    f"Four. If you are unsure of your capacity, set a card cap rather than a release pace. A 20% cut in cards from cap 10 changed output by {signed_pct(e3_low['literal'])} and a 20% increase by {signed_pct(e3_high['literal'])}, from the named setting E3. A pace 20% too low gave up {pct(push_lo_lost)} of output, and 20% too high flooded the floor. "
    f"Five. Expect a small floor saving at equal output, {lead_words}, and no hidden capacity. Cap 10 against a plan 20% low shipped {pct(c10_out / p20_out - 1, 1)} more by holding {pct(c10_wip / p20_wip - 1, 0)} more WIP.",
)
insights = [
    ("Cards don't make customers faster, at any load we tried.", f"Where cards bind, floor time drops and the wait grows: at {pct(0.55 / cap_lw)} load, {f(-d55['floorTime']['mean'], 1)} fewer rounds on the floor, {f(d55['orderTime']['mean'], 1)} more waiting."),
    ("Fix the overload itself.", f"At {pct(load_busy)} of capacity every method falls behind. At {pct(0.4 / cap_lw)}, all three tie at {f(lw(0.4, 'mrp')['orderTime']['mean'], 0)} rounds."),
    ("Size the cards for your breakdowns, above your orders.", f"12 cards ship at most {pct(share12)} of capacity. At {pct(0.6 / cap_lw)} load they fell behind, while MRP and 24 cards kept up."),
    ("Unsure of capacity? Cap cards, not pace.", f"Cards 20% off: output {signed_pct(e3_low['literal'])} or {signed_pct(e3_high['literal'])}. Pace 20% low: {pct(push_lo_lost)} lost. Too high: a flood."),
    ("Expect a small floor saving, and no hidden capacity.", f"{lead_words} less WIP at equal output. More output from a cap costs more WIP."),
]
for i, (head, body) in enumerate(insights):
    y = Inches(1.5) + i * Inches(1.02)
    rect(s, MARGIN, y, CONTENT_W, Inches(0.92))
    text(s, MARGIN + Inches(0.25), y + Inches(0.1), Inches(0.5), Inches(0.7), str(i + 1), size=28, bold=True, color=SIGNAL)
    text(s, MARGIN + Inches(0.85), y + Inches(0.08), Inches(11), Inches(0.4), head, size=18, bold=True)
    text(s, MARGIN + Inches(0.85), y + Inches(0.48), Inches(11.1), Inches(0.4), body, size=14, color=MUTED)
source(s, "deck/mrp_vs_cards.json, named settings E3 and GuardRail in deck/numbers.json, recorded gate_model.json and guard_rail_tests.json")

# ---------- 23. Try it and reproduce it ----------

s = new_slide(
    "8  Try it",
    "Play it, and check every number yourself",
    "Everything in this deck can be opened or rerun. The links on this slide open the live site, which runs entirely in the browser for solo play. "
    "Play is the hand game, Plan is the decision game, Watch is the simulation, and the correctness page runs every check live. The trailer page tells the whole story in 40 seconds. "
    "To reproduce the numbers, the repository's deck folder holds three scripts. mrp_vs_cards.ts runs experiments 1 and 2 and the Little's Law check through the Watch screen's own model in about a minute. load_sweep.ts runs the load sweep in about 4 minutes. "
    "numbers.ts runs experiment 3 through the project's experiment runner in about 8 minutes on four processes. Each script's header gives the exact command. build_deck.py then rebuilds this deck from their output, and refuses to build if a number no longer says what a slide says. "
    "The recorded Python tests are in probe/results, with their rules in docs/gate_report.md and docs/guard_rail_tests.md. The README explains how to run the app locally.",
)
routes = [
    ("Play", "#/play", "run the line by hand"),
    ("Plan", "#/decide", "commit to a pace or a cap"),
    ("Watch", "#/simulate", "two lines on the same luck"),
    ("Correctness", "#/_checks", "every check, live"),
    ("Trailer", "#/trailer", "the story in 40 seconds"),
    ("Class", "#/join", "join a class with a code"),
]
rect(s, MARGIN, Inches(1.55), Inches(5.9), Inches(4.9))
text(s, MARGIN + Inches(0.3), Inches(1.72), Inches(5.3), Inches(0.4), "OPEN THE APP", size=12, color=SIGNAL, bold=True)
text(
    s,
    MARGIN + Inches(0.3),
    Inches(2.15),
    Inches(5.4),
    Inches(4.2),
    [[("Hold the Line on Vercel", {"link": SITE, "bold": True, "color": SIGNAL, "size": 24})]]
    + [[(name, {"link": SITE + "/" + route, "bold": True, "color": CONWIP}), (f"   {route}   ", {"color": FAINT}), (words, {"color": MUTED})] for name, route, words in routes],
    size=18,
    after=14,
)
x2 = MARGIN + Inches(6.2)
rect(s, x2, Inches(1.55), Inches(5.93), Inches(4.9))
text(s, x2 + Inches(0.3), Inches(1.72), Inches(5.3), Inches(0.4), "REPRODUCE THE NUMBERS", size=12, color=SIGNAL, bold=True)
text(
    s,
    x2 + Inches(0.3),
    Inches(2.15),
    Inches(5.4),
    Inches(4.2),
    [
        [("deck/mrp_vs_cards.ts", {"bold": True}), ("  experiments 1 and 2, Little's Law, about a minute", {"color": MUTED})],
        [("deck/load_sweep.ts", {"bold": True}), ("  the load sweep, about 4 minutes", {"color": MUTED})],
        [("deck/numbers.ts", {"bold": True}), ("  experiment 3, about 8 minutes", {"color": MUTED})],
        [("deck/build_deck.py", {"bold": True}), ("  rebuilds this deck and checks every claim", {"color": MUTED})],
        [("probe/results", {"bold": True}), ("  the recorded Python tests", {"color": MUTED})],
        [("README.md", {"bold": True}), ("  how to run the app locally", {"color": MUTED})],
        [("Each script's header gives the exact command.", {"color": FAINT, "size": 14})],
    ],
    size=17,
    after=10,
)
source(s, "the live site and the repository's deck, probe and docs folders")


# ---------- Lint and save ----------

BANNED = re.compile(r"[\-‐‑‒–—―−;]|\bpenn(y|ies)\b|\bcoins?\b", re.IGNORECASE)
bad = [t for t in TEXT_SEEN if BANNED.search(t)]
if bad:
    for t in bad:
        print("banned text:", repr(t[:120]), "at", repr(BANNED.search(t).group(0)))
    sys.exit("The deck holds a hyphen, dash, semicolon, penny or coin. Fix the text above.")
small = [size for size in SIZES_SEEN if size < MIN_PT]
if small:
    sys.exit(f"The deck holds text under {MIN_PT} points: {sorted(set(small))}")
for i, slide in enumerate(prs.slides, 1):
    if not slide.notes_slide.notes_text_frame.text.strip():
        sys.exit(f"slide {i} has no speaker notes")

prs.save(OUT)
print(f"wrote {OUT.relative_to(ROOT)}, {len(prs.slides)} slides, numbers from {numbers_path.relative_to(ROOT)} and {mv_path.relative_to(ROOT)}")
