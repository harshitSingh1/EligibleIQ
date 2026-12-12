import { CAREER_HUBS, matchesCareerHub, type CareerHubId } from './career-hubs';
import { evaluateEligibility, getIstCalendarDateKey, type StudentProfile, type OpportunityRecord } from '@/lib/opportunities-data';
import { hasRecordedVerificationEvidence, isLivePublicRecord } from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';

export const PATHWAY_GROUPS = [
 {id:'work',label:'Start a career',hubs:['freshers','exam-to-career','government-tech','apprenticeships']},
 {id:'build',label:'Build experience',hubs:['open-source','internships','hackathons','virtual-experience']},
 {id:'learn',label:'Learn and research',hubs:['developer-programs','research-fellowships','scholarships']},
] as const;
export const PATHWAY_DEGREES = ['B.Tech / B.E.','BCA','B.Sc.','MCA','M.Sc.','M.Tech / M.E.','Other'] as const;
export function pathwayOptions(group:string, records:OpportunityRecord[], degree:string, now=new Date()) {
 const hubs = PATHWAY_GROUPS.filter(g=>group==='all'||g.id===group).flatMap(g=>[...g.hubs]);
 const live=verifiedExplorerRecords(records,now);
 return hubs.map(id=>({id,title:CAREER_HUBS[id].title,intro:CAREER_HUBS[id].intro,count:live.filter(o=>matchesCareerHub(o,id as CareerHubId)&&(!degree||(o.eligibleDegrees || []).some(d=>d.toLowerCase().trim()===degree.toLowerCase().trim()))).length}));
}
export function verifiedExplorerRecords(records:OpportunityRecord[],now=new Date()) {
 return records.filter(o=>{
  if(!isLivePublicRecord(o)||!hasRecordedVerificationEvidence(o))return false;
  const d=evaluateCanonicalDeadlineIntelligence({opportunity:o,referenceDateKey:getIstCalendarDateKey(now),referenceNowIso:now.toISOString()});
  return d.isApplicationsOpen&&!d.hasUncertainty;
 });
}
// Explicit exam names only. Do not equate general iON scores with company recruitment.
export function examNameKey(value:string) {return value.trim().toLowerCase().replace(/\s+/g,' ');}
export function examMatches(record:OpportunityRecord, exams:readonly string[]) {
 const required=examNameKey(record.requiredExam||'');
 return !!required&&!['none','unknown','n/a','not specified'].includes(required)&&exams.some(e=>examNameKey(e)===required);
}
export function explorerResults(records:OpportunityRecord[],profile:StudentProfile,now=new Date()) {
 return verifiedExplorerRecords(records,now).map(opportunity=>({opportunity,assessment:evaluateEligibility(opportunity,profile)}));
}
