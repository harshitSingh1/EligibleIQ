import type { OpportunityRecord } from '@/lib/opportunities-data';
import { CalendarDays, Gift, MapPin } from 'lucide-react';
import { rewardFor, placeFor, closingFor } from '@/lib/detail/listing-display';
import brief from './OpportunityBrief.module.css';

export function OpportunityFacts({ opportunity:o, deadline }: { opportunity: OpportunityRecord; deadline: string }) {
  const award = rewardFor(o);
  const closing = closingFor(o);
  const kind = o.category==='Scholarships' ? 'Scholarship' : o.compensationType || 'Compensation';
  return <dl className={brief.facts}>
    <div><dt><Gift/>{kind}</dt><dd>{award || (o.category==='Scholarships'?'See award guidelines':'Not disclosed')}</dd></div>
    <div><dt><CalendarDays/>Deadline</dt><dd>{closing.isMissingDeadline || closing.isExpired ? closing.label : deadline.replace(' (End of Day)','')}</dd></div>
    <div><dt><MapPin/>Location</dt><dd>{placeFor(o) || 'Check notice'}</dd></div>
  </dl>;
}
