"""Collect public, rendered vacancies only. No login, resume uploads or application submissions."""
import asyncio, json, re, time
from urllib.parse import urlsplit, urljoin
from playwright.async_api import async_playwright

sites = {
 'seagate': ('https://seagatecareers.com/search/?q=&locationsearch=India', r'/job/[^/?#]+/(\d+)-en_US/?'),
 'accenture': ('https://www.accenture.com/in-en/careers/jobsearch?jt=Experience%3A%200-2%20years', r'/in-en/careers/jobdetails\?id=([\w-]+)'),
 'microsoft': ('https://apply.careers.microsoft.com/careers?location=India&domain=microsoft.com&query=intern', r'/careers/(?:job|position)/(\d+)'),
 'tata': ('https://jobs.tatacommunications.com/jobs', r'/jobs/(\d+)'),
}
india = r'\b(India|Bengaluru|Bangalore|Gurugram|Gurgaon|Noida|Hyderabad|Delhi|Pune|Chennai|Mumbai|Kolkata|Coimbatore|Indore|Jaipur|Ahmedabad|Kochi|Chandigarh|Nagpur)\b'
junior = r'\b(intern(?:ship)?|trainee|apprentice|fresher|entry.level|junior|new associate|graduate engineer|[012]\s*(?:[-–+]|to)\s*[0-3]?\s*(?:years?|yrs?))\b'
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
                title = re.sub(r'^Job Title:\s*','',title.strip(),flags=re.I)
                loc = re.search(india,text[:1200],re.I) or re.search(r'Location:\s*([^\n]*'+india+r'[^\n]*)',text,re.I)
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
    with open('careers.json','w') as output:
        json.dump(dict(checked=int(time.time()*1000),sources=data),output,ensure_ascii=False)

asyncio.run(main())
