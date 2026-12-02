"""Build the DesignGuard accuracy-test answer-key template.

Usage (from the project root): python scripts/make_answer_key.py docs/DesignGuard_answer_key_template.xlsx
Score a filled-in copy with scripts/accuracy.py.
"""
import sys
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent.parent))
from app.config import STATES, ZONES  # noqa: E402
from app.measures import MEASURES  # noqa: E402

OUT = sys.argv[1]
F = "Arial"
HEAD = PatternFill("solid", fgColor="07171C")
KEYROW = PatternFill("solid", fgColor="E9F5F3")
INPUT = PatternFill("solid", fgColor="FFFF00")
EXAMPLE = PatternFill("solid", fgColor="F2F2F2")
CALC = PatternFill("solid", fgColor="E2EFDA")
thin = Side(style="thin", color="C9D1D6")
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
FILL_ROWS = 40  # blank input rows per sheet

wb = Workbook()


def header(ws, labels, keys=None, widths=None):
    for c, text in enumerate(labels, 1):
        cell = ws.cell(row=1, column=c, value=text)
        cell.font = Font(name=F, bold=True, color="FFFFFF", size=10)
        cell.fill, cell.border = HEAD, BOX
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        if keys:
            k = ws.cell(row=2, column=c, value=keys[c - 1])
            k.font = Font(name=F, size=8, color="4B5B5F", italic=True)
            k.fill, k.border = KEYROW, BOX
        ws.column_dimensions[get_column_letter(c)].width = (widths or {}).get(c, 18)
    ws.row_dimensions[1].height = 42
    ws.freeze_panes = ws.cell(row=3 if keys else 2, column=2)


def rows(ws, first, ncols, example, calc_cols=()):
    """Example row (grey, italic) then yellow input rows; calc columns stay green formulas."""
    for c, v in enumerate(example, 1):
        cell = ws.cell(row=first, column=c, value=v)
        cell.font = Font(name=F, size=10, italic=True, color="4B5B5F")
        cell.fill, cell.border = (CALC if c in calc_cols else EXAMPLE), BOX
    for r in range(first + 1, first + 1 + FILL_ROWS):
        for c in range(1, ncols + 1):
            cell = ws.cell(row=r, column=c)
            cell.font = Font(name=F, size=10)
            cell.fill, cell.border = (CALC if c in calc_cols else INPUT), BOX


# ---------------------------------------------------------------- 1. How to fill
ws = wb.active
ws.title = "How to fill"
ws.column_dimensions["A"].width = 4
ws.column_dimensions["B"].width = 110
lines = [
    ("DesignGuard accuracy test: answer key", "title"),
    ("Prepared for: Architecture team. Purpose: record the correct answers for sample drawing packages so we can "
     "measure how accurately DesignGuard reads drawings and applies rules.", ""),
    ("", ""),
    ("Before you start", "h"),
    ("1. Use sanitised drawings only. Remove client names, street addresses and lot numbers. Use a Job ID such as JOB-01.", ""),
    ("2. Use PDFs exported from CAD (not scans). Add the DXF too if you have it.", ""),
    ("3. Choose 10 to 20 jobs: a mix of clean jobs and jobs with known problems (past QA or council catches are ideal).", ""),
    ("4. Work out every answer by hand. Do not run DesignGuard first, so the answers stay independent.", ""),
    ("", ""),
    ("How the workbook is laid out", "h"),
    ("Jobs: one row per job. Property details that decide which rules apply.", ""),
    ("Values: one row per job. The correct value of each measurement and the sheet where it appears.", ""),
    ("Rule results: one row per rule per job. Whether each rule is met, with the clause and source.", ""),
    ("Lists: values used by the drop-downs. No need to edit.", ""),
    ("", ""),
    ("Colour legend", "h"),
    ("YELLOW cells: fill these in.", "yellow"),
    ("GREY italic row: worked example showing the expected format. Overwrite it or leave it; rows starting EXAMPLE are ignored.", "grey"),
    ("GREEN cells: calculated automatically. Do not type in them.", "green"),
    ("Small italic second row (Values sheet): system field names used to import your answers. Do not change them.", "key"),
    ("", ""),
    ("Rules for entering values", "h"),
    ("Use the unit shown in the column heading (m, m², % etc.). Enter numbers only, no units in the cell.", ""),
    ("If a value is NOT shown anywhere on the drawings, leave the value blank and type Not on drawing in its location column.", ""),
    ("Location: sheet number and view, e.g. A-101 Site plan. Add the revision if the package has several.", ""),
    ("Rule results: Met, Breached, or Can't tell (evidence missing or unclear). Always give the clause and the source document.", ""),
    ("Fill in Checked by and Checked on for every job; answers need a named, qualified person.", ""),
    ("Leave the last Rule results column (DesignGuard rule ID) blank; Realcognita fills it in to link each row to a DesignGuard rule.", ""),
]
style = {"title": Font(name=F, bold=True, size=16, color="07171C"), "h": Font(name=F, bold=True, size=12, color="00776F")}
fills = {"yellow": INPUT, "grey": EXAMPLE, "green": CALC, "key": KEYROW}
for i, (text, kind) in enumerate(lines, 2):
    cell = ws.cell(row=i, column=2, value=text or None)
    cell.font = style.get(kind, Font(name=F, size=10, italic=(kind == "grey")))
    cell.alignment = Alignment(wrap_text=True, vertical="top")
    if kind in fills:
        cell.fill = fills[kind]

