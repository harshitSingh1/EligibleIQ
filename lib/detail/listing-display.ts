import type { OpportunityRecord } from '../opportunities-data';
import { getDeadlineMetrics, getOpportunityDeadlineEndMs } from '../opportunities-data';

// Only the published scheme notice can supply a fallback amount. Never match by employer or job title.
const awards = new Map<string, string>([
  ['https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_2010_G.pdf', '₹50,000 / year'],
  ['https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_2011_G.pdf', '₹50,000 / year'],
  ['https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_2012_G.pdf', '₹50,000 / year'],
  ['https://scholarships.gov.in/public/schemeGuidelines/AICTE/AICTE_3039_G.pdf', '₹50,000 / year'],
  ['https://scholarships.gov.in/public/schemeGuidelines/Guidelines_ISHAN%20UDAY_2324.pdf', '₹8,000 / month · 10 months a year'],
  ['https://scholarships.gov.in/public/schemeGuidelines/Guidelines_NATIONAL_SCHOLARSHIP_FOR_POSTGRADUATE_STUDIES_UGC_2324.pdf', '₹15,000 / month · 10 months a year'],
]);

export function rewardFor(o: Pick<OpportunityRecord,'compensation'|'officialUrl'|'category'>) {
  const raw = o.compensation?.trim();
  if (raw && !/^(?:as per official|not (?:specified|verified|disclosed|listed|available)|unknown|unspecified|n\/a\b)/i.test(raw)) {
    return raw.replace(/\bINR\s*(?=\d)/gi, '₹');
  }
  return o.category === 'Scholarships' && /^as per official/i.test(raw || '') ? awards.get(o.officialUrl) : undefined;
}

const dateFormat = new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});

export function closingFor(o: Pick<OpportunityRecord,'deadline'|'deadlineExactAt'|'lifecycleState'|'status'|'availabilityStatus'>, now?: Date) {
  const metrics = getDeadlineMetrics(o.deadline,now,o.deadlineExactAt);
  const closed = o.status === 'expired' || o.lifecycleState === 'closed' || o.lifecycleState === 'expired' || o.availabilityStatus === 'closed_window' || /^closed$/i.test(o.deadline);
  const date = getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt);
  const label = closed || metrics.isExpired ? 'Closed' : metrics.isRolling || o.availabilityStatus === 'explicit_rolling' && date === null ? 'Rolling applications' :
    date !== null ? dateFormat.format(date) : o.availabilityStatus === 'upcoming_window' || /^upcoming$/i.test(o.deadline) ? 'Upcoming' : 'No date posted';
  return {...metrics, label, isExpired:closed || metrics.isExpired, date:date ?? Infinity};
}

export function placeFor(o: Pick<OpportunityRecord,'location'|'workMode'|'workModeUnspecified'>) {
  if(o.workModeUnspecified) return o.location;
  return [o.location, o.location?.toLowerCase().includes(o.workMode?.toLowerCase()) ? '' : o.workMode].filter(Boolean).join(' · ');
}
