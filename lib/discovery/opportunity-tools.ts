import { type OpportunityRecord, getIstCalendarDateKey } from '@/lib/opportunities-data';
import { isLivePublicRecord, hasRecordedVerificationEvidence } from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';
import { parseLocalCalendarDate } from '@/lib/tracker/tracker-calendar-engine';
import { verifiedExplorerRecords } from './student-pathways';
import { matchesCareerHub } from './career-hubs';

export type PublicCalendarEvent = {id:string; opportunityId:string; slug:string; title:string; organization:string; date:string; kind:'opening'|'deadline'|'assessment'; source:string};
export function publicCalendarEvents(records:OpportunityRecord[],now=new Date()):PublicCalendarEvent[]{
 const today=getIstCalendarDateKey(now);
 return records.flatMap(o=>{
  if(!isLivePublicRecord(o)||!hasRecordedVerificationEvidence(o)||o.verificationStatus!=='officially_verified'||o.sourceType!=='Official source')return [];
  const d=evaluateCanonicalDeadlineIntelligence({opportunity:o,referenceDateKey:today,referenceNowIso:now.toISOString()});
  if(d.hasUncertainty||!['Officially announced','Extended'].includes(o.deadlineType))return [];
  const events:PublicCalendarEvent[]=[];
  const add=(kind:PublicCalendarEvent['kind'],date:string|null|undefined)=>{
   if(!date||!parseLocalCalendarDate(date)||date<today)return;
   events.push({id:o.id+':'+kind,opportunityId:o.id,slug:o.slug||o.id,title:o.title,organization:o.organization,date,kind,source:o.officialUrl});
  };
  if(d.isNotYetOpen)add('opening',d.openingDateKey);
  if(d.isApplicationsOpen||d.isNotYetOpen)add('deadline',d.normalizedDateKey);
  // Assessment date must be explicitly recorded in the public catalogue, not inferred from requiredExam.
  add('assessment',o.assessmentDate);
  return events;
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}
export const DISCOVERY_COLLECTIONS=[
 {id:'first-year',title:'First-year launchpad',subtitle:'Explicitly welcomes first-year students',tone:'rose',predicate:(o:OpportunityRecord)=>o.eligibleStages.includes('First Year')||o.firstYearFriendly===true},
 {id:'gov-it',title:'Government IT careers',subtitle:'Public technology and computing roles',tone:'blue',predicate:(o:OpportunityRecord)=>matchesCareerHub(o,'government-tech')&&/\b(IT|software|computer|cyber|informatics|data science)\b/i.test(o.title+' '+o.classification)},
 {id:'freshers',title:'Start from zero',subtitle:'Fresher recruitment pathways',tone:'violet',predicate:(o:OpportunityRecord)=>matchesCareerHub(o,'freshers')},
 {id:'open-source',title:'Build in the open',subtitle:'Open-source programs',tone:'blue',predicate:(o:OpportunityRecord)=>o.category==='Open source'},
 {id:'funding',title:'Fund your education',subtitle:'Scholarship opportunities',tone:'rose',predicate:(o:OpportunityRecord)=>o.category==='Scholarships'},
 {id:'research',title:'Research your curiosity',subtitle:'Research and fellowship programs',tone:'violet',predicate:(o:OpportunityRecord)=>matchesCareerHub(o,'research-fellowships')},
] as const;
export function collectionRecords(records:OpportunityRecord[],id:string,now=new Date()){
 const collection=DISCOVERY_COLLECTIONS.find(c=>c.id===id);
 return collection?verifiedExplorerRecords(records,now).filter(collection.predicate):[];
}
export function comparisonRows(records:OpportunityRecord[]){
 const value=(v:unknown)=>typeof v==='string'&&v.trim()?v.trim():'Not specified';
 const list=(v:readonly (string|number)[]|undefined)=>v?.length?v.join(', '):'Not specified';
 return [
 ['Category',...records.map(o=>o.category)],
 ['Degrees',...records.map(o=>list(o.eligibleDegrees))],
 ['Academic stages',...records.map(o=>list(o.eligibleStages))],
 ['Graduation batches',...records.map(o=>list(o.eligibleBatches))],
 ['Required skills',...records.map(o=>list(o.requiredSkills))],
 ['Required exam',...records.map(o=>value(o.requiredExam))],
 ['Application fee',...records.map(o=>value(o.applicationFee))],
 ['Compensation / benefits',...records.map(o=>value(o.compensation))],
 ['Work mode',...records.map(o=>value(o.workMode))],
 ['Application deadline',...records.map(o=>value(o.deadline))],
 ['Selection process',...records.map(o=>value(o.selectionProcess))],
 ['Required documents',...records.map(o=>list(o.requiredDocuments))],
 ];
}
