"""Read-only audit of the public inventory. No credentials or browser cookies."""
import concurrent.futures as futures
import datetime as dt
import html
import http.client
import ipaddress
import json
import re
import socket
import ssl
import time
from pathlib import Path
from urllib.parse import urlsplit, urljoin, urlencode

ORIGIN = 'https://eligible-iq.vercel.app'
BLOCKS = Path('data/closed-postings.json')
CLOSED = re.compile(r"\b(?:this (?:job|position|vacancy|role|posting)(?: posting)? (?:has (?:been (?:filled|removed|closed)|expired)|is (?:closed|no longer (?:available|accepting applications)))|we (?:are|.re) no longer accepting applications for this (?:role|position)|applications (?:are|have) (?:now )?closed|job posting you.re looking for might have closed|job (?:has expired|is no longer available))\b", re.I)
HOSTS = {'jobs.lever.co':'lever','job-boards.greenhouse.io':'greenhouse','boards.greenhouse.io':'greenhouse','jobs.ashbyhq.com':'ashby','jobs.smartrecruiters.com':'smartrecruiters'}
def posting(url):
    try:
        u = urlsplit(url)
        provider = HOSTS.get(u.hostname)
        m = re.fullmatch(r'/([\w-]+)/(?:jobs/)?([\w-]+)(?:/apply|/application)?/?', u.path, re.ASCII)
        if provider and m and m[2] not in ('jobs','apply','application'):
            ident = m[2].split('-')[0] if provider=='smartrecruiters' else m[2]
            return provider+':'+m[1].lower()+':'+ident.lower()
    except ValueError:
        pass
    return ''

def fetch(url):
    # Pin the connection to a public address, retaining TLS hostname verification.
    for _ in range(4):
        u = urlsplit(url)
        if u.scheme!='https' or u.port not in (443,None) or u.username or not u.hostname:
            raise ValueError('invalid target')
        addr=socket.getaddrinfo(u.hostname,443,socket.AF_INET,socket.SOCK_STREAM)[0][4][0]
        if not ipaddress.ip_address(addr).is_global or ipaddress.ip_address(addr).is_multicast:
            raise ValueError('nonpublic address')
        conn=http.client.HTTPSConnection(u.hostname,timeout=10,context=ssl.create_default_context())
        conn._create_connection=lambda *a,**kw:socket.create_connection((addr,443),timeout=10)
        try:
            conn.request('GET',(u.path or '/')+('?' + u.query if u.query else ''),headers={'User-Agent':'EligibleIQ/1.0 (+https://eligible-iq.vercel.app/organizations)'})
            res=conn.getresponse()
            if res.status in (301,302,303,307,308):
                url=urljoin(url,res.getheader('Location') or '')
                continue
            data=res.read(12_000_001)
            if len(data)>12_000_000: raise ValueError('oversize')
            return res.status,url,data.decode('utf8','replace')
        finally:
            conn.close()
    raise ValueError('redirect loop')

def read(url):
    status,final,body=fetch(url)
    if status!=200 and url.startswith(ORIGIN+'/'):
        try:
            error=json.loads(body).get('error',{})
            print('Error code:',re.sub('[^A-Z_0-9]','',error.get('code',''))[:64],flush=True)
        except Exception:pass
    if status!=200 or final!=url: raise ValueError(f'{urlsplit(url).hostname} HTTP {status} or unexpected redirect')
    return json.loads(body)

def catalogue():
    rows=[]
    cursor=None
    for page in range(1,501):
        params={'page':page,'pageSize':200,'includeExpired':'true','audit':time.time_ns()}
        if cursor: params['cursor']=cursor
        result=read(ORIGIN+'/api/v1/opportunities?'+urlencode(params))
        batch=result['data']['opportunities']
        rows.extend(batch)
        meta=result['meta']['pagination']
        if not meta['hasNextPage']: break
        if not batch: raise ValueError('empty catalogue page')
        cursor=meta.get('nextCursor')
    else: raise ValueError('incomplete catalogue')
    print('Catalogue rows:',len(rows),flush=True)
    return rows

def employer_feed():
    for attempt in range(3):
        try:
            feed=[]
            url=ORIGIN+'/api/v1/employer-feed?audit='+str(time.time_ns())
            for _ in range(500):
                data=read(url)
                feed.extend(data['rows'])
                if not data.get('nextPage'):
                    print('Employer feed rows:',len(feed),flush=True)
                    return feed
                url=ORIGIN+'/api/v1/employer-feed?'+urlencode({'page':data['nextPage'],'generation':data['generation']})
        except Exception as error:
            print('Feed attempt',attempt+1,'page',_,'after',len(feed),'rows:',type(error).__name__,str(error)[:90],flush=True)
            if attempt==2:raise
            time.sleep(15*(attempt+1))
    raise ValueError('incomplete employer feed')

def board(pair):
    provider,slug=pair
    try:
        url={'lever':f'https://api.lever.co/v0/postings/{slug}?mode=json',
             'greenhouse':f'https://boards-api.greenhouse.io/v1/boards/{slug}/jobs',
             'ashby':f'https://api.ashbyhq.com/posting-api/job-board/{slug}',
             'smartrecruiters':f'https://api.smartrecruiters.com/v1/companies/{slug}/postings'}[provider]
        jobs=[]
        for _ in range(100):
            data=read(url+(f'?limit=100&offset={len(jobs)}' if provider=='smartrecruiters' else ''))
            batch=data if provider=='lever' else data['content' if provider=='smartrecruiters' else 'jobs']
            if not isinstance(batch,list) or not batch:return None
            jobs.extend(batch)
            if provider!='smartrecruiters' or len(jobs)>=data['totalFound']:break
        else:return None
        ids={str(item['id']).lower() for item in jobs if item.get('id')}
        if len(ids)!=len(jobs):return None
        if provider=='greenhouse' and data.get('meta',{}).get('total',len(jobs))!=len(jobs):return None
        return ids
    except Exception:return None

