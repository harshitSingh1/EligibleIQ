import type { OpportunityRecord } from '@/lib/opportunities-data';
import { CalendarDays, Gift, MapPin } from 'lucide-react';
import brief from './OpportunityBrief.module.css';

export function OpportunityFacts({ opportunity, deadline, reward }: { opportunity: OpportunityRecord; deadline: string; reward?: string }) {
 const location = [opportunity.workMode, opportunity.location].filter(Boolean);
 return <dl className={brief.facts}>
 <div><dt><CalendarDays/>Deadline</dt><dd>{deadline}</dd></div>
 <div><dt><Gift/>Compensation</dt><dd>{reward || 'Check notice'}</dd></div>
 <div><dt><MapPin/>Location</dt><dd>{Array.from(new Set(location)).join(' · ') || 'Check notice'}</dd></div>
 </dl>
}