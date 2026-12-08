import { FirebaseProvider } from '@/components/FirebaseProvider';
import OpportunityRadarApp from '@/components/OpportunityRadarApp';

export default function HomePage() {
  return (
    <FirebaseProvider>
      <OpportunityRadarApp />
    </FirebaseProvider>
  );
}
