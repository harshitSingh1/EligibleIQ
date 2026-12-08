import OpportunityRadarApp from '@/components/OpportunityRadarApp';

export default function HomePage() {
  // Root layout already owns the Firebase provider; avoid duplicate subscriptions.
  return <OpportunityRadarApp />;
}
