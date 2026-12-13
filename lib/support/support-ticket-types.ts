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

