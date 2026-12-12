"""RCN AI Quality Gate v0.1: functional, LOCAL-ONLY proof of concept.
The X-Demo-User header is intentionally not real authentication.
"""
import csv
import hashlib
import io
import json
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from contextlib import asynccontextmanager
from typing import Literal
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Header, Query
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from dotenv import load_dotenv
load_dotenv()
from . import db as database
from . import ai_engine, documents, services, brain

USERS = {'admin':'admin','intake':'intake','draftsman':'drafter','lead':'lead','quality':'qa'}
BASE = Path(__file__).parent

@asynccontextmanager
async def lifecycle(app):
    database.init()
    yield

app = FastAPI(title='RCN AI Quality Gate',version='0.4.0',lifespan=lifecycle)
app.mount('/static',StaticFiles(directory=BASE / 'static'),name='static')


def identity(x_demo_user: str|None):
    user=x_demo_user or 'admin'
    if user not in USERS: raise HTTPException(401,'Unknown demo user')
    return user,USERS[user]


def can_view(role, status):
    # Draftsperson cannot see a job until the EXTERNAL CLIENT approved its scope.
    return role!='drafter' or status not in ('INTAKE_REVIEW','AWAITING_CLIENT_APPROVAL')


def authorize(who, permitted):
    name, role=identity(who)
    if role!='admin' and role not in permitted: raise HTTPException(403,'Your role cannot perform this action')
    return name


def getjob(conn,jid):
    data=database.row(conn,'SELECT * FROM jobs WHERE id=?',(jid,))
    if not data: raise HTTPException(404,'Job not found')
    return data


def require_status(job,*statuses):
    if job['status'] not in statuses:
        raise HTTPException(409, f"Job is {job['status']}; required: {', '.join(statuses)}")


def check_task(conn,jid,tid):
    task=database.row(conn,'SELECT * FROM tasks WHERE id=? AND job_id=?',(tid,jid))
    if not task: raise HTTPException(404,'Task not found')
    return task


def uuid4(): return uuid.uuid4().hex

def save_brain(c,jid,kind,payload):
    c.execute('INSERT INTO brain_artifacts(job_id,kind,model,prompt_version,payload,created_at) VALUES(?,?,?,?,?,?)',
              (jid,kind,ai_engine.model(),brain.PROMPT_VERSION,json.dumps(payload),database.utcnow()))

def brain_records(c,jid):
    records=database.rows(c,'SELECT * FROM brain_artifacts WHERE job_id=? ORDER BY id DESC',(jid,))
    return [{**r,'payload':json.loads(r['payload'])} for r in records]

def invalidate_plan(c,jid):
    c.execute("DELETE FROM brain_artifacts WHERE job_id=? AND kind='task_plan'",(jid,))


class ManualTask(BaseModel):
    page: int = Field(ge=1,le=1000)
    description: str = Field(min_length=3,max_length=2000)
    evidence: str = Field(default='Manually entered by intake reviewer',max_length=1500)
    source_file: str = Field(default='Client instruction',max_length=250)

class Note(BaseModel):
    note: str = Field(default='',max_length=3000)

class IntakeApprovalRequest(BaseModel):
    note: str = Field(default='',max_length=3000)
    reconciled: bool = False

class Decision(BaseModel):
    approved: bool
    review_evidence: dict[str,str] = Field(default_factory=dict)
    note: str = Field(default='',max_length=3000)

class CheckTask(BaseModel):
    done: bool
    evidence: str = Field(default='',max_length=2000)

class ScanRequest(BaseModel):
    use_ai: bool = False

class VerifyRequest(BaseModel):
    use_ai: bool = False

@app.get('/')
def home(): return FileResponse(BASE/'static'/'index.html')

@app.get('/api/config')
def config():
    return {'ai_configured':ai_engine.available(),'ai_model':ai_engine.model(),
            'rdms_live_configured':bool(os.getenv('RDMS_WEBHOOK_URL')),
            'smtp_configured':bool(os.getenv('SMTP_HOST') and os.getenv('SMTP_FROM')),
            'users':USERS,'local_pilot_only':True}

@app.get('/api/jobs')
def list_jobs(x_demo_user: str|None=Header(default=None)):
    _,role=identity(x_demo_user)
    with database.connect() as c:
        alljobs=database.rows(c,'SELECT * FROM jobs ORDER BY created_at DESC')
        alljobs=[j for j in alljobs if can_view(role,j['status'])]
        for j in alljobs:
            j['task_count']=database.row(c,'SELECT COUNT(*) AS n FROM tasks WHERE job_id=?',(j['id'],))['n']
            j.pop('client_token_hash',None)
        return alljobs

