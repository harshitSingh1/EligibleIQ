import type { OpportunityRecord, AcademicStage } from '../opportunities-data';
import type { PublicExamDefinition, PublicRecurringProgram } from '../programs-exams/types';
import { CAREER_HUBS, EXAM_PATHWAYS, EXPERIENCE_TRACKS, type CareerHubId } from './career-hubs';

export const prompts:Record<CareerHubId,string>={
  freshers:'Check your graduating batch and the experience limit first.',
  'exam-to-career':'Have a scorecard? Find who accepts it and where to apply separately.',
  'government-tech':'Start with your engineering discipline, then check the selection exam.',
  'open-source':'New to open source? Pick a project and try one beginner issue.',
  internships:'Check the dates against your semester before you apply.',
  hackathons:'Check team size and the submission deadline before inviting friends.',
  'developer-programs':'Choose a skill to practise or a campus community to lead.',
  'virtual-experience':'Simulations are not employment. Use them to try out a role.',
  'research-fellowships':'Step 1: Pick your qualification. Check funding in the notice.',
  scholarships:'Financial eligibility is never inferred. Check income and domicile rules.',
  apprenticeships:'Supervised training, distinct portals. Match your qualification to the scheme.',
};

const clean=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const aliases:Record<string,string>={
  'tcs nqt':'tcs-direct-nqt','tcs recruitment':'tcs-direct-nqt','tcs company hiring':'tcs-direct-nqt',
  'tcs all india nqt hiring':'tcs-direct-nqt','tcs ion nqt':'tcs-ion-nqt',
  'gate':'gate-psu-research','gate based recruitment':'gate-psu-research',
  'barc oces dgfs':'barc-oces-dgfs','barc oces and dgfs':'barc-oces-dgfs',
  'national career service':'ncs-career-schemes','drdo rac':'drdo-rac-scientist',
  powergrid:'powergrid-recruitment','google summer of code':'gsoc','lfx':'lfx-mentorship',
  'good first issue':'first-contribution','aicte internship portal':'aicte-internships',
  aicte:'aicte-internships','isro internships':'isro-internship',
  'smart india hackathon':'sih','google cloud arcade':'cloud-arcade',
  'job simulations':'forage-simulations','national schemes':'national-scholarship-portal',
  'state domicile portals':'state-schemes','income need based aid':'income-based-aid',
  'aicte student schemes':'aicte-pragati-saksham-swanath',
  'nats 2 0 portal moe':'nats','naps portal msde':'naps',
  'graduate apprenticeship track':'graduate-apprenticeships','technician trade track':'technician-apprenticeships',
};
export function routeKey(title:string){
  const key=clean(title);
  return Object.hasOwn(aliases,key)?aliases[key]:key.replaceAll(' ','-');
}

export function uniqueListings(items:OpportunityRecord[]){
  const ids=new Set<string>(), identities=new Set<string>();
  return items.filter(o=>{
    const key=JSON.stringify([o.organization.trim().toLowerCase(),o.title.trim().toLowerCase(),
      o.officialUrl?.split('#')[0].replace(/\/$/,''),o.deadline,o.location,o.workMode,o.eligibleBatches,o.eligibleDegrees,o.eligibleStages]);
    if(ids.has(o.id)||identities.has(key))return false;
    ids.add(o.id);identities.add(key);return true;
  });
}

export type RouteCard={
  key:string;title:string;summary:string;url:string;tag:string;
  steps?:readonly {label:string;detail:string}[];
  program?:PublicRecurringProgram;exam?:PublicExamDefinition;
};

export function prepareRoutes(hub:CareerHubId,programs:PublicRecurringProgram[],definitions:PublicExamDefinition[]){
  const cards=new Map<string,RouteCard>();
  const add=(title:string,summary:string,url:string,tag:string,steps?:RouteCard['steps'])=>{
    const key=routeKey(title);
    if(!cards.has(key))cards.set(key,{key,title,summary,url,tag,steps});
  };
  if(hub==='exam-to-career'){
    const explanations={
      tcs_ion_nqt:'Get a scorecard, then apply to participating employers. Each sets its own cutoff.',
      tcs_company:'Apply directly to a TCS drive. Check its batch, marks and backlog rules.',
      gate:'Use your paper score to apply separately to each PSU or research lab.',
    };
    for(const x of EXAM_PATHWAYS)add(x.title,explanations[x.id],x.portalUrl,x.kind,x.steps);
    for(const exam of definitions){
      const key=[exam.officialName,exam.shortTitle,...exam.aliases??[]].map(routeKey).find(k=>cards.has(k))??routeKey(exam.officialName);
      if(!cards.has(key))add(exam.officialName,exam.subtitle,exam.officialWebsiteUrl,exam.badge);
      cards.get(key)!.exam=exam;
    }
  }
  for(const t of EXPERIENCE_TRACKS[hub]??[])add(t.label,t.summary,t.portalUrl,t.cue,t.stepDetails);
  for(const g of CAREER_HUBS[hub].guides)add(g.title,g.subtitle,g.url,g.tag);
  for(const p of programs){
    const key=[p.slug,routeKey(p.name)].find(k=>cards.has(k))??p.slug;
    if(!cards.has(key))cards.set(key,{key,title:p.name,summary:p.overview,url:p.url,tag:p.categoryLabel});
    const card=cards.get(key)!;
    card.program=p;
    if(!card.steps)card.steps=p.stepDetails;
  }
  return [...cards.values()];
}

export function stageRank(o:OpportunityRecord,stage?:AcademicStage){
  if(!stage||!o.eligibleStages?.length)return 1;
  return o.eligibleStages.includes(stage)?0:2;
}
export function stageTag(stage?:AcademicStage){
  if(!stage)return undefined;
  if(stage==='First Year'||stage==='Second Year')return 'early_year';
  if(stage==='Third Year')return 'pre_final_year';
  if(stage==='Final Year')return 'final_year';
  return 'fresh_graduate';
}