# ---------------------------------------------------------------- 4. Lists (built first so validations can reference it)
lists = wb.create_sheet("Lists")
RESULTS = ["Met", "Breached", "Can't tell"]
LAYERS = ["National", "State", "Council", "Estate", "Client / builder"]
for col, (title, vals) in enumerate([("State", list(STATES)), ("Zone", list(ZONES)), ("Result", RESULTS), ("Rule layer", LAYERS)], 1):
    lists.cell(row=1, column=col, value=title).font = Font(name=F, bold=True)
    for r, v in enumerate(vals, 2):
        lists.cell(row=r, column=col, value=v).font = Font(name=F)
    lists.column_dimensions[get_column_letter(col)].width = 18


def dropdown(ws, col, list_col, n, first_row):
    letter = get_column_letter(col)
    dv = DataValidation(type="list", formula1=f"=Lists!${list_col}$2:${list_col}${n + 1}", allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"{letter}{first_row}:{letter}{first_row + FILL_ROWS}")


# ---------------------------------------------------------------- 2. Jobs
jobs = wb.create_sheet("Jobs", 1)
jcols = ["Job ID", "Drawing file name(s)", "State", "Council", "Zone", "Overlays (e.g. BMO, LSIO)", "Estate",
         "Client / builder", "Known issues (optional)", "Checked by (name)", "Checked on (date)", "Notes"]
header(jobs, jcols, widths={1: 12, 2: 30, 6: 22, 9: 34, 10: 20, 11: 16, 12: 34})
rows(jobs, 2, len(jcols), ["EXAMPLE-01", "JOB-01_A101-A301_RevB.pdf", "VIC", "City of Casey", "GRZ1", "BMO",
                           "Riverbend Estate", "Builder A", "Front setback short by 300 mm", "J. Reviewer", "2026-12-01", ""])
dropdown(jobs, 3, "A", len(STATES), 3)
dropdown(jobs, 5, "B", len(ZONES), 3)
for r in range(2, 3 + FILL_ROWS):
    jobs.cell(row=r, column=11).number_format = "yyyy-mm-dd"

# ---------------------------------------------------------------- 3. Values (value + location per measure, then calculated ratios)
vals = wb.create_sheet("Values", 2)
labels, keys = ["Job ID"], ["job_id"]
measure_cols = {}
for key, m in MEASURES.items():
    unit = f" ({m['unit']})" if m.get("unit") else ""
    measure_cols[key] = len(labels) + 1
    labels += [f"{m['label']}{unit}", f"{m['label']}: sheet / location"]
    keys += [key, f"{key}__location"]
