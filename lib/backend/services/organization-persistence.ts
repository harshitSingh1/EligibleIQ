import { randomUUID } from 'node:crypto';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { isTenantId, normalizeOrganizationMembership } from '@/lib/backend/auth/organization-access';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { ACADEMIC_STAGES, OPPORTUNITY_CATEGORIES, type OpportunityRecord } from '@/lib/opportunities-data';
import { hasOrganizationPermission, saveOrSubmitOrganizationOpportunity, createOrUpdateOrganizationCampaign, updateOrganizationProfileByMember, submitOrRespondOrganizationVerification, CAMPAIGN_TYPES, CAMPAIGN_RECURRENCE_CADENCES, ORGANIZATION_TYPES, type OrganizationAccount, type OrganizationPermission, type OrganizationOpportunitySubmission, type OrganizationCampaignRecord, type CampaignRecurrenceCadence, type RecurringProgramCycle } from '@/lib/organizations/organization-engine';
import type { ApiErrorCode } from '@/lib/backend/core/api-utils';

export class OrganizationPersistenceError extends Error {
  constructor(public readonly code: ApiErrorCode, message:string) { super(message); }
}
function invalid(message:string):never {throw new OrganizationPersistenceError('VALIDATION_ERROR',message);}
function forbidden(message:string):never {throw new OrganizationPersistenceError('FORBIDDEN',message);}
function cleanObject<T>(value:T):T {return JSON.parse(JSON.stringify(value));}
function textFields(body:Record<string,unknown>,fields:readonly string[],max=4000) {
  const result:Record<string,string>={};
  for(const field of fields) {const value=body[field];if(value!==undefined){if(typeof value!=='string'||value.length>max)invalid('Invalid '+field);result[field]=value.trim();}}
  return result;
}
function stringList(value:unknown,field:string):string[]{
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>100||value.some(v=>typeof v!=='string'||v.length>200))invalid('Invalid '+field);
  return [...new Set(value as string[])];
}
function httpUrl(value:unknown):boolean {
  try {const u=new URL(String(value));return ['https:','http:'].includes(u.protocol)&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}
}
function isIsoCalendarDate(value:string):boolean {
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if(!m)return false;
  const dt=new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3])));
  return dt.getUTCFullYear()===Number(m[1])&&dt.getUTCMonth()+1===Number(m[2])&&dt.getUTCDate()===Number(m[3]);
}
function parseProgramCycles(value:unknown):RecurringProgramCycle[] {
  if(value===undefined||value===null)return [];
  if(!Array.isArray(value)||value.length>12)invalid('Invalid programCycles');
  const cycles:RecurringProgramCycle[]=[];
  value.forEach((item,idx)=>{
    if(!item||typeof item!=='object')invalid('Invalid program cycle');
    const raw=item as Record<string,unknown>;
    const cycleLabel=typeof raw.cycleLabel==='string'?raw.cycleLabel.trim():'';
    const openingDate=typeof raw.openingDate==='string'?raw.openingDate.trim():'';
    const closingDate=typeof raw.closingDate==='string'?raw.closingDate.trim():'';
    const preparationNotes=typeof raw.preparationNotes==='string'?raw.preparationNotes.trim():'';
    const rawId=typeof raw.id==='string'?raw.id.trim():'';
    if(cycleLabel.length<2||cycleLabel.length>120)invalid('Invalid cycleLabel');
    if(!isIsoCalendarDate(openingDate)||!isIsoCalendarDate(closingDate)||openingDate>closingDate)invalid('Invalid cycle opening or closing date');
    if(preparationNotes.length>1200)invalid('Invalid cycle preparationNotes');
    const id=rawId&&/^[a-zA-Z0-9_-]{1,64}$/.test(rawId)?rawId:`cycle-${idx+1}`;
    cycles.push({id,cycleLabel,openingDate,closingDate,...(preparationNotes?{preparationNotes}:{})});
  });
  return cycles;
}
export function parseOpportunitySubmission(body:Record<string,unknown>):Partial<OrganizationOpportunitySubmission> {
  const strings=textFields(body,['title','classification','summary','locationRestrictions','otherEligibilityCriteria','requiredExam','applicationUrl','openingDate','assessmentDate','applicationFee','deadline','deadlineType','applicationInstructions','selectionProcess','workMode','location','compensation','compensationType','duration','benefits','importantDates','officialSourceUrl','sourcePublicationDate','supportingReferences','clarificationContact','notesForReviewer','organizationChangeResponse']);
  if(!OPPORTUNITY_CATEGORIES.includes(body.category as OpportunityRecord['category']))invalid('Invalid category');
  if(!['Remote','Hybrid','On-site'].includes(strings.workMode))invalid('Invalid work mode');
  if(!['Stipend','Salary','Grant / Scholarship','Prize Pool','Unpaid / Academic'].includes(strings.compensationType))invalid('Invalid compensation type');
  if(!['Officially announced','Historically estimated','Rolling applications','Extended','Closed'].includes(strings.deadlineType))invalid('Invalid deadline type');
  if(!httpUrl(strings.applicationUrl)||!httpUrl(strings.officialSourceUrl))invalid('Valid official URLs required');
  if(strings.assessmentDate!==undefined&&strings.assessmentDate!==''){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(strings.assessmentDate);const dt=m?new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]))):null;if(!m||!dt||dt.getUTCFullYear()!==Number(m[1])||dt.getUTCMonth()+1!==Number(m[2])||dt.getUTCDate()!==Number(m[3]))invalid('Invalid assessmentDate');}
  if(strings.applicationFee!==undefined&&strings.applicationFee!==''&&(strings.applicationFee.length>160||/[\u0000-\u001F\u007F]|<\s*script\b|javascript\s*:|on(?:error|load|click)\s*=/i.test(strings.applicationFee)))invalid('Invalid applicationFee');
  const stages=stringList(body.eligibleStages,'eligibleStages');
  if(stages.some(stage=>!ACADEMIC_STAGES.includes(stage as OpportunityRecord['eligibleStages'][number])))invalid('Invalid academic stage');
  if(!Array.isArray(body.eligibleBatches)||body.eligibleBatches.length>30||body.eligibleBatches.some(x=>typeof x!=='number'||!Number.isInteger(x)))invalid('Invalid graduation years');
  if(typeof body.maxExperienceMonths!=='number'||!Number.isInteger(body.maxExperienceMonths)||body.maxExperienceMonths<0||body.maxExperienceMonths>600)invalid('Invalid experience limit');
  const arrays:Record<string,string[]>={};for(const field of ['tags','eligibleDegrees','eligibleBranches','requiredSkills','requiredDocuments'])arrays[field]=stringList(body[field],field);
  return {...strings,...arrays,category:body.category,eligibleStages:stages,eligibleBatches:body.eligibleBatches,maxExperienceMonths:body.maxExperienceMonths} as Partial<OrganizationOpportunitySubmission>;
}
export async function persistOrganizationMutation(user:VerifiedServerIdentity,orgId:string,body:Record<string,unknown>,kind:'opportunity'|'campaign'|'profile'|'verification'){
  if(!user.emailVerified||!user.email||!isTenantId(user.uid)||!isTenantId(orgId))forbidden('Verified identity and valid tenant required');
  const actor={uid:user.uid,email:user.email!};
  const action=body.action;
  if((kind==='opportunity'||kind==='campaign')&&action!=='save_draft'&&action!=='submit_for_review')invalid('Explicit draft or review action required');
  const targetAction=action==='submit_for_review'?'submit_for_review':'save_draft';
  const permission:OrganizationPermission=kind==='profile'?'edit_org_profile':kind==='verification'?'submit_org_verification':kind==='opportunity'?(targetAction==='submit_for_review'?'submit_opportunity_for_review':'create_edit_opportunity'):(targetAction==='submit_for_review'?'submit_campaign_for_review':'create_edit_campaign');
  const db=getFirebaseAdminFirestore();if(!db)throw new OrganizationPersistenceError('EXTERNAL_PROVIDER_UNCONFIGURED','Organization storage unavailable');
  const nowIso=new Date().toISOString();
  return db.runTransaction(async tx=>{
    const orgRef=db.collection('organizations').doc(orgId);
    const memberRef=db.collection('organizationMemberships').doc(orgId+'_'+user.uid);
    const [orgSnap,memberSnap]=await Promise.all([tx.get(orgRef),tx.get(memberRef)]);
    const membership=memberSnap.exists?normalizeOrganizationMembership(memberSnap.id,memberSnap.data()??{}):null;
    if(!orgSnap.exists||!membership||membership.uid!==user.uid||membership.organizationId!==orgId||membership.status!=='active'||!hasOrganizationPermission(membership.role,permission))forbidden('Organization permission denied');
    if(orgSnap.data()?.id!==undefined&&orgSnap.data()?.id!==orgId)forbidden('Organization ownership mismatch');
    const organization={...orgSnap.data(),id:orgId} as OrganizationAccount;
    if(['Suspended','Archived','Rejected'].includes(organization.organizationStatus))forbidden('Organization is not permitted to make changes');
    const memberships=[membership!];
    const audit=(targetId:string)=>tx.create(db.collection('organizationAuditEvents').doc(randomUUID()),{organizationId:orgId,actorUid:user.uid,action:kind.toUpperCase()+'_'+(kind==='campaign'||kind==='opportunity'?targetAction.toUpperCase():'UPDATED'),targetId,timestamp:nowIso});
    if(kind==='profile'||kind==='verification'){
      let updated:OrganizationAccount|undefined;
      if(kind==='profile'){
        const updates=textFields(body,['displayName','legalName','organizationType','officialWebsite','logoUrl','description','country','stateRegion','city','publicContactInfo','industryDomain','organizationSize','registrationIdentifier'],1200);
        if(updates.organizationType&&!ORGANIZATION_TYPES.includes(updates.organizationType as OrganizationAccount['organizationType']))invalid('Invalid organization type');
        if(updates.officialWebsite&&!httpUrl(updates.officialWebsite))invalid('Invalid official URL');
        const res=updateOrganizationProfileByMember({organization,updates,actorUser:actor,memberships,nowIso});
        if(!res.success||!res.updatedOrganization)invalid(res.error||'Profile update rejected');
        updated=res.updatedOrganization;
      }else{
        const input=textFields(body,['authorityProofSummary','registrationIdentifier','supportingReferences','responseNotes']);
        const res=submitOrRespondOrganizationVerification({organization,actorUser:actor,memberships,authorityProofSummary:input.authorityProofSummary||'',responseNotes:input.responseNotes||'',registrationIdentifier:input.registrationIdentifier,supportingReferences:input.supportingReferences,nowIso});
        if(!res.success||!res.updatedOrganization)invalid(res.error||'Verification update rejected');
        updated=res.updatedOrganization;
      }
      tx.set(orgRef,cleanObject(updated),{merge:true});
      // Revoke stale public projection on material changes. A moderation decision must republish.
      if(updated!.verificationStatus!=='Verified'||updated!.organizationStatus!=='Verified')tx.delete(db.collection('organizationPublicProfiles').doc(orgId));
      audit(orgId);
      const {internalReviewerNotes: _private,...visible}=updated!;void _private;
      return {organization:visible};
    }
    const requestedId=body.recordId;
    if(requestedId!==undefined&&!isTenantId(requestedId))invalid('Invalid record ID');
    const recordId=typeof requestedId==='string'?requestedId:randomUUID();
    const recordRef=db.collection(kind==='campaign'?'campaigns':'organizationOpportunitySubmissions').doc(recordId);
    const existing=await tx.get(recordRef);
    if(requestedId&&!existing.exists)forbidden('Record unavailable');
    if(existing.exists&&existing.data()?.organizationId!==orgId)forbidden('Cross-tenant write denied');
    if(kind==='campaign'){
      const previous=existing.exists?{...existing.data(),id:recordId} as OrganizationCampaignRecord:null;
      if(previous&&!['Draft','Pending Review'].includes(previous.status))forbidden('Published or moderated campaign requires separate review workflow');
      const strings=textFields(body,['title','description','campaignType','startDate','endDate','applicationInstructions','officialCampaignUrl','recurrenceCadence','preparationInformation']);
      if(!CAMPAIGN_TYPES.includes(strings.campaignType as OrganizationCampaignRecord['campaignType'])||!httpUrl(strings.officialCampaignUrl))invalid('Invalid campaign type or URL');
      const isRecurringProgram=body.isRecurringProgram===true;
      if(isRecurringProgram&&strings.recurrenceCadence&&!CAMPAIGN_RECURRENCE_CADENCES.includes(strings.recurrenceCadence as CampaignRecurrenceCadence))invalid('Invalid recurrenceCadence');
      const programCycles=parseProgramCycles(body.programCycles);
      const associated=stringList(body.associatedOpportunityIds,'associatedOpportunityIds');
      const linked:OrganizationOpportunitySubmission[]=[];
      for(const id of associated){if(!isTenantId(id))invalid('Invalid opportunity ID');const snap=await tx.get(db.collection('organizationOpportunitySubmissions').doc(id));if(!snap.exists||snap.data()?.organizationId!==orgId)forbidden('Associated opportunity does not belong to this organization');linked.push({...snap.data(),id} as OrganizationOpportunitySubmission);}
      const res=createOrUpdateOrganizationCampaign({organization,actorUser:actor,memberships,input:{title:strings.title||'',description:strings.description||'',campaignType:strings.campaignType as OrganizationCampaignRecord['campaignType'],associatedOpportunityIds:associated,startDate:strings.startDate||'',endDate:strings.endDate||'',applicationInstructions:strings.applicationInstructions||'',officialCampaignUrl:strings.officialCampaignUrl||'',isRecurringProgram,recurrenceCadence:isRecurringProgram&&strings.recurrenceCadence?strings.recurrenceCadence as CampaignRecurrenceCadence:undefined,preparationInformation:strings.preparationInformation||'',programCycles},targetAction,existingCampaign:previous,organizationSubmissions:linked,nowIso});
      if(!res.success||!res.campaign)invalid(Object.values(res.errors||{}).join(' ')||'Campaign rejected');
      const campaign={...res.campaign!,id:recordId,publicVisibility:false};
      tx.set(recordRef,cleanObject(campaign));audit(recordId);return {campaign};
    }
    const previous=existing.exists?{...existing.data(),id:recordId} as OrganizationOpportunitySubmission:null;
    if(previous&&!['draft','pending_review','needs_changes'].includes(previous.workflowState))forbidden('Moderated or published opportunity requires separate review workflow');
    const opportunityRef=db.collection('opportunities').doc(recordId);
    const canonical=await tx.get(opportunityRef);
    if(canonical.exists&&(canonical.data()?.organizationId!==orgId||canonical.data()?.status==='published'))forbidden('Existing public or foreign opportunity cannot be overwritten');
    const input=parseOpportunitySubmission(body);
    const res=saveOrSubmitOrganizationOpportunity({organization,actorUser:actor,memberships,input,targetAction,existingSubmission:previous,existingOpportunityRecord:canonical.exists?{...canonical.data(),id:recordId} as OpportunityRecord:null,nowIso});
    if(!res.success||!res.submission||!res.canonicalOpportunity)invalid(Object.values(res.errors||{}).join(' ')||'Submission rejected');
    const submission={...res.submission!,id:recordId,organizationId:orgId};
    const opportunity={...res.canonicalOpportunity!,id:recordId,organizationId:orgId,status:targetAction==='save_draft'?'draft':'pending_review'};
    // Submission and private catalogue draft are written together, never published by a tenant.
    tx.set(recordRef,cleanObject(submission));tx.set(opportunityRef,cleanObject(opportunity));audit(recordId);return {submission};
  });
}
