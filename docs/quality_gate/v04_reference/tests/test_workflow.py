"""End-to-end no-key pilot workflow and mandatory release gates."""
import io
import os
import tempfile
from pathlib import Path
import fitz
from fastapi.testclient import TestClient

os.environ['RCN_DATA_DIR']=tempfile.mkdtemp(prefix='rcn_test_')
for k in ('OPENAI_API_KEY','SMTP_HOST','SMTP_FROM','RDMS_WEBHOOK_URL'):
    os.environ.pop(k,None)
from app.main import app


def pdf_bytes():
    d=fitz.open();p=d.new_page();p.insert_text((60,100),'REV A | SCALE 1:100 | FLOOR PLAN')
    p.insert_text((60,135),'REDLINE: Move bedroom 2 door opening 250 mm to the east.')
    a=p.add_text_annot((140,160),'Update W03 window width to 1200mm')
    a.update()
    raw=d.tobytes();d.close();return raw


def client(): return TestClient(app)


def req(c,method,url,role='admin',**kw):
    return c.request(method,url,headers={'X-Demo-User':role},**kw)


def test_fulllifecycle_qa_and_email_gates():
    with client() as c:
        r=req(c,'POST','/api/jobs',data={'client':'Simonds Homes','job_ref':'TEST-001',
            'name':'Synthetic demonstration','region':'VIC','requester_email':'test@example.com'},
            files=[('files',('markup.pdf',pdf_bytes(),'application/pdf'))])
        assert r.status_code==200,r.text
        jid=r.json()['id']
        # Cannot see or start this job before external client approval.
        assert req(c,'GET',f'/api/jobs/{jid}',role='draftsman').status_code==403
        assert not req(c,'GET','/api/jobs',role='draftsman').json()
        # Cannot start drafting without client authorisation.
        assert req(c,'POST',f'/api/jobs/{jid}/start').status_code==409
        scan=req(c,'POST',f'/api/jobs/{jid}/scan',json={'use_ai':False})
        assert scan.status_code==200,scan.text
        tasks=req(c,'GET',f'/api/jobs/{jid}').json()['tasks']
        assert len(tasks)==2,tasks
        r=req(c,'POST',f'/api/jobs/{jid}/request-approval',json={'note':'Please approve','reconciled':True})
        assert r.status_code==200,r.text
        link=r.json()['approval_link']
        assert req(c,'POST',f'/api/jobs/{jid}/start').status_code==409
        token=link.split('/')[-1]
        approved=c.post(f'/api/client/approve/{token}',json={'approved':True,'note':'Agreed'})
        assert approved.status_code==200
        assert req(c,'GET',f'/api/jobs/{jid}',role='draftsman').status_code==200
        assert req(c,'POST',f'/api/jobs/{jid}/start',role='draftsman').status_code==200
        first=tasks[0]['id']
        assert req(c,'POST',f'/api/jobs/{jid}/tasks/{first}/clock/start',role='draftsman').status_code==200
        assert req(c,'PATCH',f'/api/jobs/{jid}/tasks/{first}',role='draftsman',json={'done':True}).status_code==409
        assert req(c,'POST',f'/api/jobs/{jid}/tasks/{first}/clock/stop',role='draftsman').status_code==200
        for t in tasks:
            assert req(c,'PATCH',f'/api/jobs/{jid}/tasks/{t["id"]}',role='draftsman',json={'done':True,'evidence':'Page 1 has corrected layout'}).status_code==200
        # Revised drawing is mandatory, otherwise no QA transition.
        assert req(c,'POST',f'/api/jobs/{jid}/verify',json={'use_ai':False}).status_code==409
        assert req(c,'POST',f'/api/jobs/{jid}/revisions',role='draftsman',
                   files=[('files',('revised.pdf',pdf_bytes(),'application/pdf'))]).status_code==200
        # A second complete revision package supersedes the earlier one.
        assert req(c,'POST',f'/api/jobs/{jid}/revisions',role='draftsman',
                   files=[('files',('revised_current.pdf',pdf_bytes(),'application/pdf'))]).status_code==200
        revisions=req(c,'GET',f'/api/jobs/{jid}').json()['documents']
        assert {d['filename']:d['phase'] for d in revisions}['revised.pdf']=='superseded'
        assert {d['filename']:d['phase'] for d in revisions}['revised_current.pdf']=='revised'
        result=req(c,'POST',f'/api/jobs/{jid}/verify',json={'use_ai':False})
        assert result.status_code==200,result.text
        assert all(x['result']=='REVIEW' for x in result.json()['checks'] if x['task_id'])
        assert req(c,'POST',f'/api/jobs/{jid}/lead-decision',role='draftsman',json={'approved':True}).status_code==403
        assert req(c,'POST',f'/api/jobs/{jid}/lead-decision',role='lead',json={'approved':True,'note':'Reviewed'}).status_code==200
        assert req(c,'POST',f'/api/jobs/{jid}/qa-decision',role='quality',json={'approved':True,'note':'ok'}).status_code==409
        reviews={str(x['id']):'Synthetic test verification against original sheet' for x in req(c,'GET',f'/api/jobs/{jid}').json()['checks'] if x['result']=='REVIEW'}
        assert req(c,'POST',f'/api/jobs/{jid}/qa-decision',role='quality',json={'approved':True,'note':'All checked','review_evidence':reviews}).status_code==200
        release=req(c,'POST',f'/api/jobs/{jid}/notify-client',role='quality',json={'note':'Reviewed'})
        assert release.status_code==200
        assert release.json()['status']=='READY_TO_NOTIFY' # Cannot claim sent without SMTP
        report=req(c,'GET',f'/api/jobs/{jid}/report').json()
        assert len(report['tasks'])==2 and len(report['time_entries'])==1
        assert report['rdms_sync'][0]['status']=='PENDING'
        assert req(c,'GET',f'/api/rdms/export.csv').status_code==200
        assert 'TEST-001' in req(c,'GET',f'/api/jobs/{jid}/report.csv').text


def test_client_reject_and_ai_consent():
    with client() as c:
        r=req(c,'POST','/api/jobs',data={'client':'Toll Brothers','job_ref':'TEST-002',
            'name':'Synthetic demonstration','region':'TX','requester_email':'toll@example.com'},
            files=[('files',('markup.pdf',pdf_bytes(),'application/pdf'))])
        jid=r.json()['id']
        assert req(c,'POST',f'/api/jobs/{jid}/scan',json={'use_ai':True}).status_code==409
        assert req(c,'POST',f'/api/jobs/{jid}/scan',json={'use_ai':False}).status_code==200
        approval=req(c,'POST',f'/api/jobs/{jid}/request-approval',json={'note':'','reconciled':True}).json()
        token=approval['approval_link'].split('/')[-1]
        r=c.post(f'/api/client/approve/{token}',json={'approved':False,'note':'Wrong scope'})
        assert r.json()['status']=='INTAKE_REVIEW'
        assert req(c,'POST',f'/api/jobs/{jid}/start').status_code==409
        assert c.post(f'/api/client/approve/{token}',json={'approved':True,'note':''}).status_code==404