calc = [("Site coverage (%)", "site_coverage_pct", "building_footprint_m2", "site_area_m2"),
        ("Permeable area (%)", "permeable_ratio_pct", "permeable_area_m2", "site_area_m2"),
        ("Garage width as % of frontage", "garage_frontage_pct", "garage_width_m", "frontage_m")]
calc_cols = set()
for label, key, *_ in calc:
    labels.append(f"{label} [calculated]")
    keys.append(key)
    calc_cols.add(len(labels))
widths = {1: 12}
for c in range(2, len(labels) + 1):
    widths[c] = 14 if c in calc_cols or (c % 2 == 0) else 22
header(vals, labels, keys, widths)

example_vals = {"site_area_m2": 448, "building_footprint_m2": 212, "permeable_area_m2": 140, "frontage_m": 14,
                "front_setback_m": 4.2, "side_setback_m": 1.0, "rear_setback_m": 5.5, "building_height_m": 6.8,
                "wall_height_m": 3.2, "ceiling_height_m": 2.55, "garage_width_m": 6.0, "storeys": 1, "energy_rating_stars": 7}
ex = ["EXAMPLE-01"]
for key in MEASURES:
    v = example_vals.get(key)
    ex += [v, "A-101 Site plan" if v is not None else "Not on drawing"]
ex += [None] * len(calc)
rows(vals, 3, len(labels), ex, calc_cols)

# Calculated ratios: formulas on every row, blank until both inputs are present.
missing = [d for _, _, n, d in calc for x in (n, d) if x not in measure_cols]
for r in range(3, 4 + FILL_ROWS):
    for i, (_, key, num, den) in enumerate(calc):
        col = len(labels) - len(calc) + 1 + i
        cell = vals.cell(row=r, column=col)
        if num in measure_cols and den in measure_cols:
            n, d = get_column_letter(measure_cols[num]), get_column_letter(measure_cols[den])
            cell.value = f'=IF(OR({n}{r}="",{d}{r}="",{d}{r}=0),"",{n}{r}/{d}{r})'
        cell.number_format = "0.0%"
        cell.font = Font(name=F, size=10, italic=(r == 3), color="4B5B5F" if r == 3 else "000000")
vals.cell(row=1, column=len(labels) - len(calc) + 1).comment = Comment(
    "Calculated: footprint ÷ site area, permeable area ÷ site area, garage width ÷ frontage. Same formulas DesignGuard uses.", "DesignGuard")

# ---------------------------------------------------------------- Rule results
rr = wb.create_sheet("Rule results", 3)
rcols = ["Job ID", "Rule layer", "Requirement (plain words)", "Clause / reference", "Source document (name, version, page)",
         "Required value", "Actual value on drawing", "Result", "Sheet / location", "Notes",
         "DesignGuard rule ID (filled in by Realcognita)"]
header(rr, rcols, widths={1: 12, 2: 16, 3: 40, 4: 18, 5: 34, 6: 16, 7: 18, 8: 13, 9: 20, 10: 34, 11: 22})
rows(rr, 2, len(rcols), ["EXAMPLE-01", "Estate", "Front setback at least 4.5 m from front boundary", "DG 3.2",
                         "Riverbend Estate Design Guidelines v4, p.12", "≥ 4.5 m", "4.2 m", "Breached", "A-101 Site plan",
                         "Short by 300 mm", "RB-3.1"])
dropdown(rr, 2, "D", len(LAYERS), 3)
dropdown(rr, 8, "C", len(RESULTS), 3)

for sheet in (jobs, vals, rr, lists):
    sheet.sheet_view.zoomScale = 100
lists.sheet_state = "visible"
wb.active = 0
wb.save(OUT)
print("saved", OUT, "| missing ratio inputs:", missing or "none")
