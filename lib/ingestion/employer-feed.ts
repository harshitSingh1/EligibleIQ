import {closedNotice,excludedPosting} from '../catalogue/closed-postings';
import {hiringContact} from './hiring-contact';
import {descriptionTerms} from '../passport/listing-terms';
import type { OpportunityRecord } from '../opportunities-data';
import { getOpportunityDeadlineEndMs } from '../opportunities-data';
import { analyzeAtsPosting, captureAtsNoticeHtml, captureAtsNoticePlain,
  evaluateLightweightAtsListingPromising, type AtsProviderSlug } from './ats-eligibility-and-relevance';

export type Board = { provider:AtsProviderSlug; slug:string; employer:string };
const providers:Record<AtsProviderSlug,Record<string,string>> = {
  greenhouse: {
    cclfg:'CC&L Financial Group',
    gleanwork:'Glean', commvault:'Commvault', commerceiq:'CommerceIQ',
    greenlandinvestmentmanagement:'Greenland Investment Management',
    galaxydigitalservices:'Galaxy', addepar1:'Addepar', frazierdeeter:'Frazier & Deeter',
    fictiv:'Fictiv', xometry:'Xometry',
    'karya':'Karya',
    'blenheimchalcotindia':'Blenheim Chalcot India',
    'alphasense':'AlphaSense',
    'ethoslife':'Ethos Life',
    'workera':'Workera AI',
    'formaaiinc':'Forma.ai',
    'scopely':'Scopely',
    'earnin':'EarnIn',
    'agoda':'Agoda',
    'smartsheetur':'Smartsheet University',
    'graphcore-early-careers':'Graphcore',
    'nice':'NICE',
    'connectwise':'ConnectWise',
    'capco':'Capco',
    'accordionindia':'Accordion India',
    'zetaglobal':'Zeta Global',
    'arcesiumllc':'Arcesium',
    'coherehealth':'Cohere Health',
    'doordashindia':'DoorDash India',
    'formaaiinc3':'Forma.ai India Campus',
    'point72':'Point72',
    'guidepoint':'Guidepoint',
    'landor':'Landor',
    'oliverseapac':'OLIVER',
    'freshprints':'Fresh Prints',
    'devrev':'DevRev',
    'apolloio':'Apollo.io',
    'ivalua':'Ivalua',
    'zinnia':'Zinnia',
    'flexport':'Flexport',
    'theknotworldwide':'The Knot Worldwide',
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
    hive:'Hive', brevo:'Brevo', ekimetrics:'Ekimetrics',
    'Wayground':'Wayground',
    'weekdayworks':'Weekday',
    'merklescience':'Merkle Science',
    'neuron7':'Neuron7',
    'stable-money1':'Stable Money',
    'drivetrain':'Drivetrain',
    'veeva':'Veeva',
    'endpointclinical':'Endpoint Clinical',
    'ttecdigital':'TTEC Digital',
    'paytmpayments':'Paytm Payments Services',
    'dozee':'Dozee',
    'getwingapp':'Wing Assistant',
    'biocatch':'BioCatch',
    'cin7':'Cin7',
    'entrata':'Entrata',
    'thinkahead':'AHEAD',
    'pattern':'Pattern',
    'kpler':'Kpler',
    'Sprinto':'Sprinto',
    'mactores':'Mactores',
    'sonarsource':'Sonar',
    paytm:'Paytm', fampay:'Fam (FamPay)', meesho:'Meesho', hevodata:'Hevo Data',
    sarvam:'Sarvam AI', sarvamai:'Sarvam AI', clevertap:'CleverTap', slice:'slice',
    kong:'Kong', dnb:'Dun & Bradstreet', weloglobal:'Welo Global', wooga:'Wooga',
    rackspace:'Rackspace', pliant:'Pliant', binance:'Binance', quizizz:'Quizizz',
    dunzo:'Dunzo', zepto:'Zepto', games24x7:'Games24x7', quizlet:'Quizlet',
  },
  ashby: {
    verto:'Verto',
    litmus:'Litmus', novo:'Novo', atlys:'Atlys', newtonx:'NewtonX',
    saturnlabs:'Saturn Labs', lyzr:'Lyzr', 'flagright.com':'Flagright',
    rojointegrations:'Rojo Integrations', evaratus:'Evaratus', emidat:'Emidat',
    'libra':'Libra AI',
    'composio':'Composio',
    'humanarchive':'Human Archive',
    'aspora':'Aspora',
    'certa':'Certa',
    'ema':'Ema',
    'opengov':'OpenGov',
    'sardine':'Sardine',
    'neuralconcept':'Neural Concept',
    'blitzy':'Blitzy',
    'deliveroo':'Deliveroo',
    'liveramp-inc':'LiveRamp',
    'applausejobs':'Applause',
    'sciencelogic':'ScienceLogic',
    'gainsight':'Gainsight',
    'roundglass':'Roundglass',
    'poshmark':'Poshmark',
    'verint':'Verint',
    'almabase':'Almabase',
    'amplitude':'Amplitude',
    'secfix':'Secfix',
    'qlub':'qlub',
    'deepgram':'Deepgram',
    'plotlineso':'Plotline',
    'coderabbit':'CodeRabbit',
    'temporal':'Temporal',
    'bolna':'Bolna',
    'ontic':'Ontic',
    'sensor-tower':'Sensor Tower',
    'bureau':'Bureau',
    'prosus':'Prosus',
    'ciroos':'Ciroos',
    'hirehangar':'Hire Hangar',
    'illumio':'Illumio',
    'junipersquare':'Juniper Square',
    'Meraki-Labs':'Meraki Labs',
    'pramaana-labs':'Pramaana Labs',
    'nexus-cognitive':'Nexus One',
    'Nivoda':'Nivoda',
    'datasnipper':'DataSnipper',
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

export function closingDate(value:string) {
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
    if(b.slug==='cclfg') return 'https://cclfg.cclgroup.com/careers/opportunities/posting/?gh_jid='+id;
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
  return formatListing(b,j,now,id,title,officialUrl,location);
}

// Direct employers use the same plain-text analysis as Ashby. URLs are validated by the caller.
export function formatListing(b:Board,j:Row,now:number,id:string,title:string,officialUrl:string,location:string,direct=false):OpportunityRecord|null {
  const gh=b.provider==='greenhouse', lever=b.provider==='lever', c=row(j.categories);
  if(excludedPosting({officialUrl}) || !officialUrl || !title || !location || title.length>200 || location.length>260) return null;
  const input={title,primaryLocation:location,workplaceTypeHint:str(j.workplaceType),isRemoteHint:j.isRemote===true};
  const geo=evaluateLightweightAtsListingPromising(input);
  if(geo.isExplicitlySeniorTitle || !['india_explicit','india_remote_eligible'].includes(geo.geographicStatus)) return null;
  const parts = Array.isArray(j.lists) ? j.lists.map(item=>str(row(item).text)+' '+str(row(item).content)) : [];
  const capture=gh ? captureAtsNoticeHtml(str(j.content)) : lever
    ? captureAtsNoticeHtml([str(j.description)||str(j.descriptionPlain),...parts,str(j.additional)||str(j.additionalPlain)].join(' '))
    : captureAtsNoticePlain(str(j.descriptionPlain));
  const description=capture.text;
  if(!capture.complete || description.length<60 || closedNotice(description)) return null;
  const range=row(j.salaryRange);
  const salary=range.currency==='INR' && typeof range.min==='number' && typeof range.max==='number'
    ? '₹'+range.min.toLocaleString('en-IN')+' – ₹'+range.max.toLocaleString('en-IN')+' '+str(range.interval) : '';
  const advertised=str(row(j.compensation).compensationTierSummary);
  const analysis=analyzeAtsPosting({...input,provider:b.provider,descriptionText:description,
    employmentTypeHint:str(lever?c.commitment:j.employmentType),
    explicitCompensationText: salary || (/(?:₹|INR)/i.test(advertised)?advertised:'')});
  // These three reviewed Kraya roles list no minimum. Preserve unknown experience.
  const reviewed=direct && b.slug==='kraya' && analysis.audienceCategory==='experience_unknown' &&
    !/\b(?:\d+\+?\s*years?|(?:prior )?experience (?:is )?(?:required|mandatory))\b/i.test(description) &&
    ((id==='client-support-001' && title==='Client Support Executive') ||
     (id==='job-001' && title==='Customer Success & Demo Specialist') ||
     (id==='job-002' && title==='Vendor Onboarding Associate'));
  if((!analysis.eligibleForStudentStaging && !reviewed) ||
    (analysis.minExperienceMonths??0)>24 || !['india_explicit','india_remote_eligible'].includes(analysis.geographicStatus)) return null;
  // Titles can carry stricter requirements than the body returned by a board.
  const titleMinimum=title.match(/\b(\d{1,2})(?:\+|\s*(?:-|–|to)\s*\d{1,2})?\s*(?:yrs?|years?)\b/i);
  if(titleMinimum && Number(titleMinimum[1])>2) return null;
  const terms=descriptionTerms(description);
  const hiringEmail=hiringContact(description);
  const focus=description.search(/(?:minimum qualifications|what you need|requirements|what we.re looking for|qualifications|who you are)/i);
  const noticeExcerpt=description.slice(Math.max(0,focus),Math.max(0,focus)+1500).replace(/\S+@\S+/g,'[contact omitted]');
  if(terms.minExperienceMonths!==undefined && terms.minExperienceMonths>24) return null;
  const date=closingDate(str(j.applicationDeadline)||analysis.explicitDeadlineText||'');
  const end=getOpportunityDeadlineEndMs(date);
  if(end!==null && end<=now) return null;
  const stamp=new Date(now).toISOString();
  const summary = description.length>360 ? description.slice(0,360).replace(/\s+\S*$/,'')+'…' : description;
  return {
    id:'feed-'+(direct?'direct-'+b.slug:boardKey(b))+'-'+id, title, organization:b.employer, location,
    classification:analysis.employmentType, category:analysis.category, summary,
    workMode:analysis.workMode, workModeUnspecified:!analysis.observedWorkMode,
    compensation:analysis.disclosedCompensation?.slice(0,160)||'Not disclosed', compensationType:analysis.compensationType,
    deadline:date || 'Unspecified',deadlineType:date?'Officially announced':'Deadline unspecified',
    ...(date.includes('T')?{deadlineExactAt:date}:{}),
    availabilityStatus:date.includes('T')?'exact_official_closing_timestamp':date?'official_fixed_deadline':'open_deadline_unspecified',
    eligibleStages:analysis.eligibleStages, eligibleDegrees:analysis.eligibleDegrees, eligibleBatches:analysis.eligibleBatches,
    ...(analysis.minExperienceMonths!==undefined?{minExperienceMonths:analysis.minExperienceMonths}:{}),
    maxExperienceMonths:analysis.maxExperienceMonths, experienceRequirementStatus:analysis.experienceRequirementStatus,
    ...(hiringEmail?{hiringEmail}:{}),noticeExcerpt,
    ...terms,experiencePreferred:analysis.experienceRequirementLevel==='preferred',
    unknownEligibilityFields:terms.internshipAlternative ? analysis.unknownEligibilityFields.filter(f=>f!=='experience') : analysis.unknownEligibilityFields, requiredSkills:analysis.requiredSkills.slice(0,18),
    skillsAreMandatory:false,requiredExam:'None',officialUrl,applicationUrl:officialUrl,
    sourceName:direct?b.employer:b.employer+' · '+b.provider,sourceType:'Official source',lastChecked:stamp,
    status:'published',createdBy:'employer-feed',verificationStatus:'needs_review'
  };
}

export function readBoard(b:Board,data:unknown,now:number, counts?:{raw:number; rejected:number; duplicates:number}) {
  const items=b.provider==='lever'?data:row(data).jobs;
  if(!Array.isArray(items) || items.some(v=>!row(v).id || !str(row(v)[b.provider==='lever'?'text':'title']))) throw Error('Invalid board');
  const found=new Map<string,OpportunityRecord>();
  let accepted=0;
  for(const item of items) {
    const o=toOpening(b,item,now);
    if(o) {accepted++; found.set(o.id,o);}
  }
  if(counts) {
    counts.raw=items.length;
    counts.rejected=items.length-accepted;
    counts.duplicates=accepted-found.size;
  }
  return [...found.values()];
}