@app.post('/api/jobs')
async def create_job(client: str=Form(...),job_ref: str=Form(...),name: str=Form(...),
                     region: str=Form(...),requester_email: str=Form(...),
                     rdms_job_id: str=Form(''),due_at: str=Form(''),
                     ai_consent: bool=Form(False),files: list[UploadFile]=File(...),
                     x_demo_user: str|None=Header(default=None)):
    user=authorize(x_demo_user,('intake','lead'))
    if not files or len(files)>12: raise HTTPException(400,'Supply 1–12 source files')
    for value in (client,job_ref,name,region):
        if not value.strip() or len(value)>150: raise HTTPException(400,'Required fields must be 1–150 characters')
    if not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+',requester_email.strip()):
        raise HTTPException(400,'Enter a valid client email')
    prepared=[]
    for upload in files:
        data=await upload.read(documents.MAX_FILE_BYTES+1)
        filename=Path(upload.filename or 'file').name[:200]
        try: pages=documents.validate_document(data,filename)
        except ValueError as exc: raise HTTPException(400,f'{filename}: {exc}')
        prepared.append((filename,data,pages))
    if len({n.casefold() for n,_,_ in prepared})!=len(prepared):raise HTTPException(400,'Source filenames must be unique')
    jid=uuid4()
    storage=database.root()/'documents'/jid
    storage.mkdir(parents=True,exist_ok=True)
    with database.connect() as c:
        c.execute('''INSERT INTO jobs(id,client,job_ref,name,region,requester_email,rdms_job_id,due_at,status,
                     ai_consent,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)''',
                  (jid,client.strip(),job_ref.strip(),name.strip(),region.strip(),requester_email.strip(),
                   rdms_job_id.strip(),due_at.strip(),'INTAKE_REVIEW',int(ai_consent),user,database.utcnow()))
        for filename,data,pages in prepared:
            docid=uuid4(); path=storage/(docid+Path(filename).suffix.lower())
            path.write_bytes(data)
            c.execute('''INSERT INTO documents(id,job_id,phase,filename,path,sha256,pages,uploaded_at)
                         VALUES(?,?,?,?,?,?,?,?)''',
                      (docid,jid,'original',filename,str(path),hashlib.sha256(data).hexdigest(),pages,database.utcnow()))
        database.audit(c,jid,user,'job_created',{'client':client,'files':[n for n,_,_ in prepared],
                                                 'ai_consent':ai_consent})
    # Screen the document as it arrives (safe rules/annotations first).
    # Explicit client AI permission enables automatic visual AI extraction if configured.
    automatic_ai=bool(ai_consent and ai_engine.available())
    try:
        result=scan(jid,ScanRequest(use_ai=automatic_ai),x_demo_user=x_demo_user)
    except HTTPException as exc:
        result=scan(jid,ScanRequest(use_ai=False),x_demo_user=x_demo_user)
        with database.connect() as c:
            database.audit(c,jid,'system','automatic_ai_failed',{'detail':str(exc.detail)[:200]})
    return {'id':jid,'status':'INTAKE_REVIEW','automatic_scan':result}

@app.get('/api/jobs/{jid}')
def detail(jid:str,x_demo_user:str|None=Header(default=None)):
    _,role=identity(x_demo_user)
    with database.connect() as c:
        j=getjob(c,jid)
        if not can_view(role,j['status']): raise HTTPException(403,'Drafting is locked pending client approval')
        j.pop('client_token_hash',None)
        tasks=database.rows(c,'SELECT * FROM tasks WHERE job_id=? ORDER BY page,created_at',(jid,))
        docs=database.rows(c,'SELECT id,phase,filename,sha256,pages,uploaded_at FROM documents WHERE job_id=?',(jid,))
        checks=database.rows(c,'SELECT * FROM checks WHERE job_id=? ORDER BY id DESC',(jid,))
        entries=database.rows(c,'SELECT * FROM time_entries WHERE job_id=? ORDER BY started_at DESC',(jid,))
        events=database.rows(c,'SELECT * FROM events WHERE job_id=? ORDER BY id DESC LIMIT 80',(jid,))
        notifications=database.rows(c,'SELECT * FROM notifications WHERE job_id=? ORDER BY created_at DESC',(jid,))
        rdms=database.rows(c,'SELECT id,status,error,created_at,synced_at FROM rdms_sync WHERE job_id=?',(jid,))
        active=any(e['ended_at'] is None for e in entries)
        return {'job':j,'tasks':tasks,'documents':docs,'checks':checks,
                'time_entries':entries,'events':events,'notifications':notifications,
                'rdms':rdms,'brain_artifacts':brain_records(c,jid),'active_clock':active,
                'minutes_total':round(sum(e['minutes'] or 0 for e in entries),2)}

@app.get('/api/documents/{docid}')
def download_doc(docid:str,x_demo_user:str|None=Header(default=None)):
    _,role=identity(x_demo_user)
    with database.connect() as c:
        d=database.row(c,'SELECT * FROM documents WHERE id=?',(docid,))
        if not d: raise HTTPException(404,'File not found')
        j=getjob(c,d['job_id'])
        if not can_view(role,j['status']): raise HTTPException(403,'Client approval required')
        return FileResponse(d['path'], filename=d['filename'])

