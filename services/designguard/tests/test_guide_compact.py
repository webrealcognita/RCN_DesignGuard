"""Word-exported guide tables whose columns are spread over several grid columns (fictional text)."""
from app import guides

H = ["", "Compliance item", "", "", "Standard / verification", "", "", "Drawing evidence", "", "", "Reference", "",
     "", "Status", ""]


def row(item="", rule="", evidence="", ref="", status="", item_at=0, ev_at=6, ref_at=9, st_at=12):
    r = [""] * 15
    r[item_at], r[4], r[ev_at], r[ref_at], r[st_at] = item, rule, evidence, ref, status
    return r


def test_spread_columns_are_joined_under_their_headings():
    out = guides._compact([H, row("Street setbacks", "Check the schedule first.", "Dimension setbacks", "A2-1", "—"),
                           row("", "Verify corner lots.", "and fences.")])
    assert out[0] == ["Compliance item", "Standard / verification", "Drawing evidence", "Reference", "Status"]
    assert out[1] == ["Street setbacks", "Check the schedule first. Verify corner lots.",
                      "Dimension setbacks and fences.", "A2-1", "—"]
    assert len(out) == 2


def test_a_cell_drawn_twice_is_kept_once():
    r = row("Height", "Check height.", "Show sections.", "A2-3", "", ev_at=7)
    r[6] = "Show sections."
    assert guides._compact([H, r])[1][2] == "Show sections."


def test_a_normal_table_is_left_alone():
    t = [["Compliance Item", "Sub-Requirement", "R20", "R40"], ["Site area", "Minimum", "350", "180"]]
    assert guides._compact(t) == t


def test_text_columns_by_header_name():
    assert guides._text_columns(["Compliance Topic", "Context", "Key Rule", "Action", "Reference", "Status"]) == (
        2, {"principle": 3, "reference": 4, "status": 5})
    assert guides._text_columns(["Review item", "Planning requirement / check", "Drawing evidence", "Status"]) == (
        1, {"principle": 2, "reference": None, "status": 3})
    # "Sub-Requirement" is the sub-item column, never the rule
    assert guides._text_columns(["Compliance Item", "Sub-Requirement", "GNZ", "HDN"])[0] == 2
