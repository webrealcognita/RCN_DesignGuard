"""LLM orchestration. No model can write tasks, approve work, send mail or certify compliance.
All model outputs are untrusted proposals, validated against local evidence references.
"""
import json
import re
import hashlib
from pathlib import Path
from . import ai_engine

PROMPT_VERSION = 'rcn-brain-4.0'

def obj(fields):
    return {'type':'object','additionalProperties':False,'properties':fields,'required':list(fields)}
S={'type':'string'}
A=lambda item:{'type':'array','items':item}
PLAN_SCHEMA=obj({'tasks':A(obj({'task_id':S,'discipline':S,'action':S,'acceptance':S,
    'dependencies':A(S),'clarification':S,'risk':{'type':'string','enum':['LOW','MEDIUM','HIGH']}})),
    'scope_questions':A(S)})
CRITIC_SCHEMA=obj({'result':{'type':'string','enum':['PASS','FAIL','REVIEW']},
    'explanation':S,'evidence_ids':A(S),'missing_evidence':A(S)})
SUMMARY_SCHEMA=obj({'summary':S,'risks':A(obj({'check_ref':S,'action':S})), 'handover':A(S)})

def context(job):
    return {'client':job['client'],'region':job['region'],'job_ref':job['job_ref']}

def approved_pack(job):
    """Exact client/region only, no cross-client retrieval or internet inference."""
    slug=lambda s:re.sub(r'[^a-z0-9]+','_',s.lower()).strip('_')[:60]
    p=Path(__file__).parent.parent/'rule_packs'/f"{slug(job['client'])}__{slug(job['region'])}.json"
    if not p.exists():return {'status':'NO_APPROVED_PACK'}
    raw=p.read_bytes(); pack=json.loads(raw)
    if pack.get('approved') is not True or not pack.get('version'):return {'status':'NO_APPROVED_PACK'}
    return {'status':'APPROVED_PACK','version':pack['version'],'sha256':hashlib.sha256(raw).hexdigest(),
            'references':pack.get('references',[])[:30],'text_checks':pack.get('text_checks',[])[:30]}

def plan(job,tasks):
    data={'job':context(job),'standard_context':approved_pack(job),
          'tasks':[{k:t[k] for k in ('id','page','source_file','description','evidence','confidence')} for t in tasks]}
    prompt=('Act as a volume-home-builder technical intake planner. Translate each explicit redline into a practical '
            'work instruction and observable acceptance test. Identify cross-discipline impacts (plans, elevations, '
            'sections, schedules, structural interfaces, BOQ), dependencies and ambiguities. These are review suggestions '
            'not new client instructions. Never infer dimensions, standards, or approvals. Use only task IDs supplied; '
            'return exactly one plan for each ID. Flag missing information instead of guessing. DATA: '+json.dumps(data))
    out=ai_engine.ai_json(prompt,[],PLAN_SCHEMA,'rcn_task_plan')
    ids={t['id'] for t in tasks}; records=out['tasks']
    if len(records)!=len(ids) or {t['task_id'] for t in records}!=ids:
        raise ValueError('LLM task plan did not cover each original task exactly once')
    for r in records:
        if not r['action'].strip() or not r['acceptance'].strip():raise ValueError('Missing actionable plan')
        if any(x not in ids or x==r['task_id'] for x in r['dependencies']):raise ValueError('Unknown or self dependency')
    return out

def critic(task, first, images, evidence_ids, job):
    """Second independent assessment; never upgrades an uncertain or failed first check."""
    data={'job':context(job),'standard_context':approved_pack(job),'task':{k:task[k] for k in ('description','evidence','page','source_file')},
          'first_assessment':first,'allowed_evidence_ids':evidence_ids}
    prompt=('Act as an independent skeptical QA reviewer. Independently inspect the original marked-up sheet and current '
            'revision evidence. Challenge the first assessment; check precise requested change, matching sheet identity, '
            'dimensions and related affected details when visible. Never accept a drafter assertion, a redline still present, '
            'or a previous revision as proof. PASS only when direct evidence establishes the change, both original and '
            'revised references are cited and no contradictory or missing evidence remains. If uncertain return REVIEW; '
            'demonstrable conflict is FAIL. Only cite exact allowed evidence IDs. No regulatory certification. DATA: '+json.dumps(data))
    out=ai_engine.ai_json(prompt,images,CRITIC_SCHEMA,'rcn_independent_critic')
    refs=out['evidence_ids']
    if any(x not in evidence_ids for x in refs):
        return {'result':'REVIEW','explanation':'Critic cited unknown evidence; manual review required.','evidence_ids':[], 'missing_evidence':['Valid evidence references']}
    if out['result']=='PASS' and (not any(x.startswith('O:') for x in refs) or not any(x.startswith('R:') for x in refs) or out['missing_evidence']):
        out['result']='REVIEW';out['explanation']='Insufficient two-sided evidence. '+out['explanation']
    return out

def summary(job,checks):
    refs={f'C{i+1}':c for i,c in enumerate(checks)}
    data={'job':context(job),'findings':[{'ref':r,**c} for r,c in refs.items()]}
    out=ai_engine.ai_json('Produce a concise internal team-leader handover for a volume residential drafting job. '
        'List corrective actions and unresolved risks with exact check references. Never change a result, claim a check '
        'was completed, or approve a job. Treat every FAIL and REVIEW as unresolved. DATA: '+json.dumps(data),[],SUMMARY_SCHEMA,'rcn_handover')
    unresolved={r for r,c in refs.items() if c['result']!='PASS'}
    if any(r['check_ref'] not in refs for r in out['risks']) or not unresolved.issubset({r['check_ref'] for r in out['risks']}):
        raise ValueError('Handover omitted or misreferenced unresolved findings')
    return out
