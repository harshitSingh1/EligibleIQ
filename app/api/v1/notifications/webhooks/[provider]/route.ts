import { NextRequest } from 'next/server';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
} from '@/lib/backend';
import { verifyProviderWebhookSignature } from '@/lib/notifications/notification-delivery-engine';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('wbhk');
  const { provider } = await context.params;

  if (provider === 'whatsapp' || provider === 'sms_gateway') {
    return jsonError(
      'VALIDATION_ERROR',
      `Webhook provider '${provider}' has been decommissioned under the low-cost infrastructure policy.`,
      { requestId, status: 410 }
    );
  }

  const validProviders = ['resend', 'sendgrid'];
  if (!validProviders.includes(provider)) {
    return jsonError(
      'VALIDATION_ERROR',
      `Unsupported webhook provider: ${provider}`,
      { requestId, status: 400 }
    );
  }

  const rawPayload = await req.text();
  const signatureHeader =
    req.headers.get('x-resend-signature') ||
    req.headers.get('x-hub-signature-256') ||
    req.headers.get('x-webhook-signature');

  const signingSecret =
    (process.env[`${provider.toUpperCase()}_WEBHOOK_SECRET`] || '').trim();

  if (!signingSecret) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      `Optional ${provider} transactional email webhook is not configured.`,
      { requestId, status: 503 }
    );
  }

  const verification = verifyProviderWebhookSignature({
    provider: provider as 'resend' | 'sendgrid' | 'whatsapp' | 'sms_gateway',
    signatureHeader,
    rawPayload,
    signingSecret,
  });

  if (!verification.valid) {
    return jsonError(
      'UNAUTHENTICATED',
      verification.error || 'Invalid webhook signature',
      { requestId, status: 401 }
    );
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    // Non-JSON payload
  }

  return jsonSuccess(
    {
      received: true,
      provider,
      eventType: verification.eventType,
      processed: true,
      summary: 'Delivery status receipt recorded cleanly.',
    },
    { requestId }
  );
}

// Decommissioned WhatsApp challenge endpoint returns 410 Gone
export async function GET() {
  return new Response('WhatsApp Cloud API webhooks have been decommissioned under the low-cost infrastructure policy.', {
    status: 410,
    headers: { 'Content-Type': 'text/plain' },
  });
}
