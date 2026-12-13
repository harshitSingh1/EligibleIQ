import { randomBytes } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  createAdminAuditEvent,
  type AdminActorIdentity,
  type AdminAuditActionType,
} from '@/lib/admin/admin-engine';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { EmailNotificationAdapter } from '@/lib/notifications/notification-delivery-engine';

export const SUPPORT_CATEGORIES = [
  'Account access',
  'Technical issue',
  'Privacy request',
  'Organization support',
  'General question',
  'Feedback',
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_TICKET_STATUSES = [
  'Open',
  'In Review',
  'Awaiting Response',
  'Resolved',
  'Closed',
] as const;

export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

export interface SupportMessageEntry {
  id: string;
  authorRole: 'requester' | 'support';
  authorLabel: string;
  body: string;
  createdAt: string;
}

export interface SupportAdminInternalNote {
  id: string;
  ticketId: string;
  authorUid: string;
  authorEmail: string;
  authorRole: string;
  body: string;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  referenceCode: string;
  category: SupportCategory;
  subject: string;
  opportunityId: string | null;
  status: SupportTicketStatus;
  requesterType: 'authenticated' | 'guest';
  requesterUid: string | null;
  requesterDisplayName: string;
  contactEmail: string | null;
  messages: SupportMessageEntry[];
  resolutionSummary: string | null;
  assignedToUid: string | null;
  assignedToEmail: string | null;
  createdAt: string;
  updatedAt: string;
  lastReplyAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
}

export interface RequesterSupportTicketView {
  id: string;
  referenceCode: string;
  category: SupportCategory;
  subject: string;
  opportunityId: string | null;
  status: SupportTicketStatus;
  requesterType: 'authenticated' | 'guest';
  contactEmail: string | null;
  messages: SupportMessageEntry[];
  resolutionSummary: string | null;
  createdAt: string;
  updatedAt: string;
  lastReplyAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
}

export interface AdminSupportTicketView extends SupportTicketRecord {
  internalNotes: SupportAdminInternalNote[];
}

export interface SupportEmailDispatchOutcome {
  attempted: boolean;
  dispatched: boolean;
  statusLabel: 'sent' | 'provider_unconfigured' | 'failed' | 'no_recipient';
}

export class SupportTicketStoreError extends Error {
  constructor(
    public readonly code:
      | 'VALIDATION_ERROR'
      | 'NOT_FOUND'
      | 'FORBIDDEN'
      | 'CONFLICT'
      | 'EXTERNAL_PROVIDER_UNCONFIGURED'
      | 'INTERNAL_SERVER_ERROR',
    public readonly statusCode: number,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'SupportTicketStoreError';
  }
}

const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const OPPORTUNITY_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const PRIVATE_KEY_PATTERN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/i;

function stripUnsafeControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export function isValidSupportCategory(value: unknown): value is SupportCategory {
  return (
    typeof value === 'string' &&
    (SUPPORT_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isValidSupportTicketStatus(
  value: unknown
): value is SupportTicketStatus {
  return (
    typeof value === 'string' &&
    (SUPPORT_TICKET_STATUSES as readonly string[]).includes(value)
  );
}

function generateTicketReferenceCode(now = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const token = randomBytes(3).toString('hex').toUpperCase();
  return `EIQ-SUP-${yyyy}${mm}${dd}-${token}`;
}

function generateTicketDocId(): string {
  return `sup_${Date.now().toString(36)}_${randomBytes(5).toString('hex')}`;
}

function normalizeTimestamp(val: unknown): string {
  if (typeof val === 'string' && val.trim().length > 0) {
    return val.trim();
  }
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date(0).toISOString();
    }
  }
  return new Date(0).toISOString();
}

function sanitizeMessages(raw: unknown): SupportMessageEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => {
      const obj = entry as Record<string, unknown>;
      return {
        id: typeof obj.id === 'string' ? obj.id : `msg_${randomBytes(3).toString('hex')}`,
        authorRole: obj.authorRole === 'support' ? 'support' : 'requester',
        authorLabel:
          typeof obj.authorLabel === 'string' && obj.authorLabel.trim()
            ? obj.authorLabel.trim().slice(0, 80)
            : obj.authorRole === 'support'
              ? 'EligibleIQ Support'
              : 'Requester',
        body: typeof obj.body === 'string' ? obj.body.slice(0, 3000) : '',
        createdAt: normalizeTimestamp(obj.createdAt),
      } satisfies SupportMessageEntry;
    })
    .filter((entry) => entry.body.length > 0);
}

