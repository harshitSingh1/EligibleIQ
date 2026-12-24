import type { OpportunityRecord } from '../opportunities-data';
import { getOpportunityDeadlineEndMs } from '../opportunities-data';
import { analyzeAtsPosting, captureAtsNoticeHtml, captureAtsNoticePlain,
  evaluateLightweightAtsListingPromising, type AtsProviderSlug } from './ats-eligibility-and-relevance';

export type Board = { provider:AtsProviderSlug; slug:string; employer:string };
const providers:Record<AtsProviderSlug,Record<string,string>> = {
  greenhouse: {
    hackerrank:'HackerRank', cloudsek:'CloudSEK', instawork:'Instawork', enterpret:'Enterpret',
    zinnov:'Zinnov', entrupy:'Entrupy', konovo:'Konovo', zyngaearlycareers:'Zynga',
    prodigal:'Prodigal', miq:'MiQ', quince:'Quince', aviatrix:'Aviatrix', conviva:'Conviva',
    stripe:'Stripe', rubrik:'Rubrik', zscaler:'Zscaler', celonis:'Celonis', postman:'Postman',
    razorpaysoftwareprivatelimited:'Razorpay', phonepe:'PhonePe', myntra:'Myntra',
    freshworks:'Freshworks', twilio:'Twilio', okta:'Okta', cloudflare:'Cloudflare',
    coinbase:'Coinbase', groww:'Groww', atlassian:'Atlassian', coursera:'Coursera',
    mongodb:'MongoDB', databricks:'Databricks', sproutsocial:'Sprout Social',
    thoughtworks:'Thoughtworks', browserstack:'BrowserStack', elastic:'Elastic',
  },
  lever: {
    paytm:'Paytm', fampay:'Fam (FamPay)', meesho:'Meesho', hevodata:'Hevo Data',
    sarvam:'Sarvam AI', sarvamai:'Sarvam AI', clevertap:'CleverTap', slice:'slice',
    kong:'Kong', dnb:'Dun & Bradstreet', weloglobal:'Welo Global', wooga:'Wooga',
    rackspace:'Rackspace', pliant:'Pliant', binance:'Binance', quizizz:'Quizizz',
    dunzo:'Dunzo', zepto:'Zepto', games24x7:'Games24x7', quizlet:'Quizlet',
  },
  ashby: {
    airbound:'Airbound', cynlr:'CynLr', 'reo-dev':'Reo.Dev', span:'SPAN',
    certifyos:'CertifyOS', aiprise:'AiPrise', pramaana:'Pramaana Labs', levelai:'Level AI',
    niural:'Niural', commure:'Commure', perplexity:'Perplexity', posthog:'PostHog',
    sarvam:'Sarvam AI', 'sarvam-ai':'Sarvam AI', rippling:'Rippling', deel:'Deel',
    replit:'Replit', cursor:'Cursor', notion:'Notion', linear:'Linear', elevenlabs:'ElevenLabs',
    remote:'Remote', mercor:'Mercor', 'atomicwork':'Atomicwork', 'smallest-ai':'Smallest AI',
  },
};

export const boards = (Object.keys(providers) as AtsProviderSlug[]).flatMap(provider=>
  Object.entries(providers[provider]).map(([slug,employer])=>({provider,slug,employer})));
export const boardKey = (b:Board)=> b.provider+'-'+b.slug;
export function endpoint({provider,slug}:Board) {
  if(provider==='greenhouse') return 'https://boards-api.greenhouse.io/v1/boards/'+slug+'/jobs?content=true';
  if(provider==='lever') return 'https://api.lever.co/v0/postings/'+slug+'?mode=json';
  return 'https://api.ashbyhq.com/posting-api/job-board/'+slug+'?includeCompensation=true';
}

type Row = Record<string,unknown>;
function row(v:unknown):Row { return v && typeof v==='object' && !Array.isArray(v) ? v as Row : {}; }
function str(v:unknown) { return typeof v==='string' ? v.trim() : ''; }

function closingDate(value:string) {
  const exact = value.match(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i);
  if(exact && Number.isFinite(Date.parse(value))) return new Date(value).toISOString();
  const named = value.match(/^(?:\d{4}-\d\d-\d\d|\d{1,2}\s+[A-Za-z]{3,9},?\s+20\d\d|[A-Za-z]{3,9}\s+\d{1,2},?\s+20\d\d)\b/i);
  if(!named) return '';
  const ms=Date.parse(named[0]+' 00:00:00 UTC');
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0,10) : '';
}