@app.post('/api/jobs/{jid}/scan')
def scan(jid:str,params:ScanRequest,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('intake','lead'))
    with database.connect() as c:
        j=getjob(c,jid); require_status(j,'INTAKE_REVIEW')
        docs=database.rows(c,'SELECT * FROM documents WHERE job_id=? AND phase=?',(jid,'original'))
        if params.use_ai and (not j['ai_consent'] or not ai_engine.available()):
            raise HTTPException(409,'AI requires explicit client processing consent and OPENAI_API_KEY')
        # Do not discard human-entered tasks during rescan.
        c.execute("DELETE FROM tasks WHERE job_id=? AND kind!='manual'",(jid,))
        items=[]; totalpages=sum(d['pages'] for d in docs if Path(d['path']).suffix.lower() in ('.pdf','.jpg','.jpeg','.png')); scannedpages=0
        cap=int(os.getenv('RCN_AI_MAX_PAGES','12'))
        if cap<1: cap=1
        for d in docs:
            _,detected=documents.pdf_data(d['path'])
            for i in detected: items.append({**i,'source_file':d['filename']})
            if params.use_ai and Path(d['path']).suffix.lower() in ('.pdf','.jpg','.jpeg','.png'):
                try:
                    ai_items=ai_engine.extract_redlines(d['path'],min(cap,d['pages']))
                except Exception as exc:
                    raise HTTPException(502,'AI scan failed; no changes saved: '+str(exc)[:180])
                items += [{**i,'source_file':d['filename']} for i in ai_items]
                scannedpages += min(cap,d['pages'])
        invalidate_plan(c,jid)
        seen=set(); count=0
        for item in items:
            key=(item['source_file'].casefold(),item['page'],re.sub(r'\W+','',item['description'].casefold())[:100])
            if key in seen: continue
            seen.add(key)
            c.execute('''INSERT INTO tasks(id,job_id,page,source_file,description,evidence,confidence,kind,status,created_at)
                         VALUES(?,?,?,?,?,?,?,?,?,?)''',
                      (uuid4(),jid,int(item['page']),item['source_file'],item['description'][:2000],
                       item['evidence'][:1500],item['confidence'],item['kind'],'open',database.utcnow()))
            count+=1
        coverage=(f'AI visually scanned {scannedpages}/{totalpages} pages; PDF annotation/text extraction across all PDF pages; '
                  'human reconciliation of ALL original pages mandatory.' if params.use_ai else
                  f'PDF annotations and explicit change text checked across available {totalpages} pages; '
                  'unembedded/handwritten visual redlines were NOT detected; manual review mandatory.')
        mode='AI_PLUS_RULES' if params.use_ai else 'RULES_ONLY'
        if params.use_ai:
            current_tasks=database.rows(c,'SELECT * FROM tasks WHERE job_id=? ORDER BY page',(jid,))
            if current_tasks:
                try:save_brain(c,jid,'task_plan',brain.plan(j,current_tasks))
                except Exception as exc:
                    database.audit(c,jid,user,'ai_plan_unavailable',{'detail':str(exc)[:180]})
                    coverage += ' | AI task planning unavailable; human intake review required.'
        c.execute('UPDATE jobs SET scanned_at=?,scan_mode=?,scan_coverage=? WHERE id=?',
                  (database.utcnow(),mode,coverage,jid))
        database.audit(c,jid,user,'redlines_scanned',{'extracted':count,'mode':mode,'coverage':coverage})
    return {'extracted':count,'mode':mode,'coverage':coverage}

@app.post('/api/jobs/{jid}/tasks')
def add_task(jid:str,data:ManualTask,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('intake','lead'))
    with database.connect() as c:
        j=getjob(c,jid); require_status(j,'INTAKE_REVIEW')
        invalidate_plan(c,jid)
        tid=uuid4()
        c.execute('''INSERT INTO tasks(id,job_id,page,source_file,description,evidence,confidence,kind,status,created_at)
                     VALUES(?,?,?,?,?,?,?,?,?,?)''',
                  (tid,jid,data.page,data.source_file,data.description,data.evidence,1.0,'manual','open',database.utcnow()))
        database.audit(c,jid,user,'task_added',{'id':tid,'description':data.description})
    return {'id':tid}

@app.delete('/api/jobs/{jid}/tasks/{tid}')
def remove_task(jid:str,tid:str,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('intake','lead'))
    with database.connect() as c:
        require_status(getjob(c,jid),'INTAKE_REVIEW')
        check_task(c,jid,tid)
        invalidate_plan(c,jid)
        c.execute('DELETE FROM tasks WHERE id=?',(tid,))
        database.audit(c,jid,user,'task_removed',{'task_id':tid})
    return {'ok':True}

