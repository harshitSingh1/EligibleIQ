import type { ApplicationStage, ReportReason } from '@/lib/opportunities-data';

export const NOT_APPLIED_REASONS = {
  expired: 'Application closed or expired',
  broken_link: 'Official link not working',
  portal_error: 'Application form or portal error',
  not_eligible: 'I do not meet the eligibility criteria',
  applying_later: 'I plan to apply later',
  not_interested: 'Not interested / role not suitable',
  other: 'Other reason',
} as const;

export type NotAppliedReason = keyof typeof NOT_APPLIED_REASONS;

export function isNotAppliedReason(value: unknown): value is NotAppliedReason {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(NOT_APPLIED_REASONS, value);
}

// Existing submitted or terminal application stages must never be demoted by a portal prompt.
export function canRecordNotApplied(stage?: ApplicationStage | string, appliedAt?: unknown): boolean {
  return !appliedAt && (stage === undefined || stage === 'Saved' || stage === 'Interested' || stage === 'Preparing');
}

export function normalizeNotAppliedReason(value: unknown, stage?: ApplicationStage | string, appliedAt?: unknown): NotAppliedReason | null {
  return canRecordNotApplied(stage, appliedAt) && isNotAppliedReason(value) ? value : null;
}

// Only availability failures are candidate quality reports, not personal preferences.
export function reportForNotAppliedReason(reason: NotAppliedReason): { reason: ReportReason; details: string } | null {
  if (reason === 'expired') return { reason: 'Expired opportunity', details: 'I could not apply because the application appeared closed or expired on the official portal.' };
  if (reason === 'broken_link') return { reason: 'Broken link', details: 'I could not apply because the official link did not work when I tried it.' };
  return null;
}
