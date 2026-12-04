"""Intake of marked-up drawings, schedules, and estimate/BOQ spreadsheets.
Configurable rule packs are NOT substitutes for validated building codes.
"""
from pathlib import Path
from io import BytesIO, StringIO
from datetime import datetime, date
import csv
import json
import re
import zipfile
import openpyxl

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_PDF_PAGES = 80
ALLOWED = {'.pdf','.png','.jpg','.jpeg','.csv','.xlsx'}


def validate_document(data, filename):
    if len(data) > MAX_FILE_BYTES: raise ValueError('Maximum file size is 20 MB')
    if not data: raise ValueError('Empty upload')
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED: raise ValueError('Pilot supports PDF, PNG, JPG, CSV, XLSX only')
    if ext == '.pdf':
        if not data.startswith(b'%PDF-'): raise ValueError('Not a PDF file')
        import fitz  # PyMuPDF, loaded only when a PDF is checked
        try:
            doc = fitz.open(stream=data,filetype='pdf')
            try:
                if doc.needs_pass: raise ValueError('Password-protected PDF not supported')
                if len(doc) > MAX_PDF_PAGES: raise ValueError('PDF has too many pages (80 maximum)')
                return len(doc)
            finally: doc.close()
        except ValueError: raise
        except Exception as exc: raise ValueError('Invalid PDF') from exc
    if ext == '.csv':
        try:
            if len(data.decode('utf-8-sig').splitlines())>10000: raise ValueError('CSV exceeds 10,000 rows')
        except UnicodeDecodeError: raise ValueError('CSV must be UTF-8 encoded')
        return 1
    if ext == '.xlsx':
        if not zipfile.is_zipfile(BytesIO(data)):
            raise ValueError('Invalid XLSX workbook')
        try:
            wb=openpyxl.load_workbook(BytesIO(data),read_only=True,data_only=True)
            try:
                if any(s.max_row>10000 or s.max_column>100 for s in wb):
                    raise ValueError('XLSX exceeds 10,000 rows or 100 columns per sheet')
                return len(wb.sheetnames)
            finally: wb.close()
        except ValueError: raise
        except Exception as exc: raise ValueError('Invalid XLSX workbook') from exc
    from PIL import Image
    try:
        with Image.open(BytesIO(data)) as image: image.verify()
    except Exception as exc:
        raise ValueError('Invalid raster image') from exc
    return 1


def pdf_data(path):
    if Path(path).suffix.lower() != '.pdf': return [], []
    import fitz  # PyMuPDF, loaded only when a PDF is read
    pages=[]; notes=[]
    with fitz.open(path) as doc:
        for n,page in enumerate(doc):
            txt=page.get_text('text')
            pages.append((n+1,txt))
            annots=page.annots()
            if annots:
                for a in annots:
                    info=a.info or {}; contents=(info.get('content') or '').strip()
                    if contents:
                        notes.append({'page':n+1, 'description':contents, 'evidence':'PDF annotation: '+str(a.type[1]),
                                      'confidence':1.0, 'kind':'pdf_annotation'})
            for ln in txt.splitlines():
                match=re.match(r'\s*(?:REDLINE|REVISION REQUEST|CHANGE REQUEST|MARKUP)\s*[:\-]\s*(.+)',ln,re.I)
                if match:
                    notes.append({'page':n+1, 'description':match.group(1).strip(),
                                  'evidence':ln.strip()[:300], 'confidence':0.95, 'kind':'explicit_text'})
    return pages,notes


def sheet_rows(path):
    path=Path(path)
    if path.suffix.lower()=='.csv':
        with open(path,encoding='utf-8-sig',newline='') as f:
            return [('CSV', list(csv.reader(f))[:10001])]
    if path.suffix.lower()=='.xlsx':
        wb=openpyxl.load_workbook(path,read_only=True,data_only=True)
        try: return [(s.title, [[x for x in row] for row in s.iter_rows(values_only=True, max_row=10001)]) for s in wb]
        finally: wb.close()
    return []


def normalized(x): return re.sub(r'[^a-z0-9]+','',str(x or '').lower())


def column_index(head,names):
    look={normalized(v):i for i,v in enumerate(head)}
    for key in names:
        if normalized(key) in look: return look[normalized(key)]
    return None


def numeric(x):
    if isinstance(x,(int,float)) and not isinstance(x,bool): return float(x)
    if x is None: return None
    s=str(x).replace(',','').replace('$','').replace('AUD','').replace('USD','').strip()
    try: return float(s)
    except ValueError: return None


def parse_date(x):
    if isinstance(x,datetime): return x.date()
    if isinstance(x,date): return x
    if not x:return None
    for fmt in ('%Y-%m-%d','%d/%m/%Y','%m/%d/%Y','%d-%b-%Y'):
        try:return datetime.strptime(str(x).strip(),fmt).date()
        except ValueError:pass
    return None