function normalizeSupportTicketDoc(
  id: string,
  data: Record<string, unknown>
): SupportTicketRecord {
  const category = isValidSupportCategory(data.category)
    ? data.category
    : 'General question';
  const status = isValidSupportTicketStatus(data.status) ? data.status : 'Open';
  return {
    id,
    referenceCode:
      typeof data.referenceCode === 'string' && data.referenceCode.trim()
        ? data.referenceCode.trim()
        : id,
    category,
    subject: typeof data.subject === 'string' ? data.subject : 'Support request',
    opportunityId:
      typeof data.opportunityId === 'string' && data.opportunityId.trim()
        ? data.opportunityId.trim()
        : null,
    status,
    requesterType: data.requesterType === 'authenticated' ? 'authenticated' : 'guest',
    requesterUid:
      typeof data.requesterUid === 'string' && data.requesterUid.trim()
        ? data.requesterUid.trim()
        : null,
    requesterDisplayName:
      typeof data.requesterDisplayName === 'string' && data.requesterDisplayName.trim()
        ? data.requesterDisplayName.trim()
        : 'Guest requester',
    contactEmail:
      typeof data.contactEmail === 'string' && data.contactEmail.trim()
        ? data.contactEmail.trim()
        : null,
    messages: sanitizeMessages(data.messages),
    resolutionSummary:
      typeof data.resolutionSummary === 'string' && data.resolutionSummary.trim()
        ? data.resolutionSummary.trim()
        : null,
    assignedToUid:
      typeof data.assignedToUid === 'string' && data.assignedToUid.trim()
        ? data.assignedToUid.trim()
        : null,
    assignedToEmail:
      typeof data.assignedToEmail === 'string' && data.assignedToEmail.trim()
        ? data.assignedToEmail.trim()
        : null,
    createdAt: normalizeTimestamp(data.createdAt),
    updatedAt: normalizeTimestamp(data.updatedAt),
    lastReplyAt:
      typeof data.lastReplyAt === 'string' && data.lastReplyAt.trim()
        ? data.lastReplyAt.trim()
        : null,
    resolvedAt:
      typeof data.resolvedAt === 'string' && data.resolvedAt.trim()
        ? data.resolvedAt.trim()
        : null,
    closedAt:
      typeof data.closedAt === 'string' && data.closedAt.trim()
        ? data.closedAt.trim()
        : null,
  };
}

export function toRequesterSupportTicketView(
  record: SupportTicketRecord
): RequesterSupportTicketView {
  return {
    id: record.id,
    referenceCode: record.referenceCode,
    category: record.category,
    subject: record.subject,
    opportunityId: record.opportunityId,
    status: record.status,
    requesterType: record.requesterType,
    contactEmail: record.contactEmail,
    messages: record.messages,
    resolutionSummary: record.resolutionSummary,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    lastReplyAt: record.lastReplyAt,
    resolvedAt: record.resolvedAt,
    closedAt: record.closedAt,
  };
}

function buildConfiguredEmailAdapter(): {
  adapter: EmailNotificationAdapter;
  configured: boolean;
} {
  const envReport = loadBackendEnvConfig();
  const emailCfg = envReport.config.email;
  const rawApiKey =
    emailCfg.provider === 'resend'
      ? process.env.RESEND_API_KEY
      : emailCfg.provider === 'sendgrid'
        ? process.env.SENDGRID_API_KEY
        : undefined;

  const adapter = new EmailNotificationAdapter({
    provider: emailCfg.provider,
    apiKey: rawApiKey,
    fromEmail: emailCfg.fromAddress,
    fromName: 'EligibleIQ Support Updates',
  });

  return {
    adapter,
    configured: adapter.getReadinessStatus().configured,
  };
}

