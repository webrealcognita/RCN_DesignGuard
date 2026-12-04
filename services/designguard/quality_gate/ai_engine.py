"""Optional image-understanding with evidence-backed structured extraction.
No customer files leave this machine without per-job AI consent.
"""
import base64
import io
import json
import os
from pathlib import Path
import httpx

SCHEMA = {
    'type': 'object', 'additionalProperties': False,
    'properties': {'items': {'type': 'array', 'items': {
        'type': 'object', 'additionalProperties': False,
        'properties': {
            'description': {'type': 'string'}, 'page': {'type': 'integer'},
            'evidence': {'type': 'string'}, 'confidence': {'type': 'number'},
            'location': {'type': 'string'}
        }, 'required': ['description','page','evidence','confidence','location']
    }}}, 'required': ['items']
}
VERIFY_SCHEMA = {
    'type': 'object', 'additionalProperties': False,
    'properties': {'result': {'type': 'string', 'enum': ['PASS','FAIL','REVIEW']},
                   'explanation': {'type': 'string'}, 'evidence': {'type': 'string'}},
    'required': ['result','explanation','evidence']
}

def available():
    return bool(os.getenv('OPENAI_API_KEY'))

def model():
    return os.getenv('RCN_AI_MODEL', 'gpt-4.1-mini')

def page_images(path, limit=None):
    """All image pages by default. Bounded for configured AI scan coverage."""
    path = Path(path)
    if path.suffix.lower() == '.pdf':
        import fitz  # PyMuPDF, loaded only when a PDF is rendered
        doc = fitz.open(path)
        try:
            for n in range(min(len(doc), limit or len(doc))):
                img = doc[n].get_pixmap(matrix=fitz.Matrix(1.45, 1.45), alpha=False)
                yield n+1, img.tobytes('jpeg')
        finally:
            doc.close()
    elif path.suffix.lower() in ('.jpg','.jpeg','.png'):
        yield 1, path.read_bytes()

def ai_json(prompt, images, schema, name):
    parts = [{'type':'input_text','text':prompt}]
    for page, b in images:
        mime = 'image/png' if b[:8] == b'\x89PNG\r\n\x1a\n' else 'image/jpeg'
        parts.extend([{'type':'input_text','text':f'DOCUMENT PAGE {page}'},
                      {'type':'input_image','image_url':f'data:{mime};base64,{base64.b64encode(b).decode()}', 'detail':'high'}])
    if not available():
        raise ValueError('OPENAI_API_KEY is not set. AI cannot be run.')
    payload={
        'model':model(), 'store':False,
        'input':[{'role':'user','content':parts}],
        'text':{'format':{'type':'json_schema','name':name,'strict':True,'schema':schema}}
    }
    with httpx.Client(timeout=90) as transport:
        response=transport.post('https://api.openai.com/v1/responses',json=payload,
                  headers={'Authorization':'Bearer '+os.environ['OPENAI_API_KEY'],
                           'Content-Type':'application/json'})
        response.raise_for_status()
        result=response.json()
    if result.get('status') not in (None,'completed'):
        raise RuntimeError('AI returned an incomplete result; human review required')
    texts=[part.get('text','') for output in result.get('output',[])
             for part in output.get('content',[]) if part.get('type')=='output_text']
    if not texts:
        raise RuntimeError('AI did not return structured text; human review required')
    return json.loads('\n'.join(texts))

def extract_redlines(path, max_pages):
    found = []
    for page, image in page_images(path, limit=max_pages):
        prompt = ("You are an architectural markup transcriber. Identify each EXPLICIT change instruction "
                  "from handwritten redlines, callouts, clouds, strike-throughs, annotations, or revision comments. "
                  "Return one discrete actionable task per instruction. Do NOT infer new design requirements or "
                  "invent work. Include page and distinctive visual evidence. If an ambiguous mark cannot be read, "
                  "return an item whose description requests human clarification and give low confidence. "
                  "Ignore general plan features that are not redline requests. For all items set page to "
                  f"{page}. When no redlines are present return empty items.")
        for item in ai_json(prompt, [(page,image)], SCHEMA, 'redline_extraction')['items']:
            desc = str(item['description']).strip()
            if desc:
                found.append({'description':desc, 'page':page,
                              'evidence':str(item['evidence'])[:1500] + (' | '+str(item['location']) if item['location'] else ''),
                              'confidence':max(0,min(1,float(item['confidence']))), 'kind':'ai_redline'})
    return found

def single_page_image(path, page_number):
    """Render a specific original markup sheet, not only a description of it."""
    path=Path(path)
    if path.suffix.lower()=='.pdf':
        import fitz  # PyMuPDF, loaded only when a PDF is rendered
        with fitz.open(path) as d:
            if not (1<=page_number<=len(d)):return None
            return d[page_number-1].get_pixmap(matrix=fitz.Matrix(1.45,1.45),alpha=False).tobytes('jpeg')
    if path.suffix.lower() in ('.png','.jpeg','.jpg') and page_number==1:
        return path.read_bytes()
    return None


def verify_task(task, original_docs, revised_docs, max_pages):
    # Provide original marked-up sheet PLUS revised sheets for actual visual comparison.
    if max_pages<2:
        raise ValueError('RCN_AI_MAX_PAGES must be at least 2 for original-to-revised comparison')
    images=[]
    for d in original_docs:
        if d['filename']==task['source_file']:
            b=single_page_image(d['path'],task['page'])
            if b:images.append((f'ORIGINAL MARKED-UP {d["filename"]}, PAGE {task["page"]}',b))
            break
    # Prefer revised sheet with same logical page number, then remaining sheet context.
    for d in revised_docs:
        b=single_page_image(d['path'],task['page'])
        if b:
            images.append((f'REVISED {d["filename"]}, PAGE {task["page"]}',b))
            if len(images)>=max_pages:break
    if len(images)<max_pages:
        for d in revised_docs:
            if Path(d['path']).suffix.lower() not in ('.pdf','.png','.jpeg','.jpg'): continue
            for p,b in page_images(d['path'],limit=max_pages):
                if p==task['page']:continue
                images.append((f'REVISED CONTEXT {d["filename"]}, PAGE {p}',b))
                if len(images)>=max_pages:break
            if len(images)>=max_pages:break
    if not images:
        return {'result':'REVIEW','explanation':'No revised drawing images available; manual inspection required.', 'evidence':''}
    prompt = ("You are an INDEPENDENT technical documentation checker. Compare the ORIGINAL MARKED-UP SHEET "
              "against the REVISED SHEET(S) for the exact explicit client requested change. "
              "Only a clear, direct visual confirmation may justify PASS; a demonstrable contradiction is FAIL; "
              "uncertainty, missing sheets, different layout, visual resolution issues, handwriting ambiguity, "
              "and uncheckable geometry require REVIEW. Do not treat the drafter's completion tick as evidence. "
              "Do not claim legal or engineering certification. Output specific page/sheet evidence. "
              f"Task: {task['description']}. Original redline evidence: {task['evidence']}. "
              f"Original page: {task['page']}.")
    result=ai_json(prompt,images,VERIFY_SCHEMA,'qa_verification')
    if task['confidence'] < 0.75 and result['result']=='PASS':
        result['result']='REVIEW'
        result['explanation']='Original markup extraction has low confidence; independent reviewer must confirm. '+result['explanation']
    return result