@app.post('/api/jobs/{jid}/brain/plan')
def regenerate_plan(jid:str,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('intake','lead'))
    with database.connect() as c:
        j=getjob(c,jid);require_status(j,'INTAKE_REVIEW')
        if not j['ai_consent'] or not ai_engine.available():raise HTTPException(409,'AI requires consent and API key')
        tasks=database.rows(c,'SELECT * FROM tasks WHERE job_id=? ORDER BY page',(jid,))
        if not tasks:raise HTTPException(409,'No tasks to plan')
        try: result=brain.plan(j,tasks)
        except Exception as exc:raise HTTPException(502,'AI plan unavailable: '+str(exc)[:180])
        invalidate_plan(c,jid);save_brain(c,jid,'task_plan',result)
        database.audit(c,jid,user,'ai_task_plan_generated',{'task_count':len(tasks)})
        return result

@app.post('/api/jobs/{jid}/request-approval')
def approval_request(jid:str,body:IntakeApprovalRequest,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('intake','lead'))
    if not body.reconciled: raise HTTPException(409,'Intake reviewer must attest all source pages were visually reconciled')
    with database.connect() as c:
        j=getjob(c,jid); require_status(j,'INTAKE_REVIEW')
        if not j['scanned_at']:
            raise HTTPException(409,'Run the intake scan before approval submission')
        tasks=database.rows(c,'SELECT * FROM tasks WHERE job_id=? ORDER BY page',(jid,))
        if not tasks: raise HTTPException(409,'At least one actionable redline is required')
        token=secrets.token_urlsafe(36)
        expiry=(datetime.now(timezone.utc)+timedelta(days=14)).isoformat()
        c.execute('UPDATE jobs SET status=?,client_token_hash=?,client_token_expiry=? WHERE id=?',
                  ('AWAITING_CLIENT_APPROVAL',hashlib.sha256(token.encode()).hexdigest(),expiry,jid))
        link=os.getenv('RCN_BASE_URL','http://127.0.0.1:8000').rstrip('/')+'/client/approve/'+token
        summary='\n'.join(f"{i+1}. Sheet {t['page']}: {t['description']}" for i,t in enumerate(tasks))
        scope_digest=hashlib.sha256(summary.encode()).hexdigest()
        text=(f"RCN change-control approval required\nClient: {j['client']}\nJob: {j['job_ref']}\n"
              f"Region: {j['region']}\nScope checksum: {scope_digest[:16]}\n\nRequested changes:\n{summary}\n\n"
              f"Please open the secure approval link and approve or reject the task list BEFORE drafting begins:\n{link}\n\n"
              f"Intake reviewer note: {body.note}\n")
        notification=services.enqueue_email(c,jid,'client_approval',j['requester_email'],
                                              f"ACTION REQUIRED: Approve redlines — {j['job_ref']}",text)
        database.audit(c,jid,user,'approval_requested',{'task_count':len(tasks),'scope_sha256':scope_digest,'all_pages_reconciled':True,'email_status':notification['status']})
        return {'status':'AWAITING_CLIENT_APPROVAL','approval_link':link,'notification':notification}


def token_job(c,token):
    hashed=hashlib.sha256(token.encode()).hexdigest()
    j=database.row(c,'SELECT * FROM jobs WHERE client_token_hash=?',(hashed,))
    if not j: raise HTTPException(404,'Approval link invalid')
    if not j['client_token_expiry'] or datetime.fromisoformat(j['client_token_expiry']) < datetime.now(timezone.utc):
        raise HTTPException(410,'Approval link expired')
    return j

@app.get('/client/approve/{token}',response_class=HTMLResponse)
def client_page(token:str):
    from html import escape
    with database.connect() as c:
        j=token_job(c,token)
        tasks=database.rows(c,'SELECT page,description FROM tasks WHERE job_id=? ORDER BY page',(j['id'],))
    list_html=''.join(f'<li><strong>Sheet {x["page"]}</strong> — {escape(x["description"])}</li>' for x in tasks)
    state=escape(j['status'])
    return HTMLResponse(f'''<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>RCN Client Redline Approval</title><style>body{{font:16px system-ui;max-width:760px;margin:40px auto;padding:20px;color:#16221a}}
    h1{{color:#168443}}li{{padding:10px}}button{{padding:12px 22px;border:0;color:white;background:#13773f;cursor:pointer}}
    .no{{background:#9d3232}}textarea{{width:95%;min-height:90px;padding:10px;margin:12px 0}}</style></head>
    <body><h1>RCN · Client Redline Approval</h1><p>Job <b>{escape(j['job_ref'])}</b> · {escape(j['client'])} · {escape(j['region'])}</p>
    <p><b>Status:</b> {state}</p><p>Confirm the scope of changes. Approval authorises RCN to begin drafting; it is NOT a technical compliance certification.</p>
    <ol>{list_html}</ol><label>Comment / clarification<textarea id="note" placeholder="Optional comment"></textarea></label>
    <button onclick="decide(true)">Approve changes</button> <button class="no" onclick="decide(false)">Reject / request clarification</button>
    <p id="result"></p><script>async function decide(approved){{if(!confirm(approved?'Approve this change list?':'Reject this change list?'))return;
    const r=await fetch('/api/client/approve/{token}',{{method:'POST',headers:{{'Content-Type':'application/json'}},body:JSON.stringify({{approved,note:document.getElementById('note').value}})}});
    const j=await r.json();document.getElementById('result').innerText=r.ok?'Decision recorded. You may close this page.':(j.detail||'Failed');if(r.ok)document.querySelectorAll('button').forEach(x=>x.disabled=true);}}</script></body></html>''')

