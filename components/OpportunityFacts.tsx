import {experienceLabel,withListingTerms} from '@/lib/passport/listing-terms';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import { CalendarDays, Gift, MapPin, BriefcaseBusiness, Clock3 } from 'lucide-react';
import { rewardFor, placeFor, closingFor } from '@/lib/detail/listing-display';
import brief from './OpportunityBrief.module.css';

export function OpportunityFacts({ opportunity:o, deadline }: { opportunity: OpportunityRecord; deadline: string }) {
  const listing=withListingTerms(o);
  const experience=experienceLabel(listing);
  const award = rewardFor(o);
  const closing = closingFor(o);
  const kind = o.category==='Scholarships' ? 'Scholarship' : o.compensationType || 'Compensation';
  return <dl className={brief.facts}>
    {experience && <div><dt><BriefcaseBusiness/>Experience</dt><dd>{experience}</dd></div>}
    {listing.workConditions?.length ? <div><dt><Clock3/>Work requirements</dt><dd>{listing.workConditions.join(' · ')}</dd></div> : null}
    <div><dt><Gift/>{kind}</dt><dd>{award || (o.category==='Scholarships'?'See award guidelines':'Not disclosed')}</dd></div>
    <div><dt><CalendarDays/>Deadline</dt><dd>{closing.isMissingDeadline || closing.isExpired ? closing.label : deadline.replace(' (End of Day)','')}</dd></div>
    <div><dt><MapPin/>Location</dt><dd>{placeFor(o) || 'Check notice'}</dd></div>
  </dl>;
}