async function trySendSupportEmail(params: {
  recipientEmail: string | null;
  referenceCode: string;
  subject: string;
  bodyText: string;
  userId: string;
}): Promise<SupportEmailDispatchOutcome> {
  if (!params.recipientEmail || !EMAIL_PATTERN.test(params.recipientEmail)) {
    return {
      attempted: false,
      dispatched: false,
      statusLabel: 'no_recipient',
    };
  }

  const { adapter, configured } = buildConfiguredEmailAdapter();
  if (!configured) {
    return {
      attempted: false,
      dispatched: false,
      statusLabel: 'provider_unconfigured',
    };
  }

  try {
    const res = await adapter.deliver({
      notificationId: `sup_email_${params.referenceCode}_${Date.now()}`,
      userId: params.userId,
      channel: 'email',
      category: 'security_alerts',
      priority: 'normal',
      recipientEmail: params.recipientEmail,
      subject: params.subject,
      renderedBody: params.bodyText,
      idempotencyKey: `support_${params.referenceCode}_${Date.now()}`,
    });

    if (res.status === 'accepted' || res.status === 'delivered') {
      return {
        attempted: true,
        dispatched: true,
        statusLabel: 'sent',
      };
    }

    if (res.status === 'awaiting_credentials') {
      return {
        attempted: false,
        dispatched: false,
        statusLabel: 'provider_unconfigured',
      };
    }

    return {
      attempted: true,
      dispatched: false,
      statusLabel: 'failed',
    };
  } catch {
    return {
      attempted: true,
      dispatched: false,
      statusLabel: 'failed',
    };
  }
}