@app.post('/api/client/approve/{token}')
def client_decide(token:str,body:Decision):
    with database.connect() as c:
        j=token_job(c,token); require_status(j,'AWAITING_CLIENT_APPROVAL')
        status='APPROVED_FOR_DRAFTING' if body.approved else 'INTAKE_REVIEW'
        c.execute('UPDATE jobs SET status=?,client_approved_at=?,client_token_hash=NULL,client_token_expiry=NULL WHERE id=?',
                  (status,database.utcnow() if body.approved else None,j['id']))
        database.audit(c,j['id'],'external_client','approved_redlines' if body.approved else 'rejected_redlines',{'note':body.note})
    return {'status':status}

@app.post('/api/jobs/{jid}/start')
def start_job(jid:str,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('drafter','lead'))
    with database.connect() as c:
        require_status(getjob(c,jid),'APPROVED_FOR_DRAFTING')
        c.execute('UPDATE jobs SET status=? WHERE id=?',('IN_PROGRESS',jid))
        database.audit(c,jid,user,'drafting_started')
    return {'status':'IN_PROGRESS'}

@app.post('/api/jobs/{jid}/tasks/{tid}/clock/start')
def clock_start(jid:str,tid:str,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('drafter','lead'))
    with database.connect() as c:
        require_status(getjob(c,jid),'IN_PROGRESS')
        task=check_task(c,jid,tid)
        if task['status']=='done': raise HTTPException(409,'This task is already complete')
        active=database.row(c,'SELECT id FROM time_entries WHERE actor=? AND ended_at IS NULL',(user,))
        if active: raise HTTPException(409,'Stop your other active timer before starting a new one')
        tid_time=uuid4()
        c.execute('''INSERT INTO time_entries(id,job_id,task_id,actor,started_at) VALUES(?,?,?,?,?)''',
                  (tid_time,jid,tid,user,database.utcnow()))
        database.audit(c,jid,user,'timer_started',{'task_id':tid,'time_entry_id':tid_time})
        return {'time_entry_id':tid_time,'status':'RUNNING'}

@app.post('/api/jobs/{jid}/tasks/{tid}/clock/stop')
def clock_stop(jid:str,tid:str,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('drafter','lead'))
    with database.connect() as c:
        j=getjob(c,jid); require_status(j,'IN_PROGRESS')
        task=check_task(c,jid,tid)
        t=database.row(c,'SELECT * FROM time_entries WHERE job_id=? AND task_id=? AND actor=? AND ended_at IS NULL',
                       (jid,tid,user))
        if not t: raise HTTPException(409,'No running timer for this task')
        now=database.utcnow()
        minutes=max(0,round((datetime.fromisoformat(now)-datetime.fromisoformat(t['started_at'])).total_seconds()/60,3))
        c.execute('UPDATE time_entries SET ended_at=?,minutes=? WHERE id=?',(now,minutes,t['id']))
        services.queue_rdms(c,j,task,{**t,'ended_at':now,'minutes':minutes})
        database.audit(c,jid,user,'timer_stopped',{'task_id':tid,'minutes':minutes})
        return {'minutes':minutes}

@app.patch('/api/jobs/{jid}/tasks/{tid}')
def task_done(jid:str,tid:str,body:CheckTask,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('drafter','lead'))
    with database.connect() as c:
        require_status(getjob(c,jid),'IN_PROGRESS')
        check_task(c,jid,tid)
        if body.done:
            active=database.row(c,'SELECT id FROM time_entries WHERE task_id=? AND ended_at IS NULL',(tid,))
            if active: raise HTTPException(409,'Stop task timer before checking off work')
        c.execute('''UPDATE tasks SET status=?,verification=?,completed_at=?,completed_by=? WHERE id=?''',
                  ('done' if body.done else 'open',body.evidence,database.utcnow() if body.done else None,
                   user if body.done else None,tid))
        database.audit(c,jid,user,'task_checked' if body.done else 'task_reopened',{'task_id':tid,'evidence':body.evidence})
    return {'done':body.done}

