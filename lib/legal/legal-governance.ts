export type LegalDocumentStatus = 'provisional_draft' | 'owner_approved';

export interface LegalDocumentGovernanceMeta {
  documentId: 'privacy' | 'terms';
  title: string;
  status: LegalDocumentStatus;
  statusLabel: string;
  version: string;
  effectiveDateLabel: string;
  lastArchitectureReviewIso: string;
  isOwnerApproved: boolean;
  requiresMandatoryConsent: boolean;
  governanceSummary: string;
}

export interface OwnerLegalCompletionItem {
  key: string;
  appliesTo: ('privacy' | 'terms')[];
  fieldLabel: string;
  reasonRequired: string;
  status: 'pending_owner_confirmation';
}

export const PRIVACY_DOCUMENT_META: LegalDocumentGovernanceMeta = {
  documentId: 'privacy',
  title: 'Privacy Information & Data Lifecycle Notice',
  status: 'provisional_draft',
  statusLabel: 'Provisional Informational Draft',
  version: '0.4-provisional',
  effectiveDateLabel: 'Pending platform owner confirmation',
  lastArchitectureReviewIso: '2026-12-13',
  isOwnerApproved: false,
  requiresMandatoryConsent: false,
  governanceSummary:
    'This provisional notice accurately describes EligibleIQ technical data processing and available user privacy controls. It is not a finalized legal notice and does not assert statutory compliance certifications.',
};

export const TERMS_DOCUMENT_META: LegalDocumentGovernanceMeta = {
  documentId: 'terms',
  title: 'Terms of Use & Service Boundaries',
  status: 'provisional_draft',
  statusLabel: 'Provisional Informational Draft',
  version: '0.4-provisional',
  effectiveDateLabel: 'Pending platform owner confirmation',
  lastArchitectureReviewIso: '2026-12-13',
  isOwnerApproved: false,
  requiresMandatoryConsent: false,
  governanceSummary:
    'This provisional summary outlines platform scope, non-guarantee boundaries, user responsibilities, and disabled commercial features. Binding legal terms await platform owner completion and formal sign-off.',
};

/**
 * Internal owner-completion checklist tracking legal, operational, and statutory
 * items intentionally withheld from public placeholder fabrication until verified
 * by the platform owner prior to formal publication.
 */
export const OWNER_LEGAL_COMPLETION_CHECKLIST: readonly OwnerLegalCompletionItem[] = [
  {
    key: 'operator_legal_entity',
    appliesTo: ['privacy', 'terms'],
    fieldLabel: 'Registered legal entity name and operating address',
    reasonRequired:
      'Must identify the verified legal operator without displaying placeholder company names or addresses.',
    status: 'pending_owner_confirmation',
  },
  {
    key: 'privacy_grievance_officer',
    appliesTo: ['privacy'],
    fieldLabel: 'Designated privacy contact and grievance officer details',
    reasonRequired:
      'Required before publishing a finalized privacy notice with statutory grievance escalation contacts.',
    status: 'pending_owner_confirmation',
  },
  {
    key: 'retention_schedule_signoff',
    appliesTo: ['privacy'],
    fieldLabel: 'Confirmed retention durations per data category',
    reasonRequired:
      'Exact retention periods for user profiles, support tickets, staged deletion jobs, and security audit logs require owner policy approval.',
    status: 'pending_owner_confirmation',
  },
  {
    key: 'deletion_pipeline_release_verification',
    appliesTo: ['privacy'],
    fieldLabel: 'Release verification of automated account deletion endpoint',
    reasonRequired:
      'Self-service deletion API (/api/v1/users/me/delete) currently fails closed pending end-to-end provider and ownership purge verification.',
    status: 'pending_owner_confirmation',
  },
  {
    key: 'governing_law_and_jurisdiction',
    appliesTo: ['terms'],
    fieldLabel: 'Governing law, venue, and dispute resolution procedure',
    reasonRequired:
      'Binding legal jurisdiction and dispute handling terms cannot be asserted without owner legal counsel sign-off.',
    status: 'pending_owner_confirmation',
  },
  {
    key: 'statutory_compliance_review',
    appliesTo: ['privacy'],
    fieldLabel: 'Jurisdictional legal review (including DPDP / GDPR applicability)',
    reasonRequired:
      'Platform does not claim regulatory compliance certifications solely on the basis of technical controls.',
    status: 'pending_owner_confirmation',
  },
  {
    key: 'effective_date_and_consent_gate',
    appliesTo: ['privacy', 'terms'],
    fieldLabel: 'Formal publication date and version consent activation',
    reasonRequired:
      'Provisional policies must never force mandatory consent prompts or present unapproved effective dates.',
    status: 'pending_owner_confirmation',
  },
];
