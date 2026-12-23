import type {StudentProfile,OpportunityRecord} from '../opportunities-data';

export function ageAt(dob?:string, today=new Date().toISOString().slice(0,10)){
  if(!dob || !/^\d{4}-\d\d-\d\d$/.test(dob) || dob>today)return undefined;
  const date=new Date(dob);
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==dob)return undefined;
  return Number(today.slice(0,4))-Number(dob.slice(0,4))-Number(today.slice(5)<dob.slice(5));
}

export function fitsAudience(o:OpportunityRecord, gender:StudentProfile['genderEligibility']){
  if(gender!=='Male' && gender!=='Female / Women-in-STEM eligible')return true;
  const text=[o.title,o.summary].join('. ');
  let restriction=o.genderRestriction;
  if(!restriction){
    const female=/\b(?:women|female|girls)\b/i.test(text);
    const male=/\b(?:men|male|boys)\b/i.test(text);
    if(female===male || /\b(?:not|isn't|no|except|formerly)\b/i.test(text))return true;
    if(!/\b(?:(?:only|exclusively|restricted to|limited to)(?: for| to)? (?:women|female|girls|men|male|boys)|(?:women|female|girls|men|male|boys)(?: candidates| applicants| students)?[ -]only)\b/i.test(text))return true;
    restriction=female?'female':'male';
  }
  return restriction===(gender==='Male'?'male':'female');
}
