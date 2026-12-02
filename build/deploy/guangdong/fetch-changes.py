#!/usr/bin/env python3
"""Bounded static evidence collection. Never executes target JavaScript.
Only writes build/data/guangdong/change-evidence/. HTTPS validates certificates by default.
For a known public site certificate failure, --allow-invalid-tls explicitly marks
transport identity as unverified in attempts; do not describe it as verified TLS.
Use: python fetch-changes.py fetch ID URL [FALLBACK_URL ...]
     python fetch-changes.py local ID SOURCE_PATH SOURCE_URL
     python fetch-changes.py inspect ID
"""
import sys, json, re, hashlib, datetime, urllib.request, pathlib, ssl
from lxml import html as LH
if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'build/data/guangdong/change-evidence'
OUT.mkdir(parents=True, exist_ok=True)
def now(): return datetime.datetime.now(datetime.timezone.utc).isoformat()
def extract(raw):
    s = raw.decode('utf-8', errors='replace')
    detail = None
    m = re.search(r'\bDETAIL\s*:\s*', s)
    if m:
        try: detail, _ = json.JSONDecoder().raw_decode(s[m.end():])
        except (ValueError, TypeError): pass
    doc = LH.fromstring(s)
    for node in doc.xpath('//script|//style'): node.drop_tree()
    title = doc.xpath('string(//meta[@name="ArticleTitle"]/@content)') or doc.xpath('string(//title)')
    published = doc.xpath('string(//meta[@name="PubDate"]/@content)')
    if detail and isinstance(detail, dict):
        title = detail.get('title') or title
        body = LH.fromstring('<div>' + str(detail.get('content') or '') + '</div>').text_content()
    else: body = doc.text_content()
    text = re.sub(r'[ \t\xa0]+', ' ', body)
    text = re.sub(r'\n[ \t]*\n+', '\n', text).strip()
    return {'title': title.strip(), 'published_raw': published, 'text': text,
            'detail_metadata': {k:v for k,v in detail.items() if k != 'content'} if isinstance(detail,dict) else None}
def save(eid, raw, url, attempts, fetched_at, origin=None):
    (OUT/(eid+'.html')).write_bytes(raw)
    e = {'source_url':url,'sha256':hashlib.sha256(raw).hexdigest(),'fetched_at':fetched_at,
         'bytes':len(raw),'attempts':attempts,'local_origin':origin, **extract(raw)}
    (OUT/(eid+'.evidence.json')).write_text(json.dumps(e,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    (OUT/(eid+'.txt')).write_text(e['text']+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in e.items() if k != 'text'},ensure_ascii=False))
def fetch(eid, urls):
    # Deliberately sequential: per-host concurrency is exactly one, bounded timeout.
    attempts=[]
    for url in urls:
        stamp=now()
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 (public administrative evidence research)'})
            tls_warning = '--allow-invalid-tls' in sys.argv
            context = ssl._create_unverified_context() if tls_warning and url.startswith('https://') else None
            with urllib.request.urlopen(req, timeout=18, context=context) as r:
                raw=r.read(5_000_001)
                if len(raw)>5_000_000: raise ValueError('response exceeds 5 MB bound')
                status=r.status
                final=r.url
            attempts.append({'url':url,'status':status,'fetched_at':stamp,'final_url':final,'tls_verified':False if tls_warning and url.startswith('https://') else None if not url.startswith('https://') else True})
            save(eid,raw,final,attempts,stamp)
            return
        except Exception as ex: attempts.append({'url':url,'error':str(ex),'fetched_at':stamp})
    (OUT/(eid+'.failure.json')).write_text(json.dumps(attempts,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'id':eid,'failed':attempts},ensure_ascii=False))
    sys.exit(2)
if __name__ == '__main__':
    op=sys.argv[1]
    if op=='fetch': fetch(sys.argv[2],[a for a in sys.argv[3:] if a != '--allow-invalid-tls'])
    elif op=='local':
        p=pathlib.Path(sys.argv[3]); stamp=datetime.datetime.fromtimestamp(p.stat().st_mtime,datetime.timezone.utc).isoformat()
        save(sys.argv[2],p.read_bytes(),sys.argv[4],[],stamp,str(p))
    elif op=='inspect':
        e=json.loads((OUT/(sys.argv[2]+'.evidence.json')).read_text(encoding='utf-8'))
        print(json.dumps(e,ensure_ascii=False,indent=2))
    elif op=='links':
        raw=(OUT/(sys.argv[2]+'.html')).read_bytes()
        print('\n'.join(sorted(set(x.decode('ascii') for x in re.findall(rb'https?://[^\s<>\"\x27]+',raw) if b'sihui.gov.cn' in x))))
    elif op=='validate':
        rows=json.loads((OUT/'changes.json').read_text(encoding='utf-8'))
        for row in rows:
            path=ROOT/row['evidence_file']
            raw=path.read_bytes()
            assert hashlib.sha256(raw).hexdigest()==row['sha256'], row['parentName']
            normal=lambda s: re.sub(r'\s+','',s)
            assert normal(row['quote']) in normal(extract(raw)['text']), row['parentName']
            assert all(n.endswith(('镇','街道')) for k in ['remove','add','retained'] for n in row[k])
            assert row['status'] in ['enacted','proposal_only','unresolved']
        print(json.dumps({'validated':len(rows),'deltas':[len(r['add'])-len(r['remove']) for r in rows]},ensure_ascii=False))
    else: raise ValueError('unknown operation')
