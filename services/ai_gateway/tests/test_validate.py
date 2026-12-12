from app import prompts, validate


def test_clean_items_junk():
    raw = {"items": [{"description": "Move door 300mm", "evidence": "cloud", "location": "grid B", "confidence": 7},
                     "x", {"description": "  "}]}
    out = validate.clean_items(raw)
    assert len(out) == 1 and out[0]["confidence"] == 1.0
    assert validate.clean_items("not a dict") == []
    big = {"items": [{"description": "Move door", "evidence": "", "location": "", "confidence": 0.5}] * 400}
    assert len(validate.clean_items(big)) == 30


def test_clean_items_caps_and_bad_confidence():
    out = validate.clean_items({"items": [{"description": "d" * 900, "evidence": "e" * 900,
                                           "location": "l" * 900, "confidence": "high"}]})
    assert len(out[0]["description"]) == 500 and len(out[0]["evidence"]) == 500
    assert len(out[0]["location"]) == 200 and out[0]["confidence"] == 0.5


def test_clean_check_unknown_result():
    assert validate.clean_check({"result": "MAYBE"}, ["O", "R1"]) == {
        "result": "REVIEW", "explanation": "", "evidence": []}
    out = validate.clean_check({"result": "PASS", "explanation": "x", "evidence": [
        {"image": "R9", "note": "n"}, {"image": "O", "note": "n"}]}, ["O", "R1"])
    assert out["evidence"] == [{"image": "O", "note": "n"}]
    assert validate.clean_check("junk", ["O"])["result"] == "REVIEW"


def _c(result, *imgs):
    return {"result": result, "explanation": "", "evidence": [{"image": i, "note": ""} for i in imgs]}


def test_combine():
    both = _c("PASS", "O", "R1")
    assert validate.combine(both, both) == "PASS"
    assert validate.combine(both, _c("FAIL")) == "FAIL"
    assert validate.combine(_c("REVIEW"), both) == "REVIEW"
    assert validate.combine(_c("PASS", "O"), both) == "REVIEW"
    assert validate.two_sided(both) and not validate.two_sided(_c("PASS", "R1"))


def test_prompts():
    assert "untrusted" in prompts.SYSTEM
    assert "page 2" in prompts.read_prompt("a.pdf", 2)
    p = prompts.second_prompt("Move door", ["O", "R1"])
    assert "Move door" in p and "O" in p and "R1" in p
    assert prompts.CHECK_SCHEMA["properties"]["result"]["enum"] == ["PASS", "FAIL", "REVIEW"]
    assert prompts.READ_SCHEMA["additionalProperties"] is False
