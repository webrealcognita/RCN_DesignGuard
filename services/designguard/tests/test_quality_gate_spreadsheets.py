import csv
from pathlib import Path
from quality_gate import documents


def test_estimate_arithmetic_and_schedule(tmp_path):
    p=tmp_path/'estimates.csv'
    p.write_text('Item,Qty,Unit Rate,Amount\nWall framing,3,120,360\nWindow,2,250,490\n',encoding='utf8')
    assert documents.validate_document(p.read_bytes(),p.name)==1
    findings=documents.spreadsheet_checks({'path':str(p),'filename':p.name})
    assert any(x['type']=='estimate_arithmetic' and x['result']=='FAIL' for x in findings)
    s=tmp_path/'programme.csv'
    s.write_text('Activity,Start Date,Finish Date\nDrafting,2026-12-10,2026-12-08\n',encoding='utf8')
    findings=documents.spreadsheet_checks({'path':str(s),'filename':s.name})
    assert any(x['type']=='schedule_date_order' and x['result']=='FAIL' for x in findings)


def test_missing_approved_regional_rules_requires_review():
    findings=documents.region_pack_checks([],'Toll Brothers','TX / Dallas')
    assert findings[0]['result']=='REVIEW'
