import PathwayExplorer from '@/components/career/PathwayExplorer';
import {loadPublishedOpportunityCatalogue} from '@/lib/catalogue/server';
export const dynamic='force-dynamic';
export const metadata={title:'Career pathways | EligibleIQ'};
export default async function Page(){const records=await loadPublishedOpportunityCatalogue({strictVerifiedOnly:true}).catch(()=>null);return <PathwayExplorer records={records||[]} unavailable={records===null}/>;}
