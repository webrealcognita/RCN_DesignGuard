"""Outbound interfaces. Preview-first: no mail or RDMS transmission by default."""
import json
import os
import smtplib
import uuid
import urllib.request
from email.message import EmailMessage
from .db import utcnow, row, rows, audit


def enqueue_email(db, job_id, kind, recipient, subject, body):
    if not recipient:
        recipient = '(configure recipient first)'
    n = uuid.uuid4().hex
    status='PREVIEW'
    error='SMTP not configured; message retained for authorised review'
    fields=['SMTP_HOST','SMTP_FROM']
    if all(os.getenv(k) for k in fields) and recipient != '(configure recipient first)':
        msg=EmailMessage()
        msg['From']=os.environ['SMTP_FROM']; msg['To']=recipient; msg['Subject']=subject
        msg.set_content(body)
        try:
            with smtplib.SMTP(os.environ['SMTP_HOST'], int(os.getenv('SMTP_PORT','587')), timeout=15) as server:
                server.starttls()
                if os.getenv('SMTP_USER'):
                    server.login(os.environ['SMTP_USER'], os.getenv('SMTP_PASSWORD',''))
                server.send_message(msg)
            status='SENT'; error=''
        except Exception as exc:
            status='FAILED'; error=str(exc)[:250]
    db.execute('''INSERT INTO notifications(id,job_id,kind,recipient,subject,body,status,error,created_at,sent_at)
                  VALUES(?,?,?,?,?,?,?,?,?,?)''',
               (n,job_id,kind,recipient,subject,body,status,error,utcnow(),utcnow() if status=='SENT' else None))
    audit(db,job_id,'system','notification_'+status.lower(),{'kind':kind,'recipient':recipient})
    return {'id':n,'status':status,'error':error}


def queue_rdms(db, job, task, entry):
    payload={
        'schema':'rcn.quality_gate.time_entry.v1',
        'event_id':entry['id'], 'rdms_job_id':job['rdms_job_id'],
        'rcn_job_id':job['id'], 'job_reference':job['job_ref'],
        'client':job['client'], 'task_id':task['id'],
        'task_description':task['description'], 'staff_id':entry['actor'],
        'started_at':entry['started_at'], 'ended_at':entry['ended_at'],
        'actual_minutes':entry['minutes']
    }
    db.execute('''INSERT OR IGNORE INTO rdms_sync(id,job_id,payload,status,error,created_at)
                  VALUES(?,?,?,?,?,?)''',
               (entry['id'],job['id'],json.dumps(payload),'PENDING','',''+utcnow()))
    return sync_one(db,entry['id'])


def sync_one(db, sync_id):
    entry=row(db,'SELECT * FROM rdms_sync WHERE id=?',(sync_id,))
    if not entry: return {'status':'NOT_FOUND'}
    if entry['status']=='SYNCED': return {'status':'SYNCED'}
    url=os.getenv('RDMS_WEBHOOK_URL','')
    if not url:
        return {'status':'PENDING', 'error':'RDMS endpoint not configured; entry is queued for CSV export'}
    req=urllib.request.Request(url, data=entry['payload'].encode(),
            headers={'Content-Type':'application/json',
                     'Authorization':'Bearer '+os.getenv('RDMS_API_TOKEN',''),
                     'Idempotency-Key':sync_id}, method='POST')
    try:
        with urllib.request.urlopen(req,timeout=8) as response:
            if response.status not in (200,201,202,204): raise RuntimeError(f'Unexpected status {response.status}')
        db.execute('UPDATE rdms_sync SET status=?,error=?,synced_at=? WHERE id=?',
                   ('SYNCED','',utcnow(),sync_id))
        audit(db,entry['job_id'],'system','rdms_synced',{'entry_id':sync_id})
        return {'status':'SYNCED'}
    except Exception as exc:
        db.execute('UPDATE rdms_sync SET status=?,error=? WHERE id=?',('PENDING',str(exc)[:250],sync_id))
        return {'status':'PENDING', 'error':str(exc)[:250]}
