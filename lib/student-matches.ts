import {getOpportunityDeadlineEndMs,type OpportunityRecord,type StudentProfile} from './opportunities-data';
import {evaluateHardOpportunityEligibility} from './passport/eligibility-recommendation-engine';
import {fitsAudience} from './passport/profile-preferences';

export function shortlist(jobs:OpportunityRecord[],p:StudentProfile,now:number){
  const skills=new Set(p.skills.map(x=>x.trim().toLowerCase()));
  const seen=new Set<string>();
  return jobs.flatMap(o=>{
    if(o.isDemoData||seen.has(o.id)||!fitsAudience(o,p.genderEligibility)||!/^https:\/\//i.test(o.officialUrl))return [];
    const end=getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity;
    if(end<=now)return [];
    const check=evaluateHardOpportunityEligibility(o,p);
    const hits=o.requiredSkills.filter(x=>skills.has(x.toLowerCase()));
    if(check.outcome==='potential_mismatch'||(check.outcome!=='eligible'&&!hits.length))return [];
    seen.add(o.id);
    return [{o,end,hits,eligible:check.outcome==='eligible'}];
  }).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.hits.length-a.hits.length||a.end-b.end);
}
