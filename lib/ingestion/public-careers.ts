import {closedNotice,excludedPosting} from '../catalogue/closed-postings';
import {getOpportunityDeadlineEndMs,type OpportunityRecord} from '../opportunities-data';
import {captureAtsNoticeHtml} from './ats-eligibility-and-relevance';
import {closingDate,formatListing} from './employer-feed';

const rules = {
  kraya:['Kraya',/^https:\/\/www\.kraya\.io\/careers\/jobs\?job=([\w-]+)$/],
  cisin:['Cyber Infrastructure (CIS)',/^https:\/\/career\.cisin\.com\/job\/([a-z0-9-]+)\/?$/],
  codework:['Codework Technology',/^https:\/\/interview\.codeworktechnology\.com\/jobs\/(\d+)$/],
  dpworld:['DP World',/^https:\/\/ehpv\.fa\.em2\.oraclecloud\.com\/hcmUI\/CandidateExperience\/en\/sites\/CX_1\/job\/(\d+)\/?$/],
  agentanalytics:['AgentAnalytics.AI',/^https:\/\/www\.agentanalytics\.ai\/careers\/([\w-]+)\/?$/],
  web3task:['Web3Task',/^https:\/\/web3task\.com\/career\/jobs\/read\?(?=(?:type=[\w%-]+&)?id=(\d+)(?:&|$))(?:id=\d+&type=[\w%-]+|type=[\w%-]+&id=\d+)$/],
  eulogik:['Eulogik',/^https:\/\/eulogik\.com\/careers$/],
  vegavid:['Vegavid Technology',/^https:\/\/vegavid\.com\/career$/],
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
  return closingDate(text.match(/(?:apply before|apply by|last date(?: to apply)?|application deadline|closing date|applications close)\s*[:\-]?\s*([^\n]{1,45})/i)?.[1]||'');
}

function unspecifiedInternship(id:string,title:string,summary:string,date:string,now:number,organization:string,url:string):OpportunityRecord {
    const skills=summary.match(/\b(?:Figma|Adobe XD|Python|React\.js|Next\.js|JavaScript|TypeScript|HTML|CSS|Node\.js|Express\.js|REST APIs|LLMs|recruitment|research|writing|AI\/ML|API integration)\b/gi)||[];
    return {id,title,organization:organization,category:'Internships',classification:'Internship',
      location:'Not specified',workMode:'On-site',workModeUnspecified:true,summary,requiredSkills:skills,skillsAreMandatory:false,
      compensation:'Not disclosed',compensationType:'Stipend',...(date.includes("T")?{deadlineExactAt:date}:{}),deadline:date||'Unspecified',
      deadlineType:date?'Officially announced':'Deadline unspecified',availabilityStatus:date.includes('T')?'exact_official_closing_timestamp':date?'official_fixed_deadline':'open_deadline_unspecified',
      eligibleStages:[],eligibleDegrees:[],eligibleBatches:[],requiredExam:'None',maxExperienceMonths:null,experienceRequirementStatus:'unknown',
      officialUrl:url,applicationUrl:url,noticeExcerpt:summary,sourceType:'Official source',sourceName:organization,
      lastChecked:new Date(now).toISOString(),createdBy:'employer-feed',status:'published',verificationStatus:'needs_review'};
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
    result.set(id,unspecifiedInternship(id,title,summary,date,now,'SpazorLabs',spazor));
  }
  return [...result.values()];
}

interface Listing {salary?:string;id:string;title:string;url:string;description:string;location:string;deadline:string}
interface Snapshot {checked:number;sources:Partial<Record<Key,Listing[]>>}
export function renderRows(key:Key,data:Snapshot,now:number) {
  if(!Number.isFinite(data.checked)||data.checked>now||now-data.checked>=24*3600000)return [];
  const [employer,pattern]=rules[key];
  return (data.sources[key]??[]).flatMap<OpportunityRecord>(item=>{
    const match=item.url.match(pattern);
    const id=key==='vegavid'||key==='eulogik'?item.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''):match?.[1];
    if(!match||!item.id||item.id!==id||/\s/.test(item.url)||closedNotice(item.description))return [];
    // Oracle's English US portal renders MM/DD/YYYY, including times in browser local time (UTC on the runner).
    const applyBefore=key==='dpworld'&&item.description.match(/apply before\s*:?\s*(\d\d?)\/(\d\d?)\/(\d{4})(?:,?\s+(\d\d?):(\d\d)\s*(AM|PM))?/i);
    let date=closingDate(item.deadline)||deadline(item.description);
    if(!date&&applyBefore){
      const [,month,day,year,hour,minute,period]=applyBefore;
      const stamp=new Date(Date.UTC(+year,+month-1,+day,hour?+hour%12+(period.toUpperCase()==='PM'?12:0):0,Number(minute||0)));
      if(stamp.getUTCMonth()!==+month-1||stamp.getUTCDate()!==+day)return [];
      date=hour?stamp.toISOString():stamp.toISOString().slice(0,10);
    }
    if(!date&&/\b(?:apply before|application deadline|closing date|applications close)\s*:?\s*\d/i.test(item.description))return [];
    if(item.deadline&&!date)return [];
    const internship=/\bintern(?:ship)?s?\b/i.test(item.title+' '+item.description.slice(0,180));
    if(key==='vegavid'&&item.location==='Not specified'&&item.id==='b-tech-cse-it-interns'&&internship){
      const id='feed-direct-'+key+'-'+item.id;
      if(excludedPosting({id})||(getOpportunityDeadlineEndMs(date)??Infinity)<=now)return [];
      return [unspecifiedInternship(id,item.title,item.description.replace(/\s*APPLY NOW\s*$/i,''),date,data.checked,employer,item.url)];
    }
    if(key==='cisin'&&(!date||!/^Experience: [0-2]-\d+ years\b/.test(item.description)))return [];
    const remote=key==='codework'&&/^remote$/i.test(item.location);
    if(key==='codework'&&(/\bexperience\s*:\s*(?:[3-9]|\d{2,})(?:\s*(?:[-–—+]|to)|\s*(?:years?|yrs?)\b|\s*$)/im.test(item.description)
        ||/\b(?:[3-9]|\d{2,})\s*(?:[-–—]|to)\s*\d+\+?\s*years?\b/i.test(item.description)))return [];
    const location=remote?'Remote · India-based employer (work region unspecified)':item.location;
    const o=formatListing({provider:'ashby',slug:key,employer},{descriptionPlain:item.description,applicationDeadline:date,employmentType:internship?'Internship':''},
      now,item.id,item.title,item.url,location,true);
    if(o&&key==='codework'){
      if(remote)o.workMode='Remote';
      if(item.salary&&/^[\d.,kK₹\s–-]+$/.test(item.salary)&&item.salary.length<=35)
        o.compensation=item.salary+' (as listed, pay period unspecified)';
    }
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