@app.post('/api/jobs/{jid}/revisions')
async def upload_revision(jid:str,files:list[UploadFile]=File(...),x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('drafter','lead'))
    with database.connect() as c:
        require_status(getjob(c,jid),'IN_PROGRESS')
    if not files or len(files)>12: raise HTTPException(400,'Supply 1–12 revised files')
    prepared=[]
    for f in files:
        filename=Path(f.filename or 'file').name[:200]
        data=await f.read(documents.MAX_FILE_BYTES+1)
        try: pages=documents.validate_document(data,filename)
        except ValueError as exc: raise HTTPException(400,str(exc))
        prepared.append((filename,data,pages))
    if len({n.casefold() for n,_,_ in prepared})!=len(prepared):raise HTTPException(400,'Revision filenames must be unique')
    with database.connect() as c:
        c.execute('BEGIN IMMEDIATE')
        require_status(getjob(c,jid),'IN_PROGRESS')
        c.execute("UPDATE documents SET phase='superseded' WHERE job_id=? AND phase='revised'",(jid,))
        c.execute("DELETE FROM checks WHERE job_id=?",(jid,))
        c.execute("DELETE FROM brain_artifacts WHERE job_id=? AND kind='handover'",(jid,))
        for filename,data,pages in prepared:
            docid=uuid4();path=database.root()/'documents'/jid/(docid+Path(filename).suffix.lower())
            path.write_bytes(data)
            c.execute('''INSERT INTO documents(id,job_id,phase,filename,path,sha256,pages,uploaded_at)
                         VALUES(?,?,?,?,?,?,?,?)''',
                      (docid,jid,'revised',filename,str(path),hashlib.sha256(data).hexdigest(),pages,database.utcnow()))
        database.audit(c,jid,user,'revisions_uploaded',{'files':[name for name,_,_ in prepared]})
    return {'uploaded':len(prepared)}

@app.post('/api/jobs/{jid}/verify')
def verify(jid:str,body:VerifyRequest,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('drafter','lead','qa'))
    with database.connect() as c:
        c.execute('BEGIN IMMEDIATE')
        j=getjob(c,jid); require_status(j,'IN_PROGRESS')
        tasks=database.rows(c,'SELECT * FROM tasks WHERE job_id=?',(jid,))
        if not tasks or any(t['status']!='done' for t in tasks):
            raise HTTPException(409,'Every client-approved task must be checked off')
        if database.row(c,'SELECT id FROM time_entries WHERE job_id=? AND ended_at IS NULL',(jid,)):
            raise HTTPException(409,'Stop all task timers before verification')
        revised=database.rows(c,"SELECT * FROM documents WHERE job_id=? AND phase='revised'",(jid,))
        originals=database.rows(c,"SELECT * FROM documents WHERE job_id=? AND phase='original'",(jid,))
        if not revised: raise HTTPException(409,'Upload revised drawings first')
        if body.use_ai and (not j['ai_consent'] or not ai_engine.available()):
            raise HTTPException(409,'AI requires client consent and configured OpenAI API key')
        # Compute everything before replacing old results, to preserve prior QA if provider fails.
        checks=[]
        for f in documents.rules(revised,j['client'],j['region']):
            checks.append({'task_id':None,'check_type':f['type'],'result':f['result'],
                           'explanation':f['explanation'],'evidence':'','model':'deterministic'})
        original_hashes={d['sha256'] for d in originals}
        for d in revised:
            if d['sha256'] in original_hashes:
                checks.append({'task_id':None,'check_type':'unchanged_original','result':'REVIEW','explanation':f"{d['filename']} is byte-identical to an original file. Confirm whether it is legitimately unchanged.",'evidence':d['sha256'],'model':'deterministic'})
        for t in tasks:
            if body.use_ai:
                try:
                    res=ai_engine.verify_task(t,originals,revised,int(os.getenv('RCN_AI_MAX_PAGES','12')),job=j)
                except Exception as exc:
                    raise HTTPException(502,'AI verification failed; no prior results replaced: '+str(exc)[:150])
                result=res['result']; explanation=res['explanation']; evidence=res['evidence']; method=ai_engine.model()
            else:
                result='REVIEW'; explanation='Automated visual comparison not run. Qualified checker must compare revised drawings with the original client redlines.'
                evidence='';method='manual_required'
            checks.append({'task_id':t['id'],'check_type':'redline_verification','result':result,
                           'explanation':explanation,'evidence':evidence,'model':method})
        c.execute('DELETE FROM checks WHERE job_id=?',(jid,))
        for x in checks:
            c.execute('''INSERT INTO checks(job_id,task_id,check_type,result,explanation,evidence,model,created_at)
                         VALUES(?,?,?,?,?,?,?,?)''',
                      (jid,x['task_id'],x['check_type'],x['result'],x['explanation'],x['evidence'],x['model'],database.utcnow()))
        c.execute("DELETE FROM brain_artifacts WHERE job_id=? AND kind='handover'",(jid,))
        if body.use_ai:
            try:save_brain(c,jid,'handover',brain.summary(j,checks))
            except Exception as exc:database.audit(c,jid,user,'ai_handover_unavailable',{'detail':str(exc)[:180]})
        c.execute('UPDATE jobs SET status=? WHERE id=?',('READY_FOR_LEAD',jid))
        lead_email=os.getenv('RCN_TEAM_LEAD_EMAIL','')
        notif=services.enqueue_email(c,jid,'lead_review',lead_email,
                    f'RCN Completion Report / Lead review — {j["job_ref"]}',
                    f'Job {j["job_ref"]} ({j["client"]}) is ready for team leader review.\n'
                    f'Tasks: {len(tasks)}; AI verification: {body.use_ai}; Checks: {len(checks)}\n'
                    f'Report: {os.getenv("RCN_BASE_URL","http://127.0.0.1:8000")}/api/jobs/{jid}/report\n'
                    'Please inspect files, redlines, and work items before sign-off.')
        database.audit(c,jid,user,'verification_requested',{'checks':len(checks),'ai':body.use_ai})
        return {'status':'READY_FOR_LEAD','checks':checks,'notification':notif}