export async function createSupportTicketServer(params: {
  authenticatedIdentity: VerifiedServerIdentity | null;
  input: {
    category?: unknown;
    subject?: unknown;
    message?: unknown;
    opportunityId?: unknown;
    contactEmail?: unknown;
    websiteTrap?: unknown;
  };
  db?: Firestore | null;
}): Promise<{
  ticket: RequesterSupportTicketView;
  emailOutcome: SupportEmailDispatchOutcome;
}> {
  if (
    typeof params.input.websiteTrap === 'string' &&
    params.input.websiteTrap.trim().length > 0
  ) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Support request could not be validated.'
    );
  }

  if (!isValidSupportCategory(params.input.category)) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Select a valid support category.'
    );
  }

  const rawSubject =
    typeof params.input.subject === 'string'
      ? stripUnsafeControlChars(params.input.subject)
      : '';
  if (rawSubject.length < 5 || rawSubject.length > 160) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Subject must be between 5 and 160 characters.'
    );
  }

  const rawMessage =
    typeof params.input.message === 'string'
      ? stripUnsafeControlChars(params.input.message)
      : '';
  if (rawMessage.length < 15 || rawMessage.length > 3000) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Message must be between 15 and 3,000 characters.'
    );
  }

  if (PRIVATE_KEY_PATTERN.test(rawSubject) || PRIVATE_KEY_PATTERN.test(rawMessage)) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Never include passwords, private keys, or authentication credentials in a support request.'
    );
  }

  const rawOppId =
    typeof params.input.opportunityId === 'string'
      ? stripUnsafeControlChars(params.input.opportunityId)
      : '';
  let opportunityId: string | null = null;
  if (rawOppId.length > 0) {
    if (!OPPORTUNITY_ID_PATTERN.test(rawOppId)) {
      throw new SupportTicketStoreError(
        'VALIDATION_ERROR',
        400,
        'Opportunity reference ID must contain only letters, numbers, hyphens, or underscores.'
      );
    }
    opportunityId = rawOppId;
  }

  const identity = params.authenticatedIdentity;
  let requesterType: 'authenticated' | 'guest' = 'guest';
  let requesterUid: string | null = null;
  let requesterDisplayName = 'Guest requester';
  let contactEmail: string | null = null;

  if (identity) {
    if (!identity.emailVerified) {
      throw new SupportTicketStoreError(
        'FORBIDDEN',
        403,
        'Verify your account email before submitting a signed-in support ticket, or sign out to submit an unauthenticated inquiry.'
      );
    }
    requesterType = 'authenticated';
    requesterUid = identity.uid;
    requesterDisplayName =
      (identity.displayName && identity.displayName.trim()) ||
      (identity.email && identity.email.split('@')[0]) ||
      'Verified user';
    contactEmail = identity.email ? identity.email.trim().toLowerCase() : null;
  } else {
    const rawGuestEmail =
      typeof params.input.contactEmail === 'string'
        ? stripUnsafeControlChars(params.input.contactEmail).toLowerCase()
        : '';
    if (!rawGuestEmail || !EMAIL_PATTERN.test(rawGuestEmail)) {
      throw new SupportTicketStoreError(
        'VALIDATION_ERROR',
        400,
        'Provide a valid contact email address so staff can follow up on your inquiry.'
      );
    }
    contactEmail = rawGuestEmail;
  }

  const db = params.db ?? getFirebaseAdminFirestore();
  if (!db) {
    throw new SupportTicketStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      503,
      'Support ticket persistence is temporarily unavailable. No ticket reference was created.'
    );
  }

  const nowIso = new Date().toISOString();
  const ticketId = generateTicketDocId();
  const referenceCode = generateTicketReferenceCode();

  const initialMessage: SupportMessageEntry = {
    id: `msg_${randomBytes(4).toString('hex')}`,
    authorRole: 'requester',
    authorLabel: requesterDisplayName,
    body: rawMessage,
    createdAt: nowIso,
  };

  const docData: Record<string, unknown> = {
    id: ticketId,
    referenceCode,
    category: params.input.category,
    subject: rawSubject,
    opportunityId,
    status: 'Open',
    requesterType,
    requesterUid,
    requesterDisplayName,
    contactEmail,
    messages: [initialMessage],
    resolutionSummary: null,
    assignedToUid: null,
    assignedToEmail: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastReplyAt: null,
    resolvedAt: null,
    closedAt: null,
  };

  try {
    await db.collection('supportTickets').doc(ticketId).create(docData);
  } catch {
    throw new SupportTicketStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      503,
      'Unable to save your support request right now. Please try again later.'
    );
  }

  const savedRecord = normalizeSupportTicketDoc(ticketId, docData);

  const emailOutcome = await trySendSupportEmail({
    recipientEmail: savedRecord.contactEmail,
    referenceCode: savedRecord.referenceCode,
    subject: `Support request received: ${savedRecord.referenceCode}`,
    bodyText: [
      `Your support request has been recorded under reference ${savedRecord.referenceCode}.`,
      `Category: ${savedRecord.category}`,
      `Subject: ${savedRecord.subject}`,
      `Status: ${savedRecord.status}`,
      requesterType === 'authenticated'
        ? 'Sign in and open Help & contact to view updates or reply to staff.'
        : 'Keep your ticket reference code for your records.',
    ].join('\n\n'),
    userId: requesterUid || `guest_${ticketId}`,
  });

  return {
    ticket: toRequesterSupportTicketView(savedRecord),
    emailOutcome,
  };
}

