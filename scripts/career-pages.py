"""Collect public, rendered vacancies only. No login, resume uploads or application submissions."""
import asyncio, json, re, time
from urllib.parse import urlsplit, urljoin
from playwright.async_api import async_playwright

sites = {
 'dpworld': ('https://ehpv.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/jobs?keyword=Apprentice&location=India', r'/hcmUI/CandidateExperience/en/sites/CX_1/job/(\d+)/?'),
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
    ctx = await browser.new_context()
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
        if not pattern or key=='web3task':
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
                if key=='web3task':
                    match=re.fullmatch(re.escape(root+'/read')+r'\?id=(\d+)&type=[\w%-]+',href)
                    if not match:
                        continue
                    ident,url=match[1],href
                loc=re.search(india,body,re.I)
                location=loc[1] if loc else ('Bhopal, India' if 'bhopal' in body.lower() else 'Not specified')
                rows.append(dict(id=ident,url=url,title=title,location=location,description=re.sub(r'\S+@\S+','',body)[:3000],deadline=''))
            return rows
        for _ in range(4):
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
        for ident,(path,label) in candidates[:24]:
            try:
                url = urljoin(root,path)
                await visit(url)
                if ident not in page.url or not re.match(pattern,page.url.split(urlsplit(root).netloc)[-1]):
                    continue
                content = await page.locator('body').inner_text()
                text = re.split(r'\n(?:similar jobs|related jobs|other jobs you might like)\b',content,flags=re.I)[0]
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
                if key=='agentanalytics':
                    title = label.split('View role')[-1].strip(' :\n') if 'View role' in label else title
                title = re.sub(r'^Job Title:\s*','',title.strip(),flags=re.I)
                loc = re.search(india,text[:1200],re.I) or re.search(india,label,re.I) or re.search(r'Location:\s*([^\n]*'+india+r'[^\n]*)',text,re.I)
                if not loc or not re.search(junior,title+' '+text,re.I) or len(title)>170:
                    continue
                if re.search(r'\b(senior|principal|lead|manager|director|staff)\b',title,re.I):
                    continue
                body = re.sub(r'\S+@\S+', '',text)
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
