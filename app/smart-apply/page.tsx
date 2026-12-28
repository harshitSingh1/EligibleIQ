import OpportunityRadarApp from '@/components/OpportunityRadarApp';

export const metadata={title:'Smart Apply | EligibleIQ',description:'Find early career openings, prepare your resume and draft a personal introduction.'};
export default function Page(){
  return <OpportunityRadarApp initialTab="dashboard"/>;
}