export async function listRequesterSupportTicketsServer(params: {
  identity: VerifiedServerIdentity;
  db?: Firestore | null;
}): Promise<RequesterSupportTicketView[]> {
  if (!params.identity.emailVerified) {
    throw new SupportTicketStoreError(
      'FORBIDDEN',
      403,
      'Email verification is required to inspect account support tickets.'
    );
  }

  const db = params.db ?? getFirebaseAdminFirestore();
  if (!db) {
    throw new SupportTicketStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      503,
      'Support ticket storage is temporarily unavailable.'
    );
  }

  try {
    const snap = await db
      .collection('supportTickets')
      .where('requesterUid', '==', params.identity.uid)
      .limit(50)
      .get();

    return snap.docs
      .map((docSnap) =>
        normalizeSupportTicketDoc(
          docSnap.id,
          (docSnap.data() ?? {}) as Record<string, unknown>
        )
      )
      .filter((record) => record.requesterUid === params.identity.uid)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toRequesterSupportTicketView);
  } catch {
    throw new SupportTicketStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      503,
      'Support ticket records could not be read.'
    );
  }
}

export async function addRequesterSupportReplyServer(params: {
  identity: VerifiedServerIdentity;
  ticketId: string;
  messageInput: unknown;
  db?: Firestore | null;
}): Promise<RequesterSupportTicketView> {
  if (!params.identity.emailVerified) {
    throw new SupportTicketStoreError(
      'FORBIDDEN',
      403,
      'Email verification is required to reply to a support ticket.'
    );
  }

  const cleanTicketId = stripUnsafeControlChars(params.ticketId);
  if (!OPPORTUNITY_ID_PATTERN.test(cleanTicketId)) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Invalid support ticket identifier.'
    );
  }

  const rawBody =
    typeof params.messageInput === 'string'
      ? stripUnsafeControlChars(params.messageInput)
      : '';
  if (rawBody.length < 3 || rawBody.length > 3000) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Reply message must be between 3 and 3,000 characters.'
    );
  }

  if (PRIVATE_KEY_PATTERN.test(rawBody)) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Never include passwords, private keys, or authentication credentials in a reply.'
    );
  }

  const db = params.db ?? getFirebaseAdminFirestore();
  if (!db) {
    throw new SupportTicketStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      503,
      'Support ticket storage is temporarily unavailable.'
    );
  }

  const ticketRef = db.collection('supportTickets').doc(cleanTicketId);
  const nowIso = new Date().toISOString();

  const updated = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ticketRef);
    if (!snap.exists) {
      throw new SupportTicketStoreError(
        'NOT_FOUND',
        404,
        'Support ticket not found.'
      );
    }

    const existing = normalizeSupportTicketDoc(
      snap.id,
      (snap.data() ?? {}) as Record<string, unknown>
    );

    if (!existing.requesterUid || existing.requesterUid !== params.identity.uid) {
      throw new SupportTicketStoreError(
        'FORBIDDEN',
        403,
        'You can only reply to support tickets belonging to your account.'
      );
    }

    if (existing.status === 'Closed') {
      throw new SupportTicketStoreError(
        'CONFLICT',
        409,
        'Closed tickets cannot receive replies. Open a new support request instead.'
      );
    }

    const replyEntry: SupportMessageEntry = {
      id: `msg_${randomBytes(4).toString('hex')}`,
      authorRole: 'requester',
      authorLabel:
        (params.identity.displayName && params.identity.displayName.trim()) ||
        existing.requesterDisplayName,
      body: rawBody,
      createdAt: nowIso,
    };

    const nextStatus: SupportTicketStatus =
      existing.status === 'Awaiting Response' || existing.status === 'Resolved'
        ? 'Open'
        : existing.status;

    const nextMessages = [...existing.messages, replyEntry];
    const patch = {
      messages: nextMessages,
      status: nextStatus,
      updatedAt: nowIso,
      lastReplyAt: nowIso,
    };

    tx.update(ticketRef, patch);

    return {
      ...existing,
      ...patch,
    };
  });

  return toRequesterSupportTicketView(updated);
}

