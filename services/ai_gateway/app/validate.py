"""Clean model output and combine the two independent checks. AI never raises a result to PASS alone."""

RESULTS = ("PASS", "FAIL", "REVIEW")
_RANK = {"PASS": 0, "REVIEW": 1, "FAIL": 2}


def _text(v: object, cap: int) -> str:
    return v.strip()[:cap] if isinstance(v, str) else ""


def clean_items(raw: object, max_items: int = 30) -> list[dict]:
    items = raw.get("items") if isinstance(raw, dict) else None
    out: list[dict] = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        desc = _text(it.get("description"), 500)
        if len(desc) < 3:
            continue
        conf = it.get("confidence")
        conf = 0.5 if isinstance(conf, bool) or not isinstance(conf, (int, float)) or conf != conf \
            else max(0.0, min(1.0, float(conf)))
        out.append({"description": desc, "evidence": _text(it.get("evidence"), 500),
                    "location": _text(it.get("location"), 200), "confidence": conf})
        if len(out) >= max_items:
            break
    return out


def clean_check(raw: object, labels: list[str]) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    result = raw.get("result")
    evidence = []
    for e in raw.get("evidence") if isinstance(raw.get("evidence"), list) else []:
        if isinstance(e, dict) and e.get("image") in labels:
            evidence.append({"image": e["image"], "note": _text(e.get("note"), 300)})
    return {"result": result if result in RESULTS else "REVIEW",
            "explanation": _text(raw.get("explanation"), 1000), "evidence": evidence[:10]}


def two_sided(check: dict) -> bool:
    images = {e["image"] for e in check.get("evidence", [])}
    return "O" in images and any(i.startswith("R") for i in images)


def combine(first: dict, second: dict) -> str:
    result = max(first["result"], second["result"], key=_RANK.__getitem__)
    if result == "PASS" and not (two_sided(first) and two_sided(second)):
        return "REVIEW"
    return result
