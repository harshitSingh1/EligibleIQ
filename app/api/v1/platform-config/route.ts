import { NextRequest } from 'next/server';
import {
  generateRequestId,
  getPlatformSettingsForBackend,
  jsonSuccess,
} from '@/lib/backend';

export const dynamic = 'force-dynamic';

/**
 * Public read-only platform communication & controlled feature availability endpoint.
 * Strictly returns non-sensitive public notice and feature flags only.
 */
export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('plat_cfg');
  const { settings, version, storageAvailable } = await getPlatformSettingsForBackend();

  return jsonSuccess(
    {
      version,
      storageAvailable,
      announcement: settings.communications.announcementEnabled
        ? {
            enabled: true,
            title: settings.communications.announcementTitle,
            message: settings.communications.announcementMessage,
            severity: settings.communications.announcementSeverity,
          }
        : {
            enabled: false,
            title: '',
            message: '',
            severity: 'info',
          },
      features: {
        organizationSelfSubmissionsEnabled:
          settings.features.organizationSelfSubmissionsEnabled,
        studentIssueReportingEnabled: settings.features.studentIssueReportingEnabled,
        publicExamPassportEnabled: settings.features.publicExamPassportEnabled,
        publicCareerHubsEnabled: settings.features.publicCareerHubsEnabled,
      },
      catalogue: {
        closingSoonWindowDays: settings.catalogue.closingSoonWindowDays,
        deadlineReminderLeadDays: settings.communications.deadlineReminderLeadDays,
      },
    },
    {
      requestId,
      cacheStatus: 'BYPASS',
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
