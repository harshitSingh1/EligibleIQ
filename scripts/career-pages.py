"""Collect public, rendered vacancies only. No login, resume uploads or application submissions."""
import asyncio, json, re, time
from urllib.parse import urlsplit, urljoin
from playwright.async_api import async_playwright

sites = {
 'cisin': ('https://career.cisin.com/', r'/job/([a-z0-9-]+)/?'),
 'codework': ('https://interview.codeworktechnology.com/jobs', r'/jobs/(\d+)'),
 'dpworld': ('https://ehpv.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/jobs', r'/hcmUI/CandidateExperience/en/sites/CX_1/job/(\d+)/?'),
 'agentanalytics': ('https://www.agentanalytics.ai/careers', r'/careers/([\w-]+)/?'),
 'web3task': ('https://web3task.com/career/jobs', r'/career/jobs/read\?id=(\d+)&type=[\w%-]+'),
 'vegavid': ('https://vegavid.com/career', ''),
 'eulogik': ('https://eulogik.com/careers', ''),
 'seagate': ('https://seagatecareers.com/search/?q=&locationsearch=India', r'/job/[^/?#]+/(\d+)-en_US/?'),
 'accenture': ('https://www.accenture.com/in-en/careers/jobsearch?jt=Experience%3A%200-2%20years', r'/in-en/careers/jobdetails\?id=([\w-]+)'),
 'microsoft': ('https://apply.careers.microsoft.com/careers?location=India&domain=microsoft.com&query=intern', r'/careers/(?:job|position)/(\d+)'),
 'tata': ('https://jobs.tatacommunications.com/jobs', r'/jobs/(\d+)'),
}
india = r'\b(India|Bengaluru|Bangalore|Gurugram|Gurgaon|Noida|Hyderabad|Delhi|Pune|Chennai|Mumbai|Kolkata|Coimbatore|Indore|Jaipur|Ahmedabad|Kochi|Chandigarh|Nagpur)\b'
junior = r'\b(intern(?:ship)?s?|trainee|apprentice(?:ship)?|fresher|entry.level|junior|new associate|graduate engineer|[012]\s*(?:[-–+]|to)\s*[0-3]?\s*(?:years?|yrs?))\b'
closed = r'no longer (?:available|accepting)|(?:job|position|role|posting|applications?) (?:is |are |has been )?(?:closed|filled|expired|removed|not found)|not accepting applications|404 page not found'

