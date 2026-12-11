"""Reading a guide table whose ruled lines do not match its text (cells drawn twice, values spilling across lines,
text boxes laid over the grid), as in the Victoria guide. The header's own cells give the columns; each row's text
is read from the page by position, so nothing is doubled or split. Tables whose grid is sound are left alone."""
import re

from pdfplumber.utils import extract_text

_STATUS_RE = re.compile(r"review\s+status", re.I)
_MEETS_RE = re.compile(r"\bmeets\b", re.I)


def _clean(text) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()


def _overlap(a: tuple, b: tuple) -> float:
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))


def _cells(table) -> list[list[tuple]]:
    """Per row: [(column, (x0, x1), text)] for each cell with text."""
    return [[(c, (box[0], box[2]), _clean(t)) for c, (box, t) in enumerate(zip(row.cells, texts)) if box and _clean(t)]
            for row, texts in zip(table.rows, table.extract())]


def _header_rows(cells: list[list[tuple]], is_item_header) -> tuple[int, int] | None:
    """(first header row, first data row): the header starts at "Compliance Item / Topic" and ends where text
    first appears again under that first heading."""
    h0 = next((r for r, row in enumerate(cells) if row and is_item_header(row[0][2])), None)
    if h0 is None:
        return None
    first = cells[h0][0][1]
    d0 = next((r for r in range(h0 + 1, len(cells)) if any(_overlap(x, first) > 0 for _, x, _ in cells[r])), None)
    return (h0, d0) if d0 else None


def _anchors(cells: list[list[tuple]], h0: int, d0: int) -> tuple[list[dict], str | None]:
    """The table's columns from its header, lowest heading first: a heading over one column names it (with the
    headings above it); a heading over several is the group heading ("Deemed-to-Comply / Statutory")."""
    anchors, group = [], None
    for r in range(d0 - 1, h0 - 1, -1):
        for _, span, text in cells[r]:
            hits = [a for a in anchors if _overlap(span, a["x"]) > 0.5 * min(span[1] - span[0], a["x"][1] - a["x"][0])]
            if not hits:
                anchors.append({"x": span, "label": text})
            elif len(hits) == 1:
                if text.lower() not in hits[0]["label"].lower():
                    hits[0]["label"] = f"{text} {hits[0]['label']}"
            else:
                group = group or text
    merged: list[dict] = []
    for a in sorted(anchors, key=lambda a: a["x"][0]):   # one heading drawn in two side-by-side cells
        if merged and merged[-1]["label"] == a["label"]:   # its text is drawn twice too: read the first copy only
            merged[-1].setdefault("only", merged[-1]["x"])
            merged[-1]["x"] = (merged[-1]["x"][0], max(merged[-1]["x"][1], a["x"][1]))
        else:
            merged.append(a)
    return merged, group


def is_broken(table, is_item_header) -> bool:
    """A heading drawn twice side by side, or a row split over several ruled lines (its Review Status boxes on
    separate lines)."""
    cells = _cells(table)
    rows = _header_rows(cells, is_item_header)
    if not rows:
        return False
    h0, d0 = rows
    if any(a[2] == b[2] and a[0] + 1 == b[0] for row in cells[h0:d0] for a, b in zip(row, row[1:])):
        return True
    anchors, _ = _anchors(cells, h0, d0)
    status = next((a for a in anchors if _STATUS_RE.search(a["label"])), None)
    return bool(status) and any(
        t and not _MEETS_RE.search(t) for row in cells[d0:] for _, x, t in row if _overlap(x, status["x"]) > 0)


def read(table, is_item_header) -> tuple[list[list[str]], str | None]:
    """(rows, group heading): rows above the header as extracted, the header as one row of column names,
    then one row per guide row with its text read by position under each column."""
    cells = _cells(table)
    h0, d0 = _header_rows(cells, is_item_header)
    anchors, group = _anchors(cells, h0, d0)
    status = next((i for i, a in enumerate(anchors) if _STATUS_RE.search(a["label"])), None)
    edges = [table.bbox[0]] + [(a["x"][1] + b["x"][0]) / 2 for a, b in zip(anchors, anchors[1:])] + [table.bbox[2]]

    def column(xc: float) -> int:
        return next((i for i in range(len(anchors)) if xc < edges[i + 1]), len(anchors) - 1)

    starts = [r for r in range(d0, len(cells)) if r == d0 or (
        any(_MEETS_RE.search(t) for _, x, t in cells[r] if column((x[0] + x[1]) / 2) == status)
        if status is not None else bool(cells[r]))]
    tops = [table.rows[r].bbox[1] for r in starts] + [table.bbox[3]]
    out = [[_clean(t) for t in texts] for texts in table.extract()[:h0]] + [[a["label"] for a in anchors]]
    x0, x1 = table.bbox[0], table.bbox[2]
    for top, bottom in zip(tops, tops[1:]):
        by_col: list[list[dict]] = [[] for _ in anchors]
        for ch in table.page.chars:
            xc, yc = (ch["x0"] + ch["x1"]) / 2, (ch["top"] + ch["bottom"]) / 2
            if x0 <= xc <= x1 and top <= yc < bottom:
                i = column(xc)
                only = anchors[i].get("only")
                if not only or only[0] - 2 <= xc <= only[1] + 2:
                    by_col[i].append(ch)
        out.append([_clean(extract_text(chs)) if chs else "" for chs in by_col])
    return out, group
