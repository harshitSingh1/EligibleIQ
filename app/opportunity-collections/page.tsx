import OpportunityTools from '@/components/career/OpportunityTools';
import {loadPublishedOpportunityCatalogue} from '@/lib/catalogue/server';
export const dynamic='force-dynamic';
export const metadata={title:'Opportunity collections | EligibleIQ'};
export default async function Page(){const records=await loadPublishedOpportunityCatalogue({strictVerifiedOnly:true}).catch(()=>null);return <OpportunityTools tool="collections" records={records||[]} unavailable={records===null} referenceIso={new Date().toISOString()}/>;}
