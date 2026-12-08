import { FirebaseProvider } from '@/components/FirebaseProvider';
import { AdminDashboardWorkspace } from '@/components/AdminDashboardWorkspace';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Admin Console, CMS & Moderation | EligibleIQ',
  description:
    'Internal administration, opportunity CMS, moderation queue, source governance, RBAC, and audit log for EligibleIQ.',
};

export default function AdminRootPage() {
  return (
    <FirebaseProvider>
      <AdminDashboardWorkspace initialSection="overview" />
    </FirebaseProvider>
  );
}
