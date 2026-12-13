import type { Metadata } from 'next';
import {
  AdminDashboardWorkspace,
  AdminSectionId,
} from '@/components/AdminDashboardWorkspace';

export const metadata: Metadata = {
  title: 'Admin Console | EligibleIQ',
  description: 'Internal EligibleIQ administration workspace.',
  robots: {
    index: false,
    follow: false,
  },
};

function mapSlugToSection(slug?: string[]): AdminSectionId {
  if (!slug || slug.length === 0) return 'overview';
  const first = slug[0]?.toLowerCase();
  const second = slug[1]?.toLowerCase();

  if (first === 'opportunities' && second === 'new') {
    return 'create_opportunity';
  }
  if (first === 'organizations') {
    if (second === 'activity') return 'audit_log';
    return 'org_verification';
  }
  switch (first) {
    case 'opportunities':
      return 'opportunities';
    case 'sources':
      return 'sources';
    case 'moderation':
      return 'moderation';
    case 'campaigns':
      return 'org_campaigns';
    case 'categories':
      return 'categories';
    case 'analytics':
      return 'analytics';
    case 'users':
      return 'users';
    case 'settings':
      return 'settings';
    case 'support':
      return 'support';
    case 'audit-log':
    case 'audit_log':
      return 'audit_log';
    default:
      return 'overview';
  }
}

export default async function AdminSubroutePage({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const resolved = await params;
  const initialSection = mapSlugToSection(resolved.slug);

  return <AdminDashboardWorkspace initialSection={initialSection} />;
}
