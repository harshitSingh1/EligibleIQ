'use client';
import React, {useDeferredValue, useEffect, useId, useMemo, useRef, useState} from 'react';
import {ChevronDown, GraduationCap, Layers, Compass, SlidersHorizontal, Check, Fingerprint as GuideSymbol, Save, ArrowUpRight, type LucideIcon} from 'lucide-react';
import {ACADEMIC_STAGES, DEGREE_OPTIONS, OPPORTUNITY_CATEGORIES, EMPTY_STUDENT_PROFILE, type StudentProfile as Profile, type OpportunityRecord} from '@/lib/opportunities-data';
import * as engine from '@/lib/passport/passport-engine';
import {EXAM_PASSPORT_MAX_RECORDS, mergeExamPresetsWithDefinitions, examKey} from '@/lib/passport/exam-passport';
import {usePublishedExamDefinitions} from '@/components/career/ExamPassportCards';
import {toExamPresetMeta} from '@/lib/programs-exams/types';
import s from './PassportForm.module.css';
export interface EligibilityPassportWorkspaceProps {
  profile: Profile;
  opportunities: OpportunityRecord[];
  isAuthenticated: boolean;
  isSavingProfile?: boolean;
  initialMode?: 'overview' | 'onboarding';
  initialFocusedSection?: engine.PassportSectionId | null;
  onSaveProfile: (updated: Profile) => Promise<void> | void;
  onExploreOpportunities: () => void;
  onOpenSignIn?: () => void;
}
function unique(items: readonly string[]) {
  return [...new Set(items.filter(Boolean))];
}
function Picker({label, values, choices, change, custom=true, limit=100, length=100}: {
  label:string; values:string[]; choices:readonly string[]; change:(items:string[])=>void;
  custom?:boolean; limit?:number; length?:number;
}) {
  const [query,setQuery]=useState('');
  const root=useRef<HTMLDetailsElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const text=query.trim();
  const options=unique([...choices,...values]);
  const found=options.filter(v=>v.toLowerCase().includes(text.toLowerCase()));
  const add=custom && text && !options.some(v=>v.toLowerCase()===text.toLowerCase());
  function toggle(v:string) {
    if(values.includes(v)) change(values.filter(x=>x!==v));
    else if(values.length<limit) change([...values,v]);
    setQuery('');
    if(text) search.current?.focus({preventScroll:true});
  }
  return <div className={s.field}>
    <span>{label}</span>
    <details ref={root} className={s.picker} name="passport-pickers"
      onToggle={e=>{if(e.currentTarget.open){
          search.current?.focus({preventScroll:true});
          search.current?.parentElement?.scrollIntoView({block:'nearest'});
        }else setQuery('')}}
      onBlur={e=>{if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open=false}}
      onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus()}}}>
      <summary aria-label={label + ': ' + (values.join(', ') || 'Select')}>
        <span title={values.join(', ')}>{values.length ? values.join(', ') : 'Select'}</span>
        {values.length>1 && <b>{values.length}</b>}<ChevronDown size={15}/>
      </summary>
      <div className={s.menu} role="group" aria-label={label}>
        <input ref={search} aria-label={'Search '+label} placeholder={custom?'Search or add your own':'Search'} value={query} maxLength={length}
          onChange={e=>setQuery(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();const exact=found.find(v=>v.toLowerCase()===text.toLowerCase());if(exact || found.length===1 || add)toggle(exact || (found.length===1?found[0]:text))}}}/>
        {values.length>0 && <div className={s.chips}>{values.map(v=>
          <button type="button" key={v} aria-label={'Remove '+v} onClick={()=>toggle(v)}>{v} ×</button>)}</div>}
        <div className={s.list}>
          {values.length>=limit && <small>Limit reached · uncheck one to change</small>}
          {add && <button type="button" disabled={values.length>=limit} onClick={()=>toggle(text)}>+ Add “{text}”</button>}
          {!found.length && !add && <small>No matches</small>}
          {found.map(v=><label key={v}><input type="checkbox" checked={values.includes(v)}
            disabled={values.length>=limit&&!values.includes(v)} onChange={()=>toggle(v)}/>{v}</label>)}
        </div>
        <div className={s.row}><button type="button" disabled={!values.length} onClick={()=>change([])}>Clear</button>
          <button type="button" onClick={()=>{if(root.current)root.current.open=false}}>Done · {values.length}</button></div>
      </div>
    </details>
  </div>
}
const extras=['Excel','SQL','Python','React','JavaScript','Data Structures','Git','Power BI','Tableau','Figma','Canva','AutoCAD','Financial modelling','Legal research','Writing','Public speaking','Project management','Marketing','UI/UX design','Accounting'];
const sectors=['Law & Compliance','Consulting','Healthcare','Education','Sustainability','Design','Media & Marketing','Manufacturing','E-commerce','Accounting & Finance','Human Resources','Operations'];
const roles=['Frontend Developer','Data Analyst','Product Manager','UI/UX Designer','Cybersecurity Analyst','Legal Intern','Financial Analyst','Business Analyst','Marketing Intern','Operations Associate','Content Writer','HR Intern','Consultant'];
const years=Array.from({length:19},(_,i)=>String(2033-i));
export function EligibilityPassportWorkspace(props:EligibilityPassportWorkspaceProps) {
  return <Passport key={props.profile.uid} {...props}/>;
}
function Passport({profile,opportunities,isAuthenticated,isSavingProfile,initialMode,initialFocusedSection,onSaveProfile,onExploreOpportunities,onOpenSignIn}:EligibilityPassportWorkspaceProps) {
  const base=useMemo(()=>engine.normalizeStudentPassport(profile),[profile]);
  const [edits,setEdits]=useState<Partial<Profile>>({});
  const draft=useMemo(()=>{
    const p={...base,...edits};
    const graduated=p.educationStatus==='Graduated / Alumni';
    return {...p,
      academicStage:graduated?engine.deriveAcademicStageFromEducation('Graduated / Alumni',p.academicStage):p.academicStage,
      skills:unique([...p.skills,...p.programmingLanguages??[],...p.toolsAndTechnologies??[],...p.nonTechnicalSkills??[]]),
      genderEligibility:p.genderEligibility==='All / General'||p.genderEligibility==='Not provided'?undefined:p.genderEligibility,
      preferredLocations:p.preferredLocations.some(v=>/pan-india/i.test(v))?['All (Pan-India)']:p.preferredLocations,
    };
  },[base,edits]);
  const dirty=Object.keys(edits).length>0;
  const [busy,setBusy]=useState(false);
  const [errors,setErrors]=useState<string[]>([]);
  const [reset,setReset]=useState(false);
  const id=useId();
  const form=useRef<HTMLFormElement>(null);
  const fresh=initialMode==='onboarding'||(initialMode!=='overview'&&!base.onboardingCompleted);
  const school=draft.educationStatus==='School / Pre-university';
  const graduated=draft.educationStatus==='Graduated / Alumni';
  const defs=usePublishedExamDefinitions();
  const exams=draft.examQualifications??[];
  const choices=useMemo(()=>mergeExamPresetsWithDefinitions(defs.map(toExamPresetMeta)).map(p=>p.exam),[defs]);
  const skills=useMemo(()=>unique([...extras,...engine.PROGRAMMING_LANGUAGE_OPTIONS,...engine.TOOLS_AND_TECH_OPTIONS,...engine.NON_TECHNICAL_SKILLS_OPTIONS,...opportunities.flatMap(o=>o.requiredSkills??[])]).filter(v=>v.length<=50),[opportunities]);
  const progress=engine.calculatePassportCompleteness(draft);
  const deferred=useDeferredValue(draft);
  const impact=useMemo(()=>engine.summarizePassportCatalogImpact(opportunities,deferred),[opportunities,deferred]);
  const pct=progress.overallPercentage;
  useEffect(()=>{
    if(initialFocusedSection) document.getElementById(id+initialFocusedSection)?.scrollIntoView({block:'start'});
  },[id,initialFocusedSection]);
  useEffect(()=>{
    function close(e:PointerEvent){
      form.current?.querySelectorAll('details[open]').forEach(d=>{if(!d.contains(e.target as Node))d.removeAttribute('open')});
    }
    document.addEventListener('pointerdown',close);
    return ()=>document.removeEventListener('pointerdown',close);
  },[]);
  function patch(values:Partial<Profile>){
    setEdits(prev=>({...prev,...values}));
    setErrors([]);
  }
  function field(key:keyof Profile,label:string,hint='',max=200,items?:readonly string[]){
    return <label className={s.field}>{label}
      <input name={key} value={String(draft[key]??'')} placeholder={hint} maxLength={max} list={items?id+key:undefined}
        onChange={e=>{
          const v=e.target.value;
          if(key==='degree' && draft.courseName===draft.degree)patch({degree:v,courseName:v});
          else patch({[key]:v});
        }}/>
      {items && <datalist id={id+key}>{unique(items).map(x=><option key={x} value={x}/>)}</datalist>}
    </label>
  }
  function select(key:keyof Profile,label:string,items:readonly string[]){
    const value=String(draft[key]||'');
    return <label className={s.field}>{label}
      <select name={key} value={value} onChange={e=>{
        const v=e.target.value;
        if(key==='graduationYear')patch({graduationYear:Number(v)});
        else if(key==='educationStatus')patch({educationStatus:v as Profile['educationStatus'],academicStage:EMPTY_STUDENT_PROFILE.academicStage,currentSemester:''});
        else if(key==='academicStage')patch({academicStage:v as Profile['academicStage'],currentSemester:draft.currentSemester===draft.academicStage?v:draft.currentSemester});
        else patch({[key]:v});
      }}>
        {!items.includes('Not provided') && <option value="">Select</option>}
        {unique([...items,value]).map(x=><option key={x}>{x}</option>)}
      </select>
    </label>
  }
  function number(key:'experienceMonths'|'activeBacklogsCount',label:string,min:number,max:number){
    return <label className={s.field}>{label}<input name={key} type="number" min={min} max={max} inputMode="numeric" placeholder="Enter number" value={draft[key]??''}
      onChange={e=>{
        const n=e.target.value===''?undefined:Number(e.target.value);
        patch({[key]:n});
      }}/></label>
  }
  function multi(key:keyof Profile,label:string,items:readonly string[],custom=true,limit=100,length=100){
    return <Picker label={label} values={(draft[key] as string[])??[]} choices={items} custom={custom} limit={limit} length={length}
      change={values=>patch({[key]:values})}/>;
  }
  function section(key:engine.PassportSectionId,title:string,Icon:LucideIcon,children:React.ReactNode){
    const part=progress.sections[key];
    return <section key={key} id={id+key} data-testid={'passport-section-'+key} data-part={key} className={s.panel}>
      <h2><i><Icon size={18}/></i>{title}<small>{part.percentage===100?<Check size={16}/>:null}{part.completedCount}/{part.applicableCount}</small></h2>
      <div className={s.grid}>{children}</div>
    </section>
  }
  async function save(explore=false){
    if(busy||isSavingProfile)return;
    if(!form.current?.reportValidity())return;
    for(const exam of exams){
      if(exam.score?.includes('/') && !/^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?$/.test(exam.score) && !base.examQualifications?.some(x=>x.exam===exam.exam&&x.score===exam.score)){
        setErrors(['Enter both marks for '+exam.exam]);return;
      }
    }
    form.current?.querySelectorAll('details[open]').forEach(d=>d.removeAttribute('open'));
    const failures={...engine.validatePassportSection('education',draft).errors,...engine.validatePassportSection('skills',draft).errors};
    const first=Object.keys(failures)[0];
    if(first){
      setErrors(Object.values(failures));
      const invalid=form.current?.elements.namedItem(first);
      if(invalid instanceof HTMLElement){
        invalid.focus({preventScroll:true});
        invalid.scrollIntoView({block:'center'});
      }
      return;
    }
    setBusy(true);
    try{
      await onSaveProfile({...draft,programmingLanguages:[],toolsAndTechnologies:[],nonTechnicalSkills:[],courseName:draft.courseName?.trim()||draft.degree,currentSemester:graduated?'':draft.currentSemester?.trim()||draft.academicStage,experienceMonths:draft.experienceMonths??0,onboardingCompleted:true,lastUpdatedAt:new Date().toISOString()});
      setEdits({});
      if(explore) onExploreOpportunities();
    }catch{setErrors(['Save failed. Your answers are still here. Try again.'])}
    finally{setBusy(false)}
  }
  return <form className={s.form} ref={form} data-testid={fresh?'onboarding-intro-screen':'passport-overview'}
    onSubmit={e=>{e.preventDefault();void save()}}>
    <header className={s.hero} data-testid="qualification-wallet">
      <div><span><GuideSymbol size={15}/> EligibleIQ · {isAuthenticated?'My Passport':'Guest Passport'}</span>
        <h1>{fresh?'Quick Passport Setup':'Eligibility Passport'}</h1>
        <p data-testid="passport-eligibility-breakdown">{opportunities.length ? impact.likelyEligibleCount+' likely matches · '+impact.moreInfoNeededCount+' need details' : 'Add your details to check eligibility.'} · {exams.length} exams</p>
      </div>
      <div className={s.ring} style={{background:'conic-gradient(#ffcf66 '+pct+'%,#ffffff36 0)'}}><strong data-testid="passport-completion-percentage">{pct}%</strong></div>
    </header>
    <fieldset disabled={busy||isSavingProfile}>
      {section('education','Education',GraduationCap,<>
        {select('educationStatus','Education status',engine.EDUCATION_STATUS_OPTIONS)}
        {field('degree',school?'Target qualification':'Degree','Choose or type',60,DEGREE_OPTIONS)}
        {!school && !graduated && select('academicStage','Academic stage',ACADEMIC_STAGES)}
        {select('graduationYear','Graduation year',years)}
        {field('institution','Institution','School or college',140)}
        {field('branch','Stream or specialisation','Choose or type',80,['Computer Science & Engineering','Information Technology','Electronics','Mechanical Engineering','Civil Engineering','Mathematics','Commerce','Law','Arts','Science','Business',...opportunities.flatMap(o=>o.eligibleBranches??[])])}
        {!school && !graduated && field('currentSemester','Semester','Semester or year')}
        {select('academicScoreType','Score scale',engine.ACADEMIC_SCORE_TYPES)}
        {field('academicScore','Academic score','e.g. 8.4 or 82%',12)}
        {number('activeBacklogsCount','Active backlogs',0,100)}
      </>)}
      {section('skills','Skills & experience',Layers,<>
        <Picker label="Skills" choices={skills} values={draft.skills} length={50} change={skills=>patch({skills,programmingLanguages:[],toolsAndTechnologies:[],nonTechnicalSkills:[]})}/>
        {multi('areasOfInterest','Main interests',[...engine.AREAS_OF_INTEREST_OPTIONS,...sectors])}
        {number('experienceMonths','Experience in months',0,120)}
        {field('portfolioUrl','Portfolio','https://',500)}
        {field('githubUrl','GitHub','https://github.com/',500)}
        {field('linkedInUrl','LinkedIn','https://linkedin.com/in/',500)}
        <Picker label="Exam scorecards" choices={choices} values={exams.map(x=>x.exam)} limit={EXAM_PASSPORT_MAX_RECORDS} length={40}
          change={names=>patch({qualifiedExams:names,examQualifications:names.map(exam=>exams.find(x=>examKey(x.exam)===examKey(exam))??{exam})})}/>
        {exams.map((x,i)=>{
          const marks=x.score?.match(/^(\d*\.?\d*)\s*\/\s*(\d*\.?\d*)$/);
          const scored=marks?.[1]??(/^\d+(\.\d+)?$/.test(x.score??'')?x.score:'');
          const total=marks?.[2]??'';
          const months=x.validity?.match(/^(\d+)(?: months?)?$/i)?.[1];
          const update=(fields:Partial<typeof x>)=>patch({examQualifications:exams.map((r,j)=>j===i?{...r,...fields}:r)});
          return <div className={s.exam} key={x.exam} aria-label={[x.exam,x.score].join(' ')}>
            <strong>{x.exam} {x.paper} {!marks&&!scored&&x.score} {!x.month&&x.year} {!months&&x.validity}</strong>
            <label className={s.field}>Scored marks<input type="number" step="any" min="0" max={total||undefined} value={scored??''} onChange={e=>update({score:e.target.value||total?e.target.value+' / '+total:''})}/></label>
            <label className={s.field}>Total marks<input type="number" min="0.01" step="any" value={total} onChange={e=>update({score:scored||e.target.value?(scored??'')+' / '+e.target.value:''})}/></label>
            <label className={s.field}>Month and year<input type="month" min="1990-01" max={new Date().toISOString().slice(0,7)} value={x.month?x.year+'-'+x.month:''} onChange={e=>{const [year,month]=e.target.value.split('-');update({year,month})}}/></label>
            <label className={s.field}>Validity in months<input type="number" min="1" value={months??''} onChange={e=>update({validity:e.target.value?e.target.value+' months':''})}/></label>
          </div>})}
        {exams.length>0 && <small className={s.full}>Self-reported only. TCS iON NQT is never equated with direct TCS company recruitment.</small>}
      </>)}
      {section('goals','Career goals',Compass,<>
        {multi('preferredIndustries','Preferred industries',[...engine.PREFERRED_INDUSTRIES_OPTIONS,...sectors])}
        {multi('preferredRoles','Target roles',[...engine.PREFERRED_ROLES_OPTIONS,...roles])}
        <Picker label="Opportunity types" custom={false} choices={OPPORTUNITY_CATEGORIES} values={unique([...draft.interests,...engine.mapOpportunityTypesToCategories(draft.opportunityTypesOfInterest??[])])}
          change={items=>patch({interests:items as Profile['interests'],opportunityTypesOfInterest:[]})}/>
      </>)}
      {section('preferences','Preferences & eligibility',SlidersHorizontal,<>
        {multi('preferredWorkModes','Work mode',['Remote','Hybrid','On-site'],false)}
        <Picker label="Preferred locations" choices={['All (Pan-India)',...engine.INDIAN_LOCATION_OPTIONS.filter(x=>!/pan-india/i.test(x)),'Noida','Gurugram','Jaipur','Indore','Kochi','Chandigarh','Lucknow','Coimbatore']} values={draft.preferredLocations} limit={10} length={50}
          change={items=>patch({preferredLocations:items.at(-1)==='All (Pan-India)'?['All (Pan-India)']:items.filter(x=>x!=='All (Pan-India)')})}/>
        {select('willingToRelocate','Relocation',['Yes, open to relocate','Prefer home city / remote','Flexible for funded roles','Not specified'])}
        {select('digestFrequency','Alert frequency',['Daily','Weekly','Closing Soon Only','Paused'])}
        {select('nationalityEligibility','Citizenship',['Indian Citizen / Domestic Applicant','NRI / OCI','International Student','Not provided'])}
        <label className={s.field}>Date of birth<input type="date" name="dateOfBirth" max={new Date().toISOString().slice(0,10)} value={draft.dateOfBirth??''} onChange={e=>patch({dateOfBirth:e.target.value,ageYears:undefined,ageRangeEligibility:'Not provided'})}/></label>
        {select('genderEligibility','Gender',['Female / Women-in-STEM eligible','Male','Prefer not to say'])}
        {select('incomeBracketEligibility','Household income',['Not provided','Under ₹2.5L / year','Under ₹5L / year','Under ₹8L / year','Above ₹8L / year'])}
      </>)}
    </fieldset>
    <div className={s.row}><small>Self-reported qualifications. Not an independently verified credential.</small>
      {!isAuthenticated && onOpenSignIn && <button type="button" onClick={onOpenSignIn}>Sign in to sync</button>}
      {reset?<><button type="button" onClick={()=>{
        setEdits({...engine.normalizeStudentPassport(EMPTY_STUDENT_PROFILE),uid:base.uid,email:base.email,displayName:base.displayName,educationStatus:undefined,highestQualification:'',experienceLevel:undefined,willingToRelocate:undefined,dateOfBirth:'',ageYears:undefined,activeBacklogsCount:undefined,graduationTimeline:'',quietHoursEnabled:false,quietHoursStart:'',quietHoursEnd:''});setReset(false);
      }}>Clear draft</button><button type="button" onClick={()=>setReset(false)}>Cancel</button></>:<button data-testid="reset-passport-trigger-btn" type="button" onClick={()=>setReset(true)}>Start fresh</button>}
    </div>
    <footer className={s.dock}>
      {errors.length>0 && <div role="alert">{errors.join(' ')}</div>}
      <span>{pct}% · {dirty?'Unsaved changes':fresh?'Ready to start':'Passport'}</span>
      <button type="button" disabled={busy||isSavingProfile} onClick={()=>dirty?void save(true):onExploreOpportunities()}>{dirty?'Save & match':'Explore matches'} <ArrowUpRight size={16}/></button>
      <button type="submit" disabled={busy||isSavingProfile}><Save size={16}/>{busy||isSavingProfile?'Saving…':'Save Passport'}</button>
    </footer>
  </form>;
}
