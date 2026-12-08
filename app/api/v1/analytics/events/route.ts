import { NextRequest } from 'next/server';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
} from '@/lib/backend';
import {
  analyticsEngine,
  AnalyticsEventType,
  AnalyticsActorType,
} from '@/lib/analytics/analytics-engine';

const VALID_EVENT_TYPES = new Set<string>([
  'public_discovery_view',
  'opportunity_search',
  'filter_applied',
  'opportunity_viewed',
  'opportunity_saved',
  'opportunity_unsaved',
  'collection_created',
  'tracker_stage_changed',
  'application_started',
  'application_status_changed',
  'outbound_apply_clicked',
  'student_onboarding_started',
  'student_onboarding_completed',
  'passport_field_completed',
  'passport_milestone_achieved',
  'eligibility_evaluated',
  'recommendation_viewed',
  'reminder_created',
  'notification_clicked',
  'digest_opened',
  'org_registered',
  'opportunity_submitted',
  'opportunity_approved',
  'opportunity_published',
  'opportunity_expired',
  'campaign_viewed',
  'search_performed',
  'system_health_heartbeat',
]);

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('anlt');

  try {
    const body = await req.json();

    if (!body || typeof body !== 'object') {
      return jsonError('VALIDATION_ERROR', 'Request body must be a JSON object.', { requestId });
    }

    const {
      eventName,
      actorType,
      actorUid,
      sessionId,
      entityType,
      entityId,
      properties,
      allowNonEssentialAnalytics,
    } = body;

    if (!eventName || !VALID_EVENT_TYPES.has(eventName)) {
      return jsonError('VALIDATION_ERROR', `Unrecognized analytics event: ${String(eventName)}`, {
        requestId,
      });
    }

    const recorded = analyticsEngine.trackEvent({
      eventName: eventName as AnalyticsEventType,
      actorType: (actorType as AnalyticsActorType) || (actorUid ? 'student' : 'guest'),
      actorUid: actorUid || null,
      sessionId,
      entityType,
      entityId,
      properties: properties && typeof properties === 'object' ? properties : {},
      allowNonEssentialAnalytics: allowNonEssentialAnalytics !== false,
    });

    return jsonSuccess(
      {
        recorded: Boolean(recorded),
        eventId: recorded?.id || null,
        sessionHash: recorded?.sessionHash || null,
      },
      { requestId }
    );
  } catch (error) {
    // Fail-safe: Always return 200 with recorded: false so client analytics failures never break the UI
    return jsonSuccess(
      {
        recorded: false,
        error: error instanceof Error ? error.message : 'Telemetry skipped',
      },
      { requestId }
    );
  }
}