@app.post('/api/jobs/{jid}/lead-decision')
def lead_decide(jid:str,body:Decision,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('lead',))
    with database.connect() as c:
        j=getjob(c,jid);require_status(j,'READY_FOR_LEAD')
        if body.approved:
            failure=database.row(c,"SELECT id FROM checks WHERE job_id=? AND result='FAIL' LIMIT 1",(jid,))
            if failure: raise HTTPException(409,'Unresolved FAIL check: return to drafter or rerun verification')
        status='READY_FOR_QA' if body.approved else 'IN_PROGRESS'
        c.execute('UPDATE jobs SET status=?,lead_approved_at=? WHERE id=?',
                  (status,database.utcnow() if body.approved else None,jid))
        database.audit(c,jid,user,'lead_approved' if body.approved else 'lead_returned',{'note':body.note})
    return {'status':status}

@app.post('/api/jobs/{jid}/qa-decision')
def qa_decide(jid:str,body:Decision,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('qa',))
    with database.connect() as c:
        j=getjob(c,jid);require_status(j,'READY_FOR_QA')
        if body.approved:
            if database.row(c,"SELECT id FROM checks WHERE job_id=? AND result='FAIL' LIMIT 1",(jid,)):
                raise HTTPException(409,'FAIL checks require correction and re-verification')
            reviews=database.rows(c,"SELECT id FROM checks WHERE job_id=? AND result='REVIEW'",(jid,))
            required={str(r['id']) for r in reviews}
            if set(body.review_evidence)!=required or any(len(v.strip())<12 for v in body.review_evidence.values()):
                raise HTTPException(409,'Provide specific human verification evidence for every REVIEW finding (at least 12 characters each)')
        status='READY_TO_NOTIFY' if body.approved else 'IN_PROGRESS'
        c.execute('UPDATE jobs SET status=?,qa_approved_at=?,lead_approved_at=? WHERE id=?',
                  (status,database.utcnow() if body.approved else None,
                   j['lead_approved_at'] if body.approved else None,jid))
        database.audit(c,jid,user,'qa_approved' if body.approved else 'qa_returned',{'note':body.note,'review_evidence':body.review_evidence if body.approved else {}})
    return {'status':status}

@app.post('/api/jobs/{jid}/notify-client')
def notify_client(jid:str,body:Note,x_demo_user:str|None=Header(default=None)):
    user=authorize(x_demo_user,('qa','lead'))
    with database.connect() as c:
        j=getjob(c,jid);require_status(j,'READY_TO_NOTIFY')
        report=make_report(c,jid)
        summary='\n'.join(f"- Sheet {t['page']}: {t['description']} — completed" for t in report['tasks'])
        content=(f"Dear client,\n\nThe approved revision work is complete and has passed RCN team leader and QA/QC review.\n\n"
                 f"Client: {j['client']}\nJob: {j['job_ref']}\nRegion: {j['region']}\n"
                 f"Completed items ({len(report['tasks'])}):\n{summary}\n\n"
                 "Our QA/QC review is an internal documentation-control process; it does not substitute for statutory certification.\n"
                 f"Additional note: {body.note}\n\nRegards,\nRealcognita")
        notif=services.enqueue_email(c,jid,'client_completion',j['requester_email'],
                                     f'Completed & QA checked — {j["job_ref"]}',content)
        if notif['status']=='SENT':
            c.execute('UPDATE jobs SET status=?,released_at=? WHERE id=?',('CLOSED',database.utcnow(),jid))
            database.audit(c,jid,user,'client_notified',{'notification_id':notif['id']})
        else:
            database.audit(c,jid,user,'client_notification_pending',{'notification_id':notif['id']})
        return {'status':'CLOSED' if notif['status']=='SENT' else 'READY_TO_NOTIFY','notification':notif}


