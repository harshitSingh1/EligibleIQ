import { FirebaseProvider } from '@/components/FirebaseProvider';
import OpportunityRadarApp from '@/components/OpportunityRadarApp';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Settings, Notifications & Account Management | EligibleIQ',
  description:
    'Manage your EligibleIQ account, profile visibility, deadline notifications, quiet hours, appearance preferences, security, and data portability.',
};

export default function SettingsPage() {
  return (
    <FirebaseProvider>
      <OpportunityRadarApp initialTab="settings" />
    </FirebaseProvider>
  );
}