def inspect_page(url):
    try:
        status,final,body=fetch(url)
        if status in (404,410):return 'gone'
        if status!=200:return 'unknown'
        u=urlsplit(final)
        if final!=url and re.fullmatch(r'/(?:[a-z]{2}/)?(?:careers|jobs|openings|positions)?/?',u.path,re.I) and not u.query:
            return 'redirect'
        clean=re.sub(r'<(script|style|footer|nav|aside|template)\b[^>]*>.*?</\1>', ' ',body,flags=re.I|re.S)
        visible=' '.join(html.unescape(re.sub('<[^>]+>',' ',clean)).split())
        if re.search(r'captcha|verify you are human|access denied|just a moment',visible,re.I):return 'unknown'
        if CLOSED.search(visible[:1800]) and not re.search(r'\bapply (now|for this job)\b',visible,re.I):return 'soft-closed'
        return 'reachable' if len(visible)>100 else 'unknown'
    except Exception:return 'unknown'

def overdue(row):
    raw=row.get('deadlineExactAt') or row.get('deadline','')
    try:
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}',raw):
            raw+='T23:59:59.999999+05:30'
        return dt.datetime.fromisoformat(raw)<dt.datetime.now(dt.timezone.utc)
    except (TypeError,ValueError):return False

def audit(rows):
    keys=[posting(r.get('officialUrl') or '') or posting(r.get('applicationUrl') or '') for r in rows]
    pairs=sorted({tuple(k.split(':')[:2]) for k in keys if k})
    with futures.ThreadPoolExecutor(5) as pool:
        feeds=dict(zip(pairs,pool.map(board,pairs)))
        def check(entry):
            row,k=entry
            rid=row['id']
            urls=list(dict.fromkeys(x for x in (row.get('applicationUrl'),row.get('officialUrl')) if x and x.startswith('https://')))
            if overdue(row):return rid,'deadline',k
            present=False
            absent=False
            if k:
                provider,slug,ident=k.split(':')
                ids=feeds[provider,slug]
                present=bool(ids and ident in ids)
                absent=bool(ids and not present)
                if present and all(posting(u)==k and not u.rstrip('/').endswith(('/apply','/application')) for u in urls):
                    return rid,'listed',k
            if not urls:return rid,'unknown',k
            first=inspect_page(urls[0])
            if first in ('gone','soft-closed','redirect'):
                time.sleep(1)
                again=inspect_page(urls[0])
                if first==again and (first!='redirect' or absent):
                    if len(urls)>1 and not absent and inspect_page(urls[1]) not in ('gone','soft-closed'):
                        return rid,'application-conflict',k
                    if not present and not rid.startswith('feed-direct-'):
                        return rid,first,k
            if absent:return rid,'missing-unconfirmed',k
            if present and first=='reachable':return rid,'listed',k
            return rid,first if first in ('reachable','unknown') else 'conflict',k
        return list(pool.map(check,zip(rows,keys)))

def main():
    rows=[]
    unavailable=[]
    for source in [catalogue,employer_feed]:
        for attempt in range(2):
            try:
                batch=source()
                if not batch:raise ValueError('empty inventory')
                rows.extend(batch)
                break
            except Exception as exc:
                print(source.__name__,type(exc).__name__,str(exc)[:100],flush=True)
                if attempt==1:unavailable.append(source.__name__)
                else:time.sleep(10)
    seen={row['id'] for row in rows}
    fallback=json.loads(Path('data/verified-opportunity-candidates-c02-03a.json').read_text())['candidates']
    extra=[dict(row,deadline='',deadlineExactAt='') for row in fallback if row['id'] not in seen]
    print('Public rows:',len(rows),'extra fallback rows:',len(extra),'Unavailable:',unavailable,flush=True)
    rows.extend(extra)
    results=audit(rows)
    blocked=set(json.loads(BLOCKS.read_text()))
    new=set()
    for rid,state,key in results:
        if state not in ('gone','soft-closed','redirect','deadline'):continue
        # Never blacklist an entire recurring programme or shared careers page.
        if key:new.add(key)
        elif state!='deadline' and re.fullmatch(r'[\w.-]{1,180}',rid,re.ASCII):new.add('id:'+rid)
    new-=blocked
    report={'unavailable':unavailable,'auditTime':dt.datetime.now(dt.timezone.utc).isoformat(),'count':len(results),
            'summary':{s:sum(x[1]==s for x in results) for s in sorted({x[1] for x in results})},
            'results':[{'id':rid,'state':state} for rid,state,k in results]}
    Path('availability-report.json').write_text(json.dumps(report,indent=2))
    print('Audited',len(results),report['summary'],'new exclusions',len(new))
    if len(new)>max(5,len(rows)*.15):raise ValueError('abnormal closure volume, suppressions held')
    if unavailable:print('::warning::Incomplete inventory: '+', '.join(unavailable))
    if new:BLOCKS.write_text(json.dumps(sorted(blocked|new),indent=2)+'\n')

if __name__=='__main__':main()
