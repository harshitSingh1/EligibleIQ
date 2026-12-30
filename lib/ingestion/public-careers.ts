import {closedNotice,excludedPosting} from '../catalogue/closed-postings';
import {getOpportunityDeadlineEndMs,type OpportunityRecord} from '../opportunities-data';
import {captureAtsNoticeHtml} from './ats-eligibility-and-relevance';
import {closingDate,formatListing} from './employer-feed';

const rules = {
  microsoft:['Microsoft',/^https:\/\/apply\.careers\.microsoft\.com\/careers\/(?:job|position)\/(\d+)$/],
  tata:['Tata Communications',/^https:\/\/jobs\.tatacommunications\.com\/jobs\/(\d+)$/],
  seagate:['Seagate',/^https:\/\/seagatecareers\.com\/job\/[\w%()-]+\/(\d+)-en_US\/?$/],
  accenture:['Accenture',/^https:\/\/www\.accenture\.com\/in-en\/careers\/jobdetails\?id=([\w-]+)$/],
} as const;
type Key = keyof typeof rules;
const snapshot='https://raw.githubusercontent.com/harshitSingh1/EligibleIQ/career-snapshot/careers.json';
const spazor='https://www.spazorlabs.com/careers';
export const careerPages=[
  {career:true,key:'spazorlabs' as const,organization:'SpazorLabs',url:spazor},
  ...(Object.keys(rules) as Key[]).map(key=>({career:true,key,organization:rules[key][0],url:snapshot}))
];

function deadline(text:string) {
  return closingDate(text.match(/(?:apply by|last date(?: to apply)?|application deadline|closing date|applications close)\s*[:\-]?\s*([^\n]{1,45})/i)?.[1]||'');
}

export function internships(html:string,now:number){
  const clean=(s:string)=>captureAtsNoticeHtml(s).text.trim();
  const content=clean(html);
  if(!/submit application/i.test(content)||closedNotice(content)||/not (?:currently )?hiring|no (?:current )?openings/i.test(content))return [];
  const result=new Map<string,OpportunityRecord>();
  for(const m of html.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h[123]\b|<form\b|$)/gi)){
    const title=clean(m[1]), summary=clean(m[2]).slice(0,500);
    if(!/\bintern$/i.test(title)||title.length>100||summary.length<12||/\b(closed|filled|expired|cancelled)\b/i.test(summary))continue;
    const id='feed-direct-spazorlabs-'+title.toLowerCase().replace(/[^a-z0-9]+/g,'-');
    const date=deadline(summary)||deadline(content.split(title)[0].split(/open roles/i)[0]);
    if(excludedPosting({id})||(getOpportunityDeadlineEndMs(date)??Infinity)<=now)continue;
    const skills=summary.match(/\b(?:Figma|Adobe XD|Python|React\.js|Next\.js|JavaScript|TypeScript|HTML|CSS|Node\.js|Express\.js|REST APIs|LLMs|recruitment|research|writing|AI\/ML|API integration)\b/gi)||[];
    result.set(id,{id,title,organization:'SpazorLabs',category:'Internships',classification:'Internship',
      location:'Not specified',workMode:'On-site',workModeUnspecified:true,summary,requiredSkills:skills,skillsAreMandatory:false,
      compensation:'Not disclosed',compensationType:'Stipend',deadline:date||'Unspecified',
      deadlineType:date?'Officially announced':'Deadline unspecified',availabilityStatus:date?'official_fixed_deadline':'open_deadline_unspecified',
      eligibleStages:[],eligibleDegrees:[],eligibleBatches:[],requiredExam:'None',maxExperienceMonths:null,experienceRequirementStatus:'unknown',
      officialUrl:spazor,applicationUrl:spazor,noticeExcerpt:summary,sourceType:'Official source',sourceName:'SpazorLabs',
      lastChecked:new Date(now).toISOString(),createdBy:'employer-feed',status:'published',verificationStatus:'needs_review'});
  }
  return [...result.values()];
}

interface Listing {id:string;title:string;url:string;description:string;location:string;deadline:string}
interface Snapshot {checked:number;sources:Record<Key,Listing[]>}
export function renderRows(key:Key,data:Snapshot,now:number) {
  if(!Number.isFinite(data.checked)||data.checked>now||now-data.checked>=24*3600000)return [];
  const [employer,pattern]=rules[key];
  return data.sources[key].flatMap(item=>{
    if(!item.id||item.url.match(pattern)?.[1]!==item.id||/\s/.test(item.url))return [];
    const date=closingDate(item.deadline)||deadline(item.description);
    if(item.deadline&&!date)return [];
    const o=formatListing({provider:'ashby',slug:key,employer},{descriptionPlain:item.description,applicationDeadline:date},
      now,item.id,item.title,item.url,item.location,true);
    return o&&!excludedPosting(o)?[{...o,lastChecked:new Date(data.checked).toISOString()}]:[];
  });
}

let cached:Promise<Snapshot>|undefined;
let next=0;
async function download(url:string){
  const res=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8500)});
  if(res.status===404||res.status===410)return '';
  if(!res.ok||Number(res.headers.get('content-length'))>4000000)throw Error('Career page unavailable');
  return res.text();
}
export async function readCareers(b:typeof careerPages[number]){
  if(b.key==='spazorlabs')return internships(await download(spazor),Date.now());
  if(!cached||Date.now()>=next){
    next=Date.now()+60000;
    cached=download(snapshot).then(raw=>JSON.parse(raw));
  }
  return renderRows(b.key,await cached!,Date.now());
}