function destination(b:Board,id:string,v:unknown) {
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return '';
  const host = b.provider==='lever'?'jobs.lever.co':b.provider==='ashby'?'jobs.ashbyhq.com':'job-boards.greenhouse.io';
  const path = '/'+b.slug+(b.provider==='greenhouse'?'/jobs/':'/')+id;
  // Never forward arbitrary links from a description or a feed's external redirect.
  if(b.provider==='greenhouse' && /^\d+$/.test(id)) {
    const original=str(v);
    if(original && !/^https:\/\//i.test(original)) return '';
    return 'https://'+host+path;
  }
  try {
    const url=new URL(str(v));
    if(url.origin!=='https://'+host || url.username || url.password ||
      url.pathname.toLowerCase()!==path.toLowerCase()) return '';
    return url.origin+url.pathname;
  } catch { return ''; }
}

export function toOpening(b:Board,raw:unknown,now:number):OpportunityRecord|null {
  const j=row(raw), gh=b.provider==='greenhouse', lever=b.provider==='lever';
  if(j.isListed===false || j.isPublished===false || j.closed===true) return null;
  const id=String(j.id??''), title=str(lever?j.text:j.title);
  const officialUrl=destination(b,id,gh?j.absolute_url:lever?j.hostedUrl:j.jobUrl);
  const c=row(j.categories);
  const location=str(gh?row(j.location).name:lever?c.location:j.location);
  if(!officialUrl || !title || !location || title.length>200 || location.length>260) return null;
  const input={title,primaryLocation:location,workplaceTypeHint:str(j.workplaceType),isRemoteHint:j.isRemote===true};
  const geo=evaluateLightweightAtsListingPromising(input);
  if(geo.isExplicitlySeniorTitle || !['india_explicit','india_remote_eligible'].includes(geo.geographicStatus)) return null;
  const parts = Array.isArray(j.lists) ? j.lists.map(item=>str(row(item).text)+' '+str(row(item).content)) : [];
  const capture=gh ? captureAtsNoticeHtml(str(j.content)) : lever
    ? captureAtsNoticeHtml([str(j.description)||str(j.descriptionPlain),...parts,str(j.additional)||str(j.additionalPlain)].join(' '))
    : captureAtsNoticePlain(str(j.descriptionPlain));
  const description=capture.text;
  if(!capture.complete || description.length<60 || /\b(?:no longer accepting applications|position has been filled|applications are closed)\b/i.test(description)) return null;
  const range=row(j.salaryRange);
  const salary=range.currency==='INR' && typeof range.min==='number' && typeof range.max==='number'
    ? '₹'+range.min.toLocaleString('en-IN')+' – ₹'+range.max.toLocaleString('en-IN')+' '+str(range.interval) : '';
  const advertised=str(row(j.compensation).compensationTierSummary);
  const analysis=analyzeAtsPosting({...input,provider:b.provider,descriptionText:description,
    employmentTypeHint:str(lever?c.commitment:j.employmentType),
    explicitCompensationText: salary || (/(?:₹|INR)/i.test(advertised)?advertised:'')});
  if(!analysis.eligibleForStudentStaging || analysis.audienceCategory==='experience_unknown' ||
    (analysis.minExperienceMonths??0)>24 || !['india_explicit','india_remote_eligible'].includes(analysis.geographicStatus)) return null;
  const date=closingDate(str(j.applicationDeadline)||analysis.explicitDeadlineText||'');
  const end=getOpportunityDeadlineEndMs(date);
  if(end!==null && end<=now) return null;
  const stamp=new Date(now).toISOString();
  const summary = description.length>360 ? description.slice(0,360).replace(/\s+\S*$/,'')+'…' : description;
  return {
    id:'feed-'+boardKey(b)+'-'+id, title, organization:b.employer, location,
    classification:analysis.employmentType, category:analysis.category, summary,
    workMode:analysis.workMode, workModeUnspecified:!analysis.observedWorkMode,
    compensation:analysis.disclosedCompensation?.slice(0,160)||'Not disclosed', compensationType:analysis.compensationType,
    deadline:date || 'Unspecified',deadlineType:date?'Officially announced':'Deadline unspecified',
    ...(date.includes('T')?{deadlineExactAt:date}:{}),
    availabilityStatus:date.includes('T')?'exact_official_closing_timestamp':date?'official_fixed_deadline':'open_deadline_unspecified',
    eligibleStages:analysis.eligibleStages, eligibleDegrees:analysis.eligibleDegrees, eligibleBatches:analysis.eligibleBatches,
    ...(analysis.minExperienceMonths!==undefined?{minExperienceMonths:analysis.minExperienceMonths}:{}),
    maxExperienceMonths:analysis.maxExperienceMonths, experienceRequirementStatus:analysis.experienceRequirementStatus,
    unknownEligibilityFields:analysis.unknownEligibilityFields, requiredSkills:analysis.requiredSkills.slice(0,18),
    skillsAreMandatory:false,requiredExam:'None',officialUrl,applicationUrl:officialUrl,
    sourceName:b.employer+' · '+b.provider,sourceType:'Official source',lastChecked:stamp,
    status:'published',createdBy:'employer-feed',verificationStatus:'needs_review'
  };
}

export function readBoard(b:Board,data:unknown,now:number) {
  const items=b.provider==='lever'?data:row(data).jobs;
  if(!Array.isArray(items) || items.some(v=>!row(v).id || !str(row(v)[b.provider==='lever'?'text':'title']))) throw Error('Invalid board');
  const found=new Map<string,OpportunityRecord>();
  for(const item of items) {
    const o=toOpening(b,item,now);
    if(o) found.set(o.id,o);
  }
  return [...found.values()].slice(0,80);
}