async def scan(browser, key):
    root, pattern = sites[key]
    ctx = await browser.new_context(locale='en-US',timezone_id='UTC')
    page = await ctx.new_page()
    page.set_default_timeout(15000)
    async def visit(url):
        res = await page.goto(url, wait_until='domcontentloaded', timeout=22000)
        if not res or not res.ok or urlsplit(page.url).netloc != urlsplit(root).netloc:
            raise ValueError('Unavailable')
        await page.wait_for_timeout(3500)
    links, rows = {}, []
    try:
        await visit(root)
        if key=='dpworld':
            for term in ['apprentice','intern','trainee','graduate']:
                await visit(root+'?keyword='+term)
                try:
                    await page.locator('a[href*="/job/"]').first.wait_for(state='attached',timeout=10000)
                except Exception:
                    print('DP World search:',(await page.locator('body').inner_text())[:160])
                for href,label in await page.locator('a[href*="/job/"]').evaluate_all("els=>els.map(a=>[a.href,a.closest('li')?.innerText||a.parentElement.innerText])"):
                    u=urlsplit(href)
                    m=re.fullmatch(pattern,u.path)
                    if m and u.netloc==urlsplit(root).netloc and re.search(india,label,re.I):
                        links[m[1]]=(m[0],label)
        if key=='web3task':
            await page.wait_for_timeout(3000)
            cards=await page.locator('a[href*="/career/jobs/read"]').evaluate_all("""els=>els.map(a=>{
              let b=a.parentElement;
              while(b && !b.querySelector('h3')) b=b.parentElement;
              return [b?.querySelector('h3')?.innerText||'',b?.innerText||'',a.href];
            })""")
            print('Web3Task links',len(cards),[(c[0],c[2][:100]) for c in cards[:3]])
            for title,body,href in cards:
                u=urlsplit(href)
                mid=re.search(r'(?:^|&)id=(\d+)(?:&|$)',u.query)
                if not mid or u.netloc!=urlsplit(root).netloc or not title or not re.search(junior,body,re.I) or re.search(closed,body,re.I):
                    continue
                loc=re.search(india,body,re.I)
                if not loc or not re.search('apply',body,re.I):
                    continue
                rows.append(dict(id=mid[1],url=href,title=title.strip(),location=loc[1],description=body[:2500],deadline=''))
            return rows
        if key=='cisin':
            cards=await page.locator('a[href*="/job/"]').evaluate_all("""els=>els.map(a=>{
                let b=a.parentElement;
                while(b && !b.innerText.includes('Exp:')) b=b.parentElement;
                return [a.href,b?.innerText||''];
            })""")
            for href,label in cards:
                u=urlsplit(href)
                m=re.fullmatch(pattern,u.path)
                if not m or u.netloc!=urlsplit(root).netloc or not re.search(india,label,re.I):
                    continue
                exp=re.search(r'Exp:\s*(\d+)',label,re.I)
                if exp and int(exp[1])<=2:
                    links[m[1]]=urljoin(root,u.path)
            for ident,url in links.items():
                try:
                    await visit(url)
                    if page.url.rstrip('/')!=url.rstrip('/'):
                        continue
                    title=(await page.locator('h1').first.inner_text(timeout=2000)).strip()
                    body=(await page.locator('body').inner_text()).split(title,1)[-1]
                    exp=re.search(r'\bExperience\s+(\d+)\s*[-–—]\s*(\d+)\s*years?',body,re.I)
                    loc=re.search(r'\bLocation\s+(.{1,220}?)\s+Experience\b',body,re.I|re.S)
                    date=re.search(r'Open through\s+(\d{4}-\d\d-\d\d)',body,re.I)
                    if not exp or int(exp[1])>2 or not loc or not re.search(india,loc[1],re.I):
                        continue
                    if not date or not re.search('Apply now',body[:1200],re.I) or re.search(closed,body,re.I):
                        continue
                    city=re.search(india,loc[1],re.I)[1]
                    summary=re.split('Apply now',body,flags=re.I)[0].split(title)[-1].strip()
                    overview=re.split(r'(?im)^\s*role overview\s*
                    desc=f'Experience: {exp[1]}-{exp[2]} years\n{summary}\n{overview}'
                    rows.append(dict(id=ident,url=url,title=title,location=city+', India' if city.lower()!='india' else city,
                                     description=desc[:5000],deadline=date[1]))
                except Exception as error:
                    print(key,ident,type(error).__name__)
            print('CIS candidates',len(links),'open',len(rows),flush=True)
            return rows
        if key=='codework':
            for href in dict.fromkeys(await page.locator('a[href*="/jobs/"]').evaluate_all("els=>els.map(a=>a.href)")):
                parts=urlsplit(href)
                match=re.fullmatch(pattern,parts.path)
                if not match or parts.netloc!=urlsplit(root).netloc:
                    continue
                job_id=match[1]
                url=root+'/'+job_id
                try:
                    await visit(url)
                    if page.url.rstrip('/')!=url:
                        continue
                    title=(await page.locator('h1').first.inner_text(timeout=2500)).strip()
                    body=await page.locator('body').inner_text()
                    if not re.search(r'\bOpen now\b',body,re.I) or re.search(closed,body,re.I):
                        continue
                    if not await page.locator('a[href$="/register?job='+job_id+'"]').first.is_visible():
                        continue
                    def field(name,section):
                        found=re.search(r'(?im)^\s*'+name+r'\s*:?\s*([^\n]+)',section)
                        return found[1].strip() if found else ''
                    details=re.split('Apply for this role',body,flags=re.I)[-1]
                    loc,exp,pay,edu=[field(name,details) for name in ['Location','Experience','Salary','Education']]
                    info=re.split('Apply for this role',body.split(title,1)[-1],flags=re.I)[0].strip()
                    if not loc or not exp or len(info)<60:
                        continue
                    desc=f'Experience: {exp}\nEducation: {edu}\n{info}'
                    date=field('(?:Application deadline|Closing date|Apply before|Apply by)',body)
                    rows.append(dict(id=job_id,url=url,title=title,location=loc,description=desc[:12000],
                                     deadline=date,salary=pay))
                except Exception as error:
                    print(key,job_id,type(error).__name__)
            print('Codework open postings',len(rows),flush=True)
            return rows
        if not pattern:
            await page.locator('h3').first.wait_for(state='attached',timeout=10000)
            cards=await page.locator('h3').evaluate_all("""els=>els.map(h=>{
              let box=h.parentElement;
              while(box && box.querySelectorAll('h3').length===1){
                const action=Array.from(box.querySelectorAll('a,button')).find(a=>/apply/i.test(a.innerText)&&!a.disabled);
                if(action) return [h.innerText,box.innerText,box.querySelector('a[href*="/career/jobs/read"]')?.href||''];
                box=box.parentElement;
              }
              return null;
            }).filter(Boolean)""")
            print(key,'cards',len(cards),flush=True)
            for title,body,href in cards:
                title=title.strip()
                if not title or re.search(closed,body,re.I) or not re.search(junior,body,re.I):
                    continue
                ident=re.sub('[^a-z0-9]+','-',title.lower()).strip('-')
                url=root
                loc=re.search(india,body,re.I)
                location=loc[1] if loc else ('Bhopal, India' if 'bhopal' in body.lower() else 'Not specified')
                rows.append(dict(id=ident,url=url,title=title,location=location,description=re.sub(r'\S+@\S+','',body)[:3000],deadline=''))
            return rows
        for _ in range(0 if key=='dpworld' else 4):
            for href, label in await page.locator('a[href]').evaluate_all(
                    "els=>els.map(a=>[a.href,a.parentElement.innerText?.slice(0,350)||''])"):
                u = urlsplit(href)
                if u.scheme != 'https' or u.netloc != urlsplit(root).netloc:
                    continue
                m = re.fullmatch(pattern, u.path + ('?'+u.query.split('&')[0] if key=='accenture' else ''))
                if m:
                    links[m[1]] = (m[0], label)
            more = page.get_by_role('button', name=re.compile(r'^(?:show more jobs|load more|next page|next|view more jobs)$',re.I)).first
            if len(links)>=60 or not await more.is_visible() or not await more.is_enabled():
                break
            await more.click(timeout=3000)
            await page.wait_for_timeout(2000)
        print(key, 'discovered', len(links), flush=True)
        candidates = sorted(links.items(),key=lambda x: not re.search(junior,x[1][1],re.I))
        for idx,(ident,(path,label)) in enumerate(candidates[:40 if key=='dpworld' else 24]):
            try:
                url = urljoin(root,path)
                await visit(url)
                if key=='dpworld':
                    try:
                        await page.get_by_text(re.compile(r'^apply now$',re.I)).first.wait_for(timeout=4000)
                    except Exception:
                        pass
                    if idx<3:
                        print('Oracle listing',ident,label[:130],urlsplit(page.url).path,(await page.locator('body').inner_text())[:230],flush=True)
                if ident not in page.url or not re.match(pattern,page.url.split(urlsplit(root).netloc)[-1]):
                    continue
                content = await page.locator('body').inner_text()
                text = re.split(r'\n(?:similar jobs|related jobs|other jobs you might like)\b',content,flags=re.I)[0]
                if key=='dpworld' and (not re.search(r'\bapply now\b',text,re.I) or not re.search(india,text[:900],re.I)):
                    continue
                if re.search(closed,text,re.I) or not re.search(r'\bapply(?: now)?\b',text,re.I):
                    continue
                job = {}
                for raw in await page.locator('script[type="application/ld+json"]').all_text_contents():
                    try:
                        obj = json.loads(raw)
                        if isinstance(obj,dict) and obj.get('@type')=='JobPosting':
                            job = obj
                            break
                    except ValueError:
                        pass
                title = job.get('title') or await page.locator('h1,h2').first.inner_text(timeout=1500)
                if key=='dpworld':
                    title=job.get('title') or (await page.title()).split(' - DP World')[0]
                if key=='agentanalytics':
                    title = label.split('View role')[-1].strip(' :\n') if 'View role' in label else title
                title = re.sub(r'^Job Title:\s*','',title.strip(),flags=re.I)
                loc = re.search(india,text[:1200],re.I) or re.search(india,label,re.I) or re.search(r'Location:\s*([^\n]*'+india+r'[^\n]*)',text,re.I)
                if not loc or not re.search(junior,title+' '+text,re.I) or len(title)>170:
                    continue
                if re.search(r'\b(senior|principal|lead|manager|director|staff)\b',title,re.I):
                    continue
                if key=='agentanalytics':
                    text=text.split('Careers at AgentAnalytics.AI')[-1].split('Apply for this role')[0].strip()
                if key=='accenture':
                    text=text.split('Access Application')[-1].strip()
                body = re.sub(r'\S+@\S+', '',text)
                if key=='dpworld' and 'Apply Before' in body and len(body)>12000:
                    body='Apply Before '+body.split('Apply Before')[-1].strip()[:32]+'\n'+body
                rows.append(dict(id=ident,url=url,title=title,location=loc[1].strip(),description=body[:12000],
                                 deadline=job.get('validThrough') or ''))
            except Exception as error:
                print(key,ident,type(error).__name__)
    except Exception as error:
        print(key,type(error).__name__)
    finally:
        await ctx.close()
    print(key,'candidates',len(rows),flush=True)
    return rows

async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        data = dict(zip(sites,await asyncio.gather(*(scan(browser,k) for k in sites))))
        await browser.close()
        print('Results:', {k:len(v) for k,v in data.items()},flush=True)
    with open('careers.json','w') as output:
        json.dump(dict(checked=int(time.time()*1000),sources=data),output,ensure_ascii=False)

asyncio.run(main())
,body,maxsplit=1)[-1].strip()
                    overview=re.split(r'(?im)^\s*(?:how to apply|related roles|more openings|similar roles|frequently asked questions)\s*
                    desc=f'Experience: {exp[1]}-{exp[2]} years\n{summary}\n{overview}'
                    rows.append(dict(id=ident,url=url,title=title,location=city+', India' if city.lower()!='india' else city,
                                     description=desc[:5000],deadline=date[1]))
                except Exception as error:
                    print(key,ident,type(error).__name__)
            print('CIS candidates',len(links),'open',len(rows),flush=True)
            return rows
        if key=='codework':
            for href in dict.fromkeys(await page.locator('a[href*="/jobs/"]').evaluate_all("els=>els.map(a=>a.href)")):
                parts=urlsplit(href)
                match=re.fullmatch(pattern,parts.path)
                if not match or parts.netloc!=urlsplit(root).netloc:
                    continue
                job_id=match[1]
                url=root+'/'+job_id
                try:
                    await visit(url)
                    if page.url.rstrip('/')!=url:
                        continue
                    title=(await page.locator('h1').first.inner_text(timeout=2500)).strip()
                    body=await page.locator('body').inner_text()
                    if not re.search(r'\bOpen now\b',body,re.I) or re.search(closed,body,re.I):
                        continue
                    if not await page.locator('a[href$="/register?job='+job_id+'"]').first.is_visible():
                        continue
                    def field(name,section):
                        found=re.search(r'(?im)^\s*'+name+r'\s*:?\s*([^\n]+)',section)
                        return found[1].strip() if found else ''
                    details=re.split('Apply for this role',body,flags=re.I)[-1]
                    loc,exp,pay,edu=[field(name,details) for name in ['Location','Experience','Salary','Education']]
                    info=re.split('Apply for this role',body.split(title,1)[-1],flags=re.I)[0].strip()
                    if not loc or not exp or len(info)<60:
                        continue
                    desc=f'Experience: {exp}\nEducation: {edu}\n{info}'
                    date=field('(?:Application deadline|Closing date|Apply before|Apply by)',body)
                    rows.append(dict(id=job_id,url=url,title=title,location=loc,description=desc[:12000],
                                     deadline=date,salary=pay))
                except Exception as error:
                    print(key,job_id,type(error).__name__)
            print('Codework open postings',len(rows),flush=True)
            return rows
        if not pattern:
            await page.locator('h3').first.wait_for(state='attached',timeout=10000)
            cards=await page.locator('h3').evaluate_all("""els=>els.map(h=>{
              let box=h.parentElement;
              while(box && box.querySelectorAll('h3').length===1){
                const action=Array.from(box.querySelectorAll('a,button')).find(a=>/apply/i.test(a.innerText)&&!a.disabled);
                if(action) return [h.innerText,box.innerText,box.querySelector('a[href*="/career/jobs/read"]')?.href||''];
                box=box.parentElement;
              }
              return null;
            }).filter(Boolean)""")
            print(key,'cards',len(cards),flush=True)
            for title,body,href in cards:
                title=title.strip()
                if not title or re.search(closed,body,re.I) or not re.search(junior,body,re.I):
                    continue
                ident=re.sub('[^a-z0-9]+','-',title.lower()).strip('-')
                url=root
                loc=re.search(india,body,re.I)
                location=loc[1] if loc else ('Bhopal, India' if 'bhopal' in body.lower() else 'Not specified')
                rows.append(dict(id=ident,url=url,title=title,location=location,description=re.sub(r'\S+@\S+','',body)[:3000],deadline=''))
            return rows
        for _ in range(0 if key=='dpworld' else 4):
            for href, label in await page.locator('a[href]').evaluate_all(
                    "els=>els.map(a=>[a.href,a.parentElement.innerText?.slice(0,350)||''])"):
                u = urlsplit(href)
                if u.scheme != 'https' or u.netloc != urlsplit(root).netloc:
                    continue
                m = re.fullmatch(pattern, u.path + ('?'+u.query.split('&')[0] if key=='accenture' else ''))
                if m:
                    links[m[1]] = (m[0], label)
            more = page.get_by_role('button', name=re.compile(r'^(?:show more jobs|load more|next page|next|view more jobs)$',re.I)).first
            if len(links)>=60 or not await more.is_visible() or not await more.is_enabled():
                break
            await more.click(timeout=3000)
            await page.wait_for_timeout(2000)
        print(key, 'discovered', len(links), flush=True)
        candidates = sorted(links.items(),key=lambda x: not re.search(junior,x[1][1],re.I))
        for idx,(ident,(path,label)) in enumerate(candidates[:40 if key=='dpworld' else 24]):
            try:
                url = urljoin(root,path)
                await visit(url)
                if key=='dpworld':
                    try:
                        await page.get_by_text(re.compile(r'^apply now$',re.I)).first.wait_for(timeout=4000)
                    except Exception:
                        pass
                    if idx<3:
                        print('Oracle listing',ident,label[:130],urlsplit(page.url).path,(await page.locator('body').inner_text())[:230],flush=True)
                if ident not in page.url or not re.match(pattern,page.url.split(urlsplit(root).netloc)[-1]):
                    continue
                content = await page.locator('body').inner_text()
                text = re.split(r'\n(?:similar jobs|related jobs|other jobs you might like)\b',content,flags=re.I)[0]
                if key=='dpworld' and (not re.search(r'\bapply now\b',text,re.I) or not re.search(india,text[:900],re.I)):
                    continue
                if re.search(closed,text,re.I) or not re.search(r'\bapply(?: now)?\b',text,re.I):
                    continue
                job = {}
                for raw in await page.locator('script[type="application/ld+json"]').all_text_contents():
                    try:
                        obj = json.loads(raw)
                        if isinstance(obj,dict) and obj.get('@type')=='JobPosting':
                            job = obj
                            break
                    except ValueError:
                        pass
                title = job.get('title') or await page.locator('h1,h2').first.inner_text(timeout=1500)
                if key=='dpworld':
                    title=job.get('title') or (await page.title()).split(' - DP World')[0]
                if key=='agentanalytics':
                    title = label.split('View role')[-1].strip(' :\n') if 'View role' in label else title
                title = re.sub(r'^Job Title:\s*','',title.strip(),flags=re.I)
                loc = re.search(india,text[:1200],re.I) or re.search(india,label,re.I) or re.search(r'Location:\s*([^\n]*'+india+r'[^\n]*)',text,re.I)
                if not loc or not re.search(junior,title+' '+text,re.I) or len(title)>170:
                    continue
                if re.search(r'\b(senior|principal|lead|manager|director|staff)\b',title,re.I):
                    continue
                if key=='agentanalytics':
                    text=text.split('Careers at AgentAnalytics.AI')[-1].split('Apply for this role')[0].strip()
                if key=='accenture':
                    text=text.split('Access Application')[-1].strip()
                body = re.sub(r'\S+@\S+', '',text)
                if key=='dpworld' and 'Apply Before' in body and len(body)>12000:
                    body='Apply Before '+body.split('Apply Before')[-1].strip()[:32]+'\n'+body
                rows.append(dict(id=ident,url=url,title=title,location=loc[1].strip(),description=body[:12000],
                                 deadline=job.get('validThrough') or ''))
            except Exception as error:
                print(key,ident,type(error).__name__)
    except Exception as error:
        print(key,type(error).__name__)
    finally:
        await ctx.close()
    print(key,'candidates',len(rows),flush=True)
    return rows

async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        data = dict(zip(sites,await asyncio.gather(*(scan(browser,k) for k in sites))))
        await browser.close()
        print('Results:', {k:len(v) for k,v in data.items()},flush=True)
    with open('careers.json','w') as output:
        json.dump(dict(checked=int(time.time()*1000),sources=data),output,ensure_ascii=False)

asyncio.run(main())
,overview)[0]
                    desc=f'Experience: {exp[1]}-{exp[2]} years\n{summary}\n{overview}'
                    rows.append(dict(id=ident,url=url,title=title,location=city+', India' if city.lower()!='india' else city,
                                     description=desc[:5000],deadline=date[1]))
                except Exception as error:
                    print(key,ident,type(error).__name__)
            print('CIS candidates',len(links),'open',len(rows),flush=True)
            return rows
        if key=='codework':
            for href in dict.fromkeys(await page.locator('a[href*="/jobs/"]').evaluate_all("els=>els.map(a=>a.href)")):
                parts=urlsplit(href)
                match=re.fullmatch(pattern,parts.path)
                if not match or parts.netloc!=urlsplit(root).netloc:
                    continue
                job_id=match[1]
                url=root+'/'+job_id
                try:
                    await visit(url)
                    if page.url.rstrip('/')!=url:
                        continue
                    title=(await page.locator('h1').first.inner_text(timeout=2500)).strip()
                    body=await page.locator('body').inner_text()
                    if not re.search(r'\bOpen now\b',body,re.I) or re.search(closed,body,re.I):
                        continue
                    if not await page.locator('a[href$="/register?job='+job_id+'"]').first.is_visible():
                        continue
                    def field(name,section):
                        found=re.search(r'(?im)^\s*'+name+r'\s*:?\s*([^\n]+)',section)
                        return found[1].strip() if found else ''
                    details=re.split('Apply for this role',body,flags=re.I)[-1]
                    loc,exp,pay,edu=[field(name,details) for name in ['Location','Experience','Salary','Education']]
                    info=re.split('Apply for this role',body.split(title,1)[-1],flags=re.I)[0].strip()
                    if not loc or not exp or len(info)<60:
                        continue
                    desc=f'Experience: {exp}\nEducation: {edu}\n{info}'
                    date=field('(?:Application deadline|Closing date|Apply before|Apply by)',body)
                    rows.append(dict(id=job_id,url=url,title=title,location=loc,description=desc[:12000],
                                     deadline=date,salary=pay))
                except Exception as error:
                    print(key,job_id,type(error).__name__)
            print('Codework open postings',len(rows),flush=True)
            return rows
        if not pattern:
            await page.locator('h3').first.wait_for(state='attached',timeout=10000)
            cards=await page.locator('h3').evaluate_all("""els=>els.map(h=>{
              let box=h.parentElement;
              while(box && box.querySelectorAll('h3').length===1){
                const action=Array.from(box.querySelectorAll('a,button')).find(a=>/apply/i.test(a.innerText)&&!a.disabled);
                if(action) return [h.innerText,box.innerText,box.querySelector('a[href*="/career/jobs/read"]')?.href||''];
                box=box.parentElement;
              }
              return null;
            }).filter(Boolean)""")
            print(key,'cards',len(cards),flush=True)
            for title,body,href in cards:
                title=title.strip()
                if not title or re.search(closed,body,re.I) or not re.search(junior,body,re.I):
                    continue
                ident=re.sub('[^a-z0-9]+','-',title.lower()).strip('-')
                url=root
                loc=re.search(india,body,re.I)
                location=loc[1] if loc else ('Bhopal, India' if 'bhopal' in body.lower() else 'Not specified')
                rows.append(dict(id=ident,url=url,title=title,location=location,description=re.sub(r'\S+@\S+','',body)[:3000],deadline=''))
            return rows
        for _ in range(0 if key=='dpworld' else 4):
            for href, label in await page.locator('a[href]').evaluate_all(
                    "els=>els.map(a=>[a.href,a.parentElement.innerText?.slice(0,350)||''])"):
                u = urlsplit(href)
                if u.scheme != 'https' or u.netloc != urlsplit(root).netloc:
                    continue
                m = re.fullmatch(pattern, u.path + ('?'+u.query.split('&')[0] if key=='accenture' else ''))
                if m:
                    links[m[1]] = (m[0], label)
            more = page.get_by_role('button', name=re.compile(r'^(?:show more jobs|load more|next page|next|view more jobs)$',re.I)).first
            if len(links)>=60 or not await more.is_visible() or not await more.is_enabled():
                break
            await more.click(timeout=3000)
            await page.wait_for_timeout(2000)
        print(key, 'discovered', len(links), flush=True)
        candidates = sorted(links.items(),key=lambda x: not re.search(junior,x[1][1],re.I))
        for idx,(ident,(path,label)) in enumerate(candidates[:40 if key=='dpworld' else 24]):
            try:
                url = urljoin(root,path)
                await visit(url)
                if key=='dpworld':
                    try:
                        await page.get_by_text(re.compile(r'^apply now$',re.I)).first.wait_for(timeout=4000)
                    except Exception:
                        pass
                    if idx<3:
                        print('Oracle listing',ident,label[:130],urlsplit(page.url).path,(await page.locator('body').inner_text())[:230],flush=True)
                if ident not in page.url or not re.match(pattern,page.url.split(urlsplit(root).netloc)[-1]):
                    continue
                content = await page.locator('body').inner_text()
                text = re.split(r'\n(?:similar jobs|related jobs|other jobs you might like)\b',content,flags=re.I)[0]
                if key=='dpworld' and (not re.search(r'\bapply now\b',text,re.I) or not re.search(india,text[:900],re.I)):
                    continue
                if re.search(closed,text,re.I) or not re.search(r'\bapply(?: now)?\b',text,re.I):
                    continue
                job = {}
                for raw in await page.locator('script[type="application/ld+json"]').all_text_contents():
                    try:
                        obj = json.loads(raw)
                        if isinstance(obj,dict) and obj.get('@type')=='JobPosting':
                            job = obj
                            break
                    except ValueError:
                        pass
                title = job.get('title') or await page.locator('h1,h2').first.inner_text(timeout=1500)
                if key=='dpworld':
                    title=job.get('title') or (await page.title()).split(' - DP World')[0]
                if key=='agentanalytics':
                    title = label.split('View role')[-1].strip(' :\n') if 'View role' in label else title
                title = re.sub(r'^Job Title:\s*','',title.strip(),flags=re.I)
                loc = re.search(india,text[:1200],re.I) or re.search(india,label,re.I) or re.search(r'Location:\s*([^\n]*'+india+r'[^\n]*)',text,re.I)
                if not loc or not re.search(junior,title+' '+text,re.I) or len(title)>170:
                    continue
                if re.search(r'\b(senior|principal|lead|manager|director|staff)\b',title,re.I):
                    continue
                if key=='agentanalytics':
                    text=text.split('Careers at AgentAnalytics.AI')[-1].split('Apply for this role')[0].strip()
                if key=='accenture':
                    text=text.split('Access Application')[-1].strip()
                body = re.sub(r'\S+@\S+', '',text)
                if key=='dpworld' and 'Apply Before' in body and len(body)>12000:
                    body='Apply Before '+body.split('Apply Before')[-1].strip()[:32]+'\n'+body
                rows.append(dict(id=ident,url=url,title=title,location=loc[1].strip(),description=body[:12000],
                                 deadline=job.get('validThrough') or ''))
            except Exception as error:
                print(key,ident,type(error).__name__)
    except Exception as error:
        print(key,type(error).__name__)
    finally:
        await ctx.close()
    print(key,'candidates',len(rows),flush=True)
    return rows

async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        data = dict(zip(sites,await asyncio.gather(*(scan(browser,k) for k in sites))))
        await browser.close()
        print('Results:', {k:len(v) for k,v in data.items()},flush=True)
    with open('careers.json','w') as output:
        json.dump(dict(checked=int(time.time()*1000),sources=data),output,ensure_ascii=False)

asyncio.run(main())
