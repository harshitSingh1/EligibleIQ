import { FieldValue } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { isTenantId } from '@/lib/backend/auth/organization-access';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { ApiErrorCode } from '@/lib/backend/core/api-utils';
import { ACADEMIC_STAGES, APPLICATION_STAGES, OPPORTUNITY_CATEGORIES, type StudentProfile, type TrackedApplication } from '@/lib/opportunities-data';
import { isLivePublicRecord,readCatalogueRecord } from '@/lib/catalogue/records';

export class StudentPersistenceError extends Error {
 constructor(public readonly code:ApiErrorCode,message:string){super(message);}
}
const reject=(message:string):never=>{throw new StudentPersistenceError('VALIDATION_ERROR',message);};
function checkedDb(user:VerifiedServerIdentity){
 if(!user.emailVerified||!user.email||!isTenantId(user.uid))throw new StudentPersistenceError('FORBIDDEN','Verified account required.');
 const db=getFirebaseAdminFirestore();if(!db)throw new StudentPersistenceError('EXTERNAL_PROVIDER_UNCONFIGURED','Student data storage unavailable.');
 return db;
}
const coreStrings:Record<string,number>={displayName:100,academicStage:40,degree:60,branch:80,institution:140,digestFrequency:30,quietHours:40};
const coreArrays:Record<string,[number,number]>={skills:[20,50],interests:[15,50],preferredLocations:[10,50],preferredWorkModes:[5,20],qualifiedExams:[10,40],followedPrograms:[20,80],hiddenOpportunityIds:[50,128]};
const extendedStrings=['educationStatus','highestQualification','courseName','currentSemester','academicScore','academicScoreType','academicAchievements','portfolioUrl','githubUrl','linkedInUrl','experienceSummary','careerGoals','willingToRelocate','graduationTimeline','experienceLevel','nationalityEligibility','ageRangeEligibility','genderEligibility','incomeBracketEligibility','headline','homeState','country','timezone','dateFormat','timeFormat','quietHoursStart','quietHoursEnd','browserAlertsState','profileVisibility','onboardingDismissedAt'] as const;
const extendedArrays=['nonTechnicalSkills','programmingLanguages','toolsAndTechnologies','areasOfInterest','skillsToLearn','certifications','opportunityTypesOfInterest','preferredIndustries','preferredRoles','deadlineReminderPreferences'] as const;
const categoryFlags=['applicationDeadlines','applicationFollowUps','assessmentPrep','interviewPrep','personalReminders','opportunityUpdates'];
const visibilityFlags=['showAvatar','showDisplayName','showHeadline','showEducation','showSkills','showProjectsAndExperience','showCertifications','showAchievements','showProfessionalLinks','showCareerGoals'];
function boundedString(value:unknown,field:string,max:number):string{
 if(typeof value!=='string'||value.length>max)reject('Invalid '+field);return (value as string).trim();
}
function boundedArray(value:unknown,field:string,max:number,length:number):string[]{
 if(!Array.isArray(value)||value.length>max||value.some(x=>typeof x!=='string'||x.length>length))reject('Invalid '+field);
 return [...new Set((value as string[]).map(x=>x.trim()).filter(Boolean))];
}
function boundedInt(value:unknown,field:string,min:number,max:number):number{
 if(typeof value!=='number'||!Number.isInteger(value)||value<min||value>max)reject('Invalid '+field);return value as number;
}
function booleanMap(value:unknown,keys:string[],field:string){
 if(!value||typeof value!=='object'||Array.isArray(value))reject('Invalid '+field);
 const obj=value as Record<string,unknown>;const result:Record<string,boolean>={};
 for(const key of keys){if(obj[key]!==undefined){if(typeof obj[key]!=='boolean')reject('Invalid '+field);result[key]=obj[key] as boolean;}}
 return result;
}
/** Only declared student fields are accepted. No account identifiers or role fields can be written. */
export function partitionStudentPatch(body:Record<string,unknown>){
 const core:Record<string,unknown>={},extended:Record<string,unknown>={};
 for(const [field,max] of Object.entries(coreStrings))if(body[field]!==undefined)core[field]=boundedString(body[field],field,max);
 for(const [field,[max,len]] of Object.entries(coreArrays))if(body[field]!==undefined)core[field]=boundedArray(body[field],field,max,len);
 if(core.academicStage!==undefined&&!ACADEMIC_STAGES.includes(core.academicStage as StudentProfile['academicStage']))reject('Invalid academic stage');
 if(core.digestFrequency!==undefined&&!['Daily','Weekly','Closing Soon Only','Paused'].includes(String(core.digestFrequency)))reject('Invalid digest frequency');
 if(Array.isArray(core.interests)&&core.interests.some(x=>!OPPORTUNITY_CATEGORIES.includes(x)))reject('Invalid category');
 if(Array.isArray(core.preferredWorkModes)&&core.preferredWorkModes.some(x=>!['Remote','Hybrid','On-site'].includes(x)))reject('Invalid preferred work mode');
 for(const [key,min,max] of [['graduationYear',2015,2032],['experienceMonths',0,120]] as const)if(body[key]!==undefined)core[key]=boundedInt(body[key],key,min,max);
 if(body.onboardingCompleted!==undefined){if(typeof body.onboardingCompleted!=='boolean')reject('Invalid onboarding state');core.onboardingCompleted=body.onboardingCompleted;}
 for(const field of extendedStrings)if(body[field]!==undefined)extended[field]=boundedString(body[field],field,field.endsWith('Url')?500:2000);
 for(const field of ['portfolioUrl','githubUrl','linkedInUrl'])if(extended[field]){try{const u=new URL(String(extended[field]));if(!['http:','https:'].includes(u.protocol)||u.username||u.password)reject('Invalid professional URL');}catch{reject('Invalid professional URL');}}
 for(const field of extendedArrays)if(body[field]!==undefined)extended[field]=boundedArray(body[field],field,100,200);
 for(const [key,min,max] of [['activeBacklogsCount',0,100],['ageYears',13,120]] as const)if(body[key]!==undefined)extended[key]=boundedInt(body[key],key,min,max);
 if(body.quietHoursEnabled!==undefined){if(typeof body.quietHoursEnabled!=='boolean')reject('Invalid quiet hours');extended.quietHoursEnabled=body.quietHoursEnabled;}
 if(body.notificationCategories!==undefined)extended.notificationCategories=booleanMap(body.notificationCategories,categoryFlags,'notificationCategories');
 if(body.publicProfileFields!==undefined)extended.publicProfileFields=booleanMap(body.publicProfileFields,visibilityFlags,'publicProfileFields');
 return {core,extended};
}
function pick(raw:Record<string,unknown>,fields:readonly string[]){const out:Record<string,unknown>={};for(const key of fields)if(raw[key]!==undefined)out[key]=raw[key];return out;}
const coreKeys=[...Object.keys(coreStrings),...Object.keys(coreArrays),'graduationYear','experienceMonths','onboardingCompleted'];
const extendedKeys=[...extendedStrings,...extendedArrays,'activeBacklogsCount','ageYears','quietHoursEnabled','notificationCategories','publicProfileFields'];
function iso(value:unknown):string|undefined{
 if(typeof value==='string')return value;
 if(value&&typeof value==='object'&&'toDate' in value&&typeof value.toDate==='function')return value.toDate().toISOString();
 return undefined;
}
export async function readStudentProfile(user:VerifiedServerIdentity){
 const db=checkedDb(user);
 const [core,extended]=await Promise.all([db.collection('users').doc(user.uid).get(),db.collection('studentPrivateState').doc(user.uid).get()]);
 if(core.exists&&core.data()?.uid!==undefined&&core.data()?.uid!==user.uid)throw new StudentPersistenceError('FORBIDDEN','Profile ownership mismatch.');
 if(extended.exists&&extended.data()?.uid!==user.uid)throw new StudentPersistenceError('FORBIDDEN','Private profile ownership mismatch.');
 const main=core.data()??{},extra=extended.data()??{};
 const profile={...pick(main,coreKeys),...pick(extra,extendedKeys),uid:user.uid,email:user.email,displayName:typeof main.displayName==='string'?main.displayName:user.displayName??'',onboardingCompleted:main.onboardingCompleted===true,lastUpdatedAt:iso(main.updatedAt)};
 return {exists:core.exists||extended.exists,profile,firestoreWhitelistedDoc:{...pick(main,coreKeys),uid:user.uid,email:user.email},extendedLocalPassportFields:pick(extra,extendedKeys)};
}
export async function writeStudentProfile(user:VerifiedServerIdentity,body:Record<string,unknown>){
 const db=checkedDb(user),{core,extended}=partitionStudentPatch(body);
 await db.runTransaction(async tx=>{
   const main=db.collection('users').doc(user.uid),extra=db.collection('studentPrivateState').doc(user.uid);
   const [m,e]=await Promise.all([tx.get(main),tx.get(extra)]);
   if(m.exists&&m.data()?.uid!==undefined&&m.data()?.uid!==user.uid)throw new StudentPersistenceError('FORBIDDEN','Profile ownership mismatch.');
   if(e.exists&&e.data()?.uid!==user.uid)throw new StudentPersistenceError('FORBIDDEN','Private profile ownership mismatch.');
   tx.set(main,{...(!m.exists?{displayName:user.displayName??'',onboardingCompleted:false}:{}),...core,uid:user.uid,email:user.email,updatedAt:FieldValue.serverTimestamp()},{merge:true});
   if(Object.keys(extended).length)tx.set(extra,{...extended,uid:user.uid,updatedAt:FieldValue.serverTimestamp()},{merge:true});
 });
 return readStudentProfile(user);
}
const appCoreFields=['userId','opportunityId','opportunityTitle','organization','category','deadline','officialUrl','stage','notes','reminderDate'];
const appExtendedFields=['savedAt','appliedAt','nextFollowUpDate','interviewOrAssessmentDate','referenceId','isSavedBookmark','history','lastClientModifiedMs'];
const appId=(uid:string,opp:string)=>uid+'_'+opp;
export function normalizeOwnedApplication(id:string,raw:Record<string,unknown>,uid:string,details?:Record<string,unknown>):TrackedApplication|null{
 if(raw.userId!==uid||!isTenantId(raw.opportunityId)||!APPLICATION_STAGES.includes(raw.stage as TrackedApplication['stage']))return null;
 if(details?.deleted===true)return null;
 return {...pick(raw,appCoreFields),...pick(raw,appExtendedFields),...pick(details??{},appExtendedFields),id,userId:uid,updatedAt:iso(raw.updatedAt)} as unknown as TrackedApplication;
}
export async function listStudentApplications(user:VerifiedServerIdentity){
 const db=checkedDb(user),uid=user.uid;
 const [root,legacy,details]=await Promise.all([db.collection('applications').where('userId','==',uid).limit(501).get(),db.collection('users').doc(uid).collection('applications').limit(501).get(),db.collection('studentApplicationDetails').where('userId','==',uid).limit(501).get()]);
 if([root,legacy,details].some(s=>s.size>500))throw new StudentPersistenceError('UPSTREAM_UNAVAILABLE','Application pagination required.');
 const detailMap=new Map(details.docs.filter(d=>d.data().userId===uid).map(d=>[d.id,d.data()]));
 const rows=new Map<string,TrackedApplication>();
 for(const doc of [...legacy.docs,...root.docs]){
   const raw=doc.data();
   if(raw.userId!==uid||!isTenantId(raw.opportunityId))continue;
   const key=appId(uid,raw.opportunityId),extra=detailMap.get(key);
   const app=normalizeOwnedApplication(key,raw,uid,extra);
   if(app)rows.set(app.opportunityId,app);
 }
 return [...rows.values()];
}
export async function saveStudentApplication(user:VerifiedServerIdentity,body:Record<string,unknown>){
 const db=checkedDb(user),uid=user.uid;
 if(!isTenantId(body.opportunityId))reject('Valid opportunity ID required.');
 const oppId=body.opportunityId as string,id=appId(uid,oppId);
 if(body.stage!==undefined&&!APPLICATION_STAGES.includes(body.stage as TrackedApplication['stage']))reject('Invalid application stage.');
 const patch:Record<string,unknown>={},extra:Record<string,unknown>={};
 for(const [key,max] of [['notes',1000],['reminderDate',40]] as const)if(body[key]!==undefined)patch[key]=boundedString(body[key],key,max);
 for(const key of ['savedAt','appliedAt','nextFollowUpDate','interviewOrAssessmentDate','referenceId'])if(body[key]!==undefined)extra[key]=boundedString(body[key],key,200);
 if(body.isSavedBookmark!==undefined){if(typeof body.isSavedBookmark!=='boolean')reject('Invalid bookmark state');extra.isSavedBookmark=body.isSavedBookmark;}
 return db.runTransaction(async tx=>{
   const ref=db.collection('applications').doc(id),side=db.collection('studentApplicationDetails').doc(id),opp=db.collection('opportunities').doc(oppId);
   const oldLegacy=db.collection('users').doc(uid).collection('applications').doc('app-'+oppId);
   const [existing,detail,source,legacy]=await Promise.all([tx.get(ref),tx.get(side),tx.get(opp),tx.get(oldLegacy)]);
   if(existing.exists&&(existing.data()?.userId!==uid||existing.data()?.opportunityId!==oppId))throw new StudentPersistenceError('FORBIDDEN','Application ownership mismatch.');
   if(detail.exists&&(detail.data()?.userId!==uid||detail.data()?.opportunityId!==oppId))throw new StudentPersistenceError('FORBIDDEN','Application details ownership mismatch.');
   const previous=existing.data()??(legacy.data()?.userId===uid&&legacy.data()?.opportunityId===oppId?legacy.data():undefined);
   const sourceRecord=source.exists?readCatalogueRecord(oppId,source.data()??{}):null;
   if(!previous&&(!sourceRecord||!isLivePublicRecord(sourceRecord)))throw new StudentPersistenceError('NOT_FOUND','Opportunity is not available in the live catalogue.');
   const metadata=sourceRecord&&isLivePublicRecord(sourceRecord)?{opportunityTitle:sourceRecord.title,organization:sourceRecord.organization,category:sourceRecord.category,deadline:sourceRecord.deadline,officialUrl:sourceRecord.officialUrl}:pick(previous??{},['opportunityTitle','organization','category','deadline','officialUrl']);
   const stage=body.stage??previous?.stage??'Saved',now=new Date().toISOString();
   const data={...metadata,userId:uid,opportunityId:oppId,stage,notes:previous?.notes??'',reminderDate:previous?.reminderDate??'',...patch,createdAt:existing.data()?.createdAt??FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()};
   const oldDetails=detail.data()??{};
   const priorHistory=Array.isArray(oldDetails.history)?oldDetails.history.slice(-199):Array.isArray(previous?.history)?previous.history.slice(-199):[];
   const history=(!previous||previous.stage!==stage)?[...priorHistory,{id:now,type:stage==='Applied'?'submitted':previous?'stage_updated':'saved',label:'Application stage: '+stage,...(previous?{fromStage:previous.stage}:{}),toStage:stage,timestamp:now}]:priorHistory;
   const sideData={...pick(previous??{},appExtendedFields),...pick(oldDetails,appExtendedFields),...extra,history,deleted:false,userId:uid,opportunityId:oppId,lastClientModifiedMs:Date.now()};
   tx.set(ref,data);tx.set(side,sideData,{merge:true});
   return normalizeOwnedApplication(id,{...data,updatedAt:now},uid,sideData);
 });
}
export async function removeStudentApplication(user:VerifiedServerIdentity,oppId:string){
 const db=checkedDb(user),uid=user.uid;if(!isTenantId(oppId))reject('Valid opportunity ID required.');
 const id=appId(uid,oppId);
 await db.runTransaction(async tx=>{
   const ref=db.collection('applications').doc(id),side=db.collection('studentApplicationDetails').doc(id);
   const [existing,detail]=await Promise.all([tx.get(ref),tx.get(side)]);
   if(existing.exists&&(existing.data()?.userId!==uid||existing.data()?.opportunityId!==oppId))throw new StudentPersistenceError('FORBIDDEN','Application ownership mismatch.');
   if(detail.exists&&(detail.data()?.userId!==uid||detail.data()?.opportunityId!==oppId))throw new StudentPersistenceError('FORBIDDEN','Application details ownership mismatch.');
   if(existing.exists)tx.delete(ref);
   // Preserve legacy records until reconciled; tombstone prevents deleted records from reappearing.
   tx.set(side,{userId:uid,opportunityId:oppId,deleted:true,updatedAt:FieldValue.serverTimestamp()},{merge:true});
 });
}
