import EligibilityExplorer from '@/components/career/EligibilityExplorer';
import {loadPublishedOpportunityCatalogue} from '@/lib/catalogue/server';
export const dynamic='force-dynamic';
export const metadata={title:'Eligibility explorer | EligibleIQ'};
export default async function Page(){const records=await loadPublishedOpportunityCatalogue({strictVerifiedOnly:true}).catch(()=>null);return <EligibilityExplorer records={records||[]} unavailable={records===null}/>;}