def make_report(c,jid):
    j=getjob(c,jid)
    safe={k:v for k,v in j.items() if k not in ('client_token_hash','client_token_expiry')}
    tasks=database.rows(c,'SELECT * FROM tasks WHERE job_id=? ORDER BY page,created_at',(jid,))
    entries=database.rows(c,'SELECT * FROM time_entries WHERE job_id=? ORDER BY started_at',(jid,))
    checks=database.rows(c,'SELECT * FROM checks WHERE job_id=? ORDER BY id',(jid,))
    per_task={t['id']:round(sum(e['minutes'] or 0 for e in entries if e['task_id']==t['id']),2) for t in tasks}
    return {'job':safe,'tasks':[{**t,'actual_minutes':per_task[t['id']]} for t in tasks],
            'total_minutes':round(sum(e['minutes'] or 0 for e in entries),2),
            'time_entries':entries,'checks':checks,'brain_artifacts':brain_records(c,jid),
            'documents':database.rows(c,'SELECT id,phase,filename,sha256,pages,uploaded_at FROM documents WHERE job_id=?',(jid,)),
            'rdms_sync':database.rows(c,'SELECT id,status,error FROM rdms_sync WHERE job_id=?',(jid,)),
            'audit':database.rows(c,'SELECT * FROM events WHERE job_id=? ORDER BY id',(jid,))}

@app.get('/api/jobs/{jid}/report')
def report(jid:str,x_demo_user:str|None=Header(default=None)):
    _,role=identity(x_demo_user)
    with database.connect() as c:
        j=getjob(c,jid)
        if not can_view(role,j['status']): raise HTTPException(403,'Client approval required')
        return make_report(c,jid)

@app.get('/api/jobs/{jid}/report.csv')
def report_csv(jid:str,x_demo_user:str|None=Header(default=None)):
    _,role=identity(x_demo_user)
    with database.connect() as c:
        j=getjob(c,jid)
        if not can_view(role,j['status']): raise HTTPException(403,'Client approval required')
        data=make_report(c,jid)
    buff=io.StringIO(); writer=csv.writer(buff)
    writer.writerow(['client','job_ref','region','task_id','source_file','page','redline_description',
                     'status','drafter','completed_at','actual_minutes','completion_evidence'])
    for t in data['tasks']:
        writer.writerow([data['job']['client'],data['job']['job_ref'],data['job']['region'],
                         t['id'],t['source_file'],t['page'],t['description'],t['status'],
                         t['completed_by'],t['completed_at'],t['actual_minutes'],t['verification']])
    return StreamingResponse(iter([buff.getvalue()]),media_type='text/csv',
                             headers={'Content-Disposition':f'attachment; filename="rcn_{jid[:8]}_tasks.csv"'})

@app.get('/api/rdms/export.csv')
def export_rdms(x_demo_user:str|None=Header(default=None)):
    authorize(x_demo_user,('lead',))
    with database.connect() as c:
        synced=database.rows(c,"SELECT * FROM rdms_sync WHERE status='PENDING' ORDER BY created_at")
    buff=io.StringIO()
    keys=['event_id','rdms_job_id','rcn_job_id','job_reference','client','task_id','task_description',
          'staff_id','started_at','ended_at','actual_minutes']
    writer=csv.DictWriter(buff,fieldnames=keys);writer.writeheader()
    for x in synced:
        payload=json.loads(x['payload']);writer.writerow({k:payload.get(k,'') for k in keys})
    return StreamingResponse(iter([buff.getvalue()]),media_type='text/csv',
             headers={'Content-Disposition':'attachment; filename="rcn_rdms_pending.csv"'})

@app.post('/api/rdms/retry')
def retry_rdms(x_demo_user:str|None=Header(default=None)):
    authorize(x_demo_user,('lead',))
    with database.connect() as c:
        todo=database.rows(c,"SELECT id FROM rdms_sync WHERE status='PENDING' ORDER BY created_at LIMIT 200")
        result=[services.sync_one(c,x['id']) for x in todo]
        return {'attempted':len(todo),'synced':sum(x['status']=='SYNCED' for x in result),
                'pending':sum(x['status']=='PENDING' for x in result)}

@app.get('/api/metrics')
def metrics(x_demo_user:str|None=Header(default=None)):
    identity(x_demo_user)
    with database.connect() as c:
        j=database.rows(c,'SELECT status,COUNT(*) n FROM jobs GROUP BY status')
        total=database.row(c,'SELECT COUNT(*) n FROM jobs')['n']
        times=database.row(c,'SELECT COALESCE(SUM(minutes),0) m FROM time_entries')['m']
        checks=database.rows(c,'SELECT result,COUNT(*) n FROM checks GROUP BY result')
        pending=database.row(c,"SELECT COUNT(*) n FROM rdms_sync WHERE status='PENDING'")['n']
    return {'jobs':total,'by_status':{x['status']:x['n'] for x in j},
            'productive_hours':round(times/60,2),
            'checks':{x['result']:x['n'] for x in checks},'rdms_pending':pending}