def spreadsheet_checks(doc):
    findings=[]; sheets=sheet_rows(doc['path'])
    checked_kind=False
    for name, sheet in sheets:
        if not sheet:continue
        header=[str(x or '') for x in sheet[0]]
        qty=column_index(header, ['quantity','qty'])
        rate=column_index(header, ['unit rate','rate','unit cost','unit price'])
        amount=column_index(header, ['amount','total','extended cost','extended price','line total'])
        if None not in (qty,rate,amount):
            checked_kind=True
            for i,line in enumerate(sheet[1:],start=2):
                q=numeric(line[qty] if len(line)>qty else None)
                r=numeric(line[rate] if len(line)>rate else None)
                a=numeric(line[amount] if len(line)>amount else None)
                if q is None or r is None or a is None:continue
                expected=round(q*r,2)
                if abs(expected-a)>max(.02,abs(expected)*.001):
                    findings.append({'type':'estimate_arithmetic','result':'FAIL',
                     'explanation':f"{doc['filename']} / {name} row {i}: quantity × rate = {expected:,.2f}; amount = {a:,.2f}."})
            findings.append({'type':'estimate_structure','result':'PASS',
             'explanation':f'{doc["filename"]} / {name}: quantity, rate and amount columns mapped; arithmetic mismatches separately flagged.'})
        start=column_index(header,['start date','start','planned start'])
        finish=column_index(header,['finish date','finish','planned finish','end date'])
        if start is not None and finish is not None:
            checked_kind=True
            for i,line in enumerate(sheet[1:],start=2):
                a=parse_date(line[start] if len(line)>start else None)
                b=parse_date(line[finish] if len(line)>finish else None)
                if a and b and b<a:
                    findings.append({'type':'schedule_date_order','result':'FAIL',
                      'explanation':f"{doc['filename']} / {name} row {i}: finish date precedes start date."})
            findings.append({'type':'schedule_structure','result':'PASS',
                'explanation':f"{doc['filename']} / {name}: start and finish columns mapped; date-order mismatches separately flagged."})
    if not checked_kind:
        findings.append({'type':'unmapped_spreadsheet','result':'REVIEW',
             'explanation':f"{doc['filename']}: no approved schedule/estimate column map. Manual check required."})
    return findings


def region_pack_checks(docs,client,region):
    # Only approved packs generate deterministic PASS/FAIL, otherwise REVIEW.
    from .db import root
    def slug(s):return re.sub(r'[^a-z0-9]+','_',s.lower()).strip('_')[:60]
    path=Path(__file__).parent/'rule_packs'/f'{slug(client)}__{slug(region)}.json'
    if not path.exists():
        return [{'type':'regional_standard','result':'REVIEW',
          'explanation':f'{client} / {region}: no client-approved, version-controlled regional rule pack installed. Qualified regional reviewer must verify applicable codes, local amendments, developer requirements and client standards.'}]
    with path.open() as f: pack=json.load(f)
    if pack.get('approved') is not True:
        return [{'type':'regional_standard','result':'REVIEW',
                 'explanation':f'{path.name}: rule pack is not client-approved; human review mandatory.'}]
    all_text='\n'.join(text for d in docs for _,text in pdf_data(d['path'])[0])
    findings=[]
    for rule in pack.get('text_checks',[]):
        pattern=rule['required_pattern']; label=rule['name']
        present=bool(re.search(pattern,all_text,re.I))
        findings.append({'type':'regional_'+re.sub(r'\W+','_',label.lower())[:30],
                         'result':'PASS' if present else 'REVIEW',
                         'explanation':f"{label}: {'matched' if present else 'not detected'} in PDF extracted text. Pack {pack.get('version','unversioned')} — verify against drawings."})
    findings.append({'type':'regional_scope','result':'REVIEW',
                     'explanation':f"Rule pack {pack.get('version','unversioned')} is applied; manual verification of actual regulatory compliance is required."})
    return findings


def rules(documents, client='', region=''):
    findings=[]
    pdfdocs=[]
    for d in documents:
        if d['filename'].lower().endswith(('.csv','.xlsx')):
            findings.extend(spreadsheet_checks(d))
            continue
        if not d['filename'].lower().endswith('.pdf'): continue
        pdfdocs.append(d)
        pages,_=pdf_data(d['path'])
        txt=' '.join(s for _,s in pages).lower()
        if not txt.strip():
            findings.append({'type':'searchable_text','result':'REVIEW',
                'explanation':f"{d['filename']}: no selectable text. Visual inspection is required."})
        if 'revision' not in txt and not re.search(r'\brev\s*[a-z0-9]+\b',txt):
            findings.append({'type':'revision_control','result':'REVIEW',
                'explanation':f"{d['filename']}: revision indicator not found in extracted text; visually check the title block."})
        if not re.search(r'\b(scale|nts|not to scale)\b',txt):
            findings.append({'type':'drawing_scale','result':'REVIEW',
                'explanation':f"{d['filename']}: drawing scale not located in extracted text; check each sheet manually."})
    findings.extend(region_pack_checks(pdfdocs,client,region))
    return findings