export async function listAdminSupportTicketsServer(params?: {
  status?: string;
  category?: string;
  query?: string;
  limit?: number;
  db?: Firestore | null;
}): Promise<AdminSupportTicketView[]> {
  const db = params?.db ?? getFirebaseAdminFirestore();
  if (!db) {
    throw new SupportTicketStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      503,
      'Support ticket storage is temporarily unavailable.'
    );
  }

  const maxDocs = Math.min(Math.max(params?.limit ?? 150, 1), 250);
  const [ticketsSnap, notesSnap] = await Promise.all([
    db.collection('supportTickets').limit(maxDocs).get(),
    db.collection('supportTicketAdminNotes').limit(500).get(),
  ]);

  const notesByTicketId = new Map<string, SupportAdminInternalNote[]>();
  for (const docSnap of notesSnap.docs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const ticketId = typeof raw.ticketId === 'string' ? raw.ticketId : '';
    if (!ticketId) continue;
    const note: SupportAdminInternalNote = {
      id: docSnap.id,
      ticketId,
      authorUid: typeof raw.authorUid === 'string' ? raw.authorUid : 'unknown',
      authorEmail: typeof raw.authorEmail === 'string' ? raw.authorEmail : '',
      authorRole: typeof raw.authorRole === 'string' ? raw.authorRole : 'admin',
      body: typeof raw.body === 'string' ? raw.body : '',
      createdAt: normalizeTimestamp(raw.createdAt),
    };
    const existingList = notesByTicketId.get(ticketId) || [];
    existingList.push(note);
    notesByTicketId.set(ticketId, existingList);
  }

  const statusFilter =
    params?.status && params.status !== 'all' ? params.status : null;
  const categoryFilter =
    params?.category && params.category !== 'all' ? params.category : null;
  const searchQuery = params?.query ? params.query.trim().toLowerCase() : '';

  return ticketsSnap.docs
    .map((docSnap) => {
      const record = normalizeSupportTicketDoc(
        docSnap.id,
        (docSnap.data() ?? {}) as Record<string, unknown>
      );
      const internalNotes = (notesByTicketId.get(record.id) || []).sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
      return {
        ...record,
        internalNotes,
      } satisfies AdminSupportTicketView;
    })
    .filter((ticket) => {
      if (statusFilter && ticket.status !== statusFilter) return false;
      if (categoryFilter && ticket.category !== categoryFilter) return false;
      if (searchQuery) {
        const haystack = [
          ticket.referenceCode,
          ticket.subject,
          ticket.contactEmail || '',
          ticket.requesterDisplayName,
          ticket.opportunityId || '',
          ticket.category,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchQuery)) return false;
      }
      return true;
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function updateAdminSupportTicketServer(params: {
  actor: AdminActorIdentity;
  ticketId: string;
  status?: unknown;
  category?: unknown;
  publicReply?: unknown;
  internalNote?: unknown;
  resolutionSummary?: unknown;
  claimTicket?: boolean;
  db?: Firestore | null;
}): Promise<{
  ticket: AdminSupportTicketView;
  auditEventId: string;
  emailOutcome: SupportEmailDispatchOutcome | null;
}> {
  const cleanTicketId = stripUnsafeControlChars(params.ticketId);
  if (!OPPORTUNITY_ID_PATTERN.test(cleanTicketId)) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Invalid support ticket identifier.'
    );
  }

  const hasStatusUpdate = params.status !== undefined && params.status !== '';
  if (hasStatusUpdate && !isValidSupportTicketStatus(params.status)) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Invalid support ticket status.'
    );
  }

  const hasCategoryUpdate =
    params.category !== undefined && params.category !== '';
  if (hasCategoryUpdate && !isValidSupportCategory(params.category)) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Invalid support ticket category.'
    );
  }

  const cleanReply =
    typeof params.publicReply === 'string'
      ? stripUnsafeControlChars(params.publicReply)
      : '';
  if (cleanReply.length > 3000) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Reply cannot exceed 3,000 characters.'
    );
  }

  const cleanInternalNote =
    typeof params.internalNote === 'string'
      ? stripUnsafeControlChars(params.internalNote)
      : '';
  if (cleanInternalNote.length > 2000) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Internal note cannot exceed 2,000 characters.'
    );
  }

  const hasResolutionUpdate = params.resolutionSummary !== undefined;
  const cleanResolution =
    typeof params.resolutionSummary === 'string'
      ? stripUnsafeControlChars(params.resolutionSummary)
      : '';
  if (cleanResolution.length > 600) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Resolution summary cannot exceed 600 characters.'
    );
  }

  if (
    !hasStatusUpdate &&
    !hasCategoryUpdate &&
    !cleanReply &&
    !cleanInternalNote &&
    !hasResolutionUpdate &&
    !params.claimTicket
  ) {
    throw new SupportTicketStoreError(
      'VALIDATION_ERROR',
      400,
      'Provide at least one ticket update, reply, or internal note.'
    );
  }

  const db = params.db ?? getFirebaseAdminFirestore();
  if (!db) {
    throw new SupportTicketStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      503,
      'Support ticket storage is temporarily unavailable.'
    );
  }

  const ticketRef = db.collection('supportTickets').doc(cleanTicketId);
  const nowIso = new Date().toISOString();

  const txResult = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ticketRef);
    if (!snap.exists) {
      throw new SupportTicketStoreError(
        'NOT_FOUND',
        404,
        'Support ticket not found.'
      );
    }

    const existing = normalizeSupportTicketDoc(
      snap.id,
      (snap.data() ?? {}) as Record<string, unknown>
    );

    const existingNotesSnap = await tx.get(
      db
        .collection('supportTicketAdminNotes')
        .where('ticketId', '==', existing.id)
        .limit(100)
    );

    const existingNotes: SupportAdminInternalNote[] = existingNotesSnap.docs.map(
      (nDoc) => {
        const raw = (nDoc.data() ?? {}) as Record<string, unknown>;
        return {
          id: nDoc.id,
          ticketId: existing.id,
          authorUid: typeof raw.authorUid === 'string' ? raw.authorUid : 'unknown',
          authorEmail: typeof raw.authorEmail === 'string' ? raw.authorEmail : '',
          authorRole: typeof raw.authorRole === 'string' ? raw.authorRole : 'admin',
          body: typeof raw.body === 'string' ? raw.body : '',
          createdAt: normalizeTimestamp(raw.createdAt),
        };
      }
    );

    let nextStatus: SupportTicketStatus = hasStatusUpdate
      ? (params.status as SupportTicketStatus)
      : existing.status;

    if (!hasStatusUpdate && cleanReply && existing.status === 'Open') {
      nextStatus = 'Awaiting Response';
    }

    const nextCategory: SupportCategory = hasCategoryUpdate
      ? (params.category as SupportCategory)
      : existing.category;

    const nextMessages = [...existing.messages];
    if (cleanReply) {
      nextMessages.push({
        id: `msg_${randomBytes(4).toString('hex')}`,
        authorRole: 'support',
        authorLabel: 'EligibleIQ Support',
        body: cleanReply,
        createdAt: nowIso,
      });
    }

    const nextResolutionSummary = hasResolutionUpdate
      ? cleanResolution || null
      : existing.resolutionSummary;

    const nextAssignedUid =
      params.claimTicket || cleanReply || nextStatus !== existing.status
        ? existing.assignedToUid || params.actor.uid
        : existing.assignedToUid;
    const nextAssignedEmail =
      params.claimTicket || cleanReply || nextStatus !== existing.status
        ? existing.assignedToEmail || params.actor.email
        : existing.assignedToEmail;

    const resolvedAt =
      nextStatus === 'Resolved'
        ? existing.resolvedAt || nowIso
        : nextStatus === 'Open' || nextStatus === 'In Review'
          ? null
          : existing.resolvedAt;
    const closedAt =
      nextStatus === 'Closed'
        ? existing.closedAt || nowIso
        : nextStatus === 'Open' || nextStatus === 'In Review'
          ? null
          : existing.closedAt;

    const ticketPatch = {
      status: nextStatus,
      category: nextCategory,
      messages: nextMessages,
      resolutionSummary: nextResolutionSummary,
      assignedToUid: nextAssignedUid,
      assignedToEmail: nextAssignedEmail,
      updatedAt: nowIso,
      lastReplyAt: cleanReply ? nowIso : existing.lastReplyAt,
      resolvedAt,
      closedAt,
    };

    tx.update(ticketRef, ticketPatch);

    let appendedNote: SupportAdminInternalNote | null = null;
    if (cleanInternalNote) {
      const noteId = `sup_note_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
      appendedNote = {
        id: noteId,
        ticketId: existing.id,
        authorUid: params.actor.uid,
        authorEmail: params.actor.email,
        authorRole: params.actor.role,
        body: cleanInternalNote,
        createdAt: nowIso,
      };
      tx.set(db.collection('supportTicketAdminNotes').doc(noteId), appendedNote);
    }

    const changeTags: string[] = [];
    if (nextStatus !== existing.status) {
      changeTags.push(`status: ${existing.status} -> ${nextStatus}`);
    }
    if (nextCategory !== existing.category) {
      changeTags.push(`category: ${existing.category} -> ${nextCategory}`);
    }
    if (cleanReply) {
      changeTags.push('public support reply sent');
    }
    if (cleanInternalNote) {
      changeTags.push('internal note added');
    }
    if (hasResolutionUpdate && nextResolutionSummary !== existing.resolutionSummary) {
      changeTags.push('resolution summary updated');
    }
    if (params.claimTicket && existing.assignedToUid !== nextAssignedUid) {
      changeTags.push('assigned to reviewer');
    }

    let action: AdminAuditActionType = 'support_ticket_updated';
    if (cleanReply && nextStatus === existing.status) {
      action = 'support_ticket_replied';
    } else if (nextStatus !== existing.status && !cleanReply && !cleanInternalNote) {
      action = 'support_ticket_status_updated';
    } else if (cleanInternalNote && !cleanReply && nextStatus === existing.status) {
      action = 'support_ticket_note_added';
    }

    // Never copy private ticket message text or requester PII into immutable audit logs.
    const auditEvent = createAdminAuditEvent({
      actor: params.actor,
      action,
      targetEntityType: 'support_ticket',
      targetEntityId: existing.id,
      targetLabel: `${existing.referenceCode} (${nextCategory})`,
      previousState: `${existing.status} | ${existing.category}`,
      newState: `${nextStatus} | ${nextCategory}`,
      reason: changeTags.join('; ') || 'Support ticket updated',
      timestamp: nowIso,
    });

    const auditDocPayload: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(auditEvent)) {
      if (v !== undefined) auditDocPayload[k] = v;
    }
    tx.set(db.collection('adminAuditLogs').doc(auditEvent.id), auditDocPayload);

    const updatedTicket: AdminSupportTicketView = {
      ...existing,
      ...ticketPatch,
      internalNotes: [
        ...existingNotes,
        ...(appendedNote ? [appendedNote] : []),
      ].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    };

    return {
      updatedTicket,
      auditEventId: auditEvent.id,
    };
  });

  let emailOutcome: SupportEmailDispatchOutcome | null = null;
  if (cleanReply) {
    emailOutcome = await trySendSupportEmail({
      recipientEmail: txResult.updatedTicket.contactEmail,
      referenceCode: txResult.updatedTicket.referenceCode,
      subject: `Update on support request ${txResult.updatedTicket.referenceCode}`,
      bodyText: [
        `There is a new update on your support ticket ${txResult.updatedTicket.referenceCode}.`,
        `Current status: ${txResult.updatedTicket.status}`,
        '',
        cleanReply,
      ].join('\n'),
      userId: txResult.updatedTicket.requesterUid || `guest_${txResult.updatedTicket.id}`,
    });
  }

  return {
    ticket: txResult.updatedTicket,
    auditEventId: txResult.auditEventId,
    emailOutcome,
  };
}
