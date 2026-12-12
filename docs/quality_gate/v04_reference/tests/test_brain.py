"""Offline contract and fail-closed tests; no API key or customer data required."""
import pytest
from pathlib import Path
from app import brain, ai_engine

JOB={'client':'Synthetic','region':'TEST','job_ref':'T1'}
TASK={'id':'t1','page':1,'source_file':'original.pdf','description':'Move door 250 mm east','evidence':'Redline','confidence':.95}
SAMPLES=Path(__file__).resolve().parents[1]/'sample_files'
ORIG=[{'id':'old','filename':'original.pdf','path':str(SAMPLES/'original_markup_DEMO.pdf')}]
REV=[{'id':'new','filename':'new.pdf','path':str(SAMPLES/'revised_DEMO.pdf')}]


def test_plan_requires_exact_task_coverage(monkeypatch):
    monkeypatch.setattr(ai_engine,'ai_json',lambda *a,**k:{'tasks':[],'scope_questions':[]})
    with pytest.raises(ValueError,match='exactly once'):brain.plan(JOB,[TASK])


def test_plan_valid_and_unknown_dependency(monkeypatch):
    entry={'task_id':'t1','discipline':'Architecture','action':'Move door per redline','acceptance':'Check dimension against original','dependencies':[],'clarification':'','risk':'MEDIUM'}
    monkeypatch.setattr(ai_engine,'ai_json',lambda *a,**k:{'tasks':[entry],'scope_questions':[]})
    assert brain.plan(JOB,[TASK])['tasks'][0]['acceptance']
    entry['dependencies']=['fake']
    with pytest.raises(ValueError,match='dependency'):brain.plan(JOB,[TASK])


def test_missing_original_or_revision_never_passes():
    assert ai_engine.verify_task(TASK,[],REV,4,JOB)['result']=='REVIEW'
    assert ai_engine.verify_task(TASK,ORIG,[],4,JOB)['result']=='REVIEW'


def test_critic_requires_two_sided_evidence(monkeypatch):
    def mock(prompt,images,schema,name):
        if name=='qa_verification':return {'result':'PASS','explanation':'first','evidence':'O:old:p1 and R:new:p1'}
        return {'result':'PASS','explanation':'second','evidence_ids':['R:new:p1'],'missing_evidence':[]}
    monkeypatch.setattr(ai_engine,'ai_json',mock)
    assert ai_engine.verify_task(TASK,ORIG,REV,4,JOB)['result']=='REVIEW'


def test_critic_cannot_upgrade_first_failure(monkeypatch):
    def mock(prompt,images,schema,name):
        if name=='qa_verification':return {'result':'FAIL','explanation':'contradiction','evidence':'original'}
        return {'result':'PASS','explanation':'second','evidence_ids':['O:old:p1','R:new:p1'],'missing_evidence':[]}
    monkeypatch.setattr(ai_engine,'ai_json',mock)
    assert ai_engine.verify_task(TASK,ORIG,REV,4,JOB)['result']=='FAIL'


def test_two_sided_pass_and_unknown_evidence(monkeypatch):
    refs=['O:old:p1','R:new:p1']
    def mock(prompt,images,schema,name):
        if name=='qa_verification':return {'result':'PASS','explanation':'first','evidence':'matching sheet evidence'}
        return {'result':'PASS','explanation':'second','evidence_ids':refs,'missing_evidence':[]}
    monkeypatch.setattr(ai_engine,'ai_json',mock)
    assert ai_engine.verify_task(TASK,ORIG,REV,4,JOB)['result']=='PASS'
    refs.append('R:invented:p1')
    assert ai_engine.verify_task(TASK,ORIG,REV,4,JOB)['result']=='REVIEW'


def test_handover_cannot_omit_open_findings(monkeypatch):
    monkeypatch.setattr(ai_engine,'ai_json',lambda *a,**k:{'summary':'Everything fine','risks':[],'handover':[]})
    with pytest.raises(ValueError,match='omitted'):brain.summary(JOB,[{'result':'REVIEW'}])


def test_bad_json_schema_rejected():
    with pytest.raises(ValueError):ai_engine.validate_schema({'result':'APPROVED','explanation':'x','evidence':'x'},ai_engine.VERIFY_SCHEMA)
    with pytest.raises(ValueError):ai_engine.validate_schema({'result':'PASS','explanation':'x','evidence':'x','approve':True},ai_engine.VERIFY_SCHEMA)
