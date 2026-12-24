import type {OpportunityRecord as Opening} from '../opportunities-data';

// Job IDs are scoped to an employer. Never copy evidence on a fuzzy title match.
export function vacancyKey(o:Opening) {
  for(const href of [o.officialUrl,o.applicationUrl]) {
    if(!href) continue;
    try {
      const u=new URL(href);
      const gh=u.hostname.match(/^(?:job-boards|boards)\.greenhouse\.io$/i);
      const path=u.pathname.match(/^\/([^/]+)\/jobs\/(\d+)\/?$/);
      if(gh && path) return 'gh:'+path[1].toLowerCase()+':'+path[2];
      if(/^(www\.)?stripe\.com$/.test(u.hostname)) {
        const id=u.searchParams.get('gh_jid') || u.pathname.match(/\/(\d+)\/?$/)?.[1];
        if(id && /^\d+$/.test(id)) return 'gh:stripe:'+id;
      }
      if(['jobs.lever.co','jobs.ashbyhq.com'].includes(u.hostname)) return u.hostname+u.pathname.replace(/\/apply\/?$/,'').replace(/\/$/,'');
    } catch { continue; }
  }
  return '';
}

export function descriptionTerms(text:string) {
  const alternative=text.match(/\b((?:extensive|strong|substantial|relevant|prior)\s+)?internship experience\s+(?:or|instead of)\s+(\d{1,2})\s*(?:[-–—]|to)\s*(\d{1,2})\s+years?\s+(?:of\s+)?full[- ]time(?: work)? experience\b/i);
  const workConditions:string[]=[];
  if(/\b(?:work|flexible hours|availability)[^.]{0,65}24\/7 shift/i.test(text)) workConditions.push('Flexible shifts · 24/7 operation');
  const travel=text.match(/\btravel up to (\d{1,3})%/i);
  if(travel && Number(travel[1])<=100) workConditions.push('Travel up to '+travel[1]+'%');
  const hours=text.match(/(?:shift|work)[^.]{0,36}between (\d{1,2}(?::\d\d)?\s*[ap]m) (?:to|and) (\d{1,2}(?::\d\d)?\s*[ap]m)/i);
  if(hours) workConditions.push('Shift window · '+hours[1]+'–'+hours[2]);
  if(alternative && +alternative[2]>0 && +alternative[2]<=+alternative[3]) {
    return {internshipAlternative:((alternative[1]||'')+'internship experience').toLowerCase(),
      minExperienceMonths:+alternative[2]*12,maxExperienceMonths:+alternative[3]*12,
      experienceRequirementStatus:'explicit_range' as const,workConditions};
  }
  return {workConditions};
}

// Older catalogue entries contain a summary and reviewer note instead of a full notice.
// Reconcile the two reviewed postings by exact source, retaining unrelated restrictions.
export function withListingTerms(o:Opening,live?:Opening):Opening {
  const key=vacancyKey(o);
  const stripe=key==='gh:stripe:8447243';
  const celonis=key==='gh:celonis:7784391003';
  const note=o.ambiguousEligibilityNote || '';
  const update=live && key && vacancyKey(live)===key ? live : undefined;
  const missing=o.experienceRequirementStatus==='unknown' || (o.minExperienceMonths==null && o.maxExperienceMonths==null);
  const terms=update?.internshipAlternative || (missing && update?.minExperienceMonths!=null) ? update : null;
  let result=o;
  if(terms) result={...o,minExperienceMonths:terms.minExperienceMonths,maxExperienceMonths:terms.maxExperienceMonths,
    experienceRequirementStatus:terms.experienceRequirementStatus,internshipAlternative:terms.internshipAlternative,
    experiencePreferred:terms.experiencePreferred,unknownEligibilityFields:o.unknownEligibilityFields?.filter(x=>x!=='experience')};
  if(update?.workConditions?.length) result={...result,workConditions:update.workConditions};
  if(update?.compensation && !/^not /i.test(update.compensation) && /^(?:not |unknown|unspecified|$)/i.test(o.compensation||'')) {
    result={...result,compensation:update.compensation};
  }
  if(!stripe && !celonis) return result;
  const genericNote= stripe
    ? /^Degree discipline and graduation year are not restricted in the official job posting; role notes flexible hours in a 24\/7 shift environment\.?$/i
    : /^Requires either extensive internship experience or 1-2 years of full-time work experience; specific graduation years, salary, and closing date are not disclosed\.?$/i;
  return {...result,
    ...(genericNote.test(note.trim())?{ambiguousEligibilityNote:undefined}:{}),
    unknownEligibilityFields:o.unknownEligibilityFields?.filter(f=>f!=='experience'),
    minExperienceMonths:stripe?0:12,maxExperienceMonths:24,experienceRequirementStatus:'explicit_range',
    ...(celonis?{internshipAlternative:'extensive internship experience'}:
      {workConditions:['Flexible shifts · 24/7 operation','Shift window · 6am–10pm','Travel up to 30% in peak hiring periods']})
  };
}

export function experienceLabel(o:Opening) {
  const {minExperienceMonths:min,maxExperienceMonths:max}=o;
  if(o.experienceRequirementStatus==='unknown'||o.unknownEligibilityFields?.includes('experience')||(min==null&&max==null)) return '';
  const years=(!min||min%12===0)&&(!max||max%12===0);
  const scale=years?12:1;
  const unit=years?'year':'month';
  const plural=(n:number)=>unit+(n/scale===1?'':'s');
  const label=max===0?'No prior experience':min==null&&max!=null?'Up to '+max/scale+' '+plural(max)
    :max==null ? min?min/scale+'+ '+plural(min):'Freshers welcome'
    :min===max?max/scale+' '+plural(max):(min??0)/scale+'–'+max/scale+' '+plural(max);
  const result=o.internshipAlternative ? label+' full-time or '+o.internshipAlternative : label;
  return result+(o.experiencePreferred?' preferred':'');
}
