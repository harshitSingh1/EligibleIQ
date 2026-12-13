import {
  ORGANIZATION_TYPES,
  getVerificationRequirementsForOrgType,
  validateOrganizationRegistration,
  type OrganizationType,
  type RegisterOrganizationInput,
} from '@/lib/organizations/organization-engine';

export type RegistrationWizardStep = 1 | 2 | 3;

export interface RegistrationWizardStepMeta {
  step: RegistrationWizardStep;
  code: string;
  title: string;
  shortTitle: string;
  subtitle: string;
}

export const REGISTRATION_WIZARD_STEPS: RegistrationWizardStepMeta[] = [
  {
    step: 1,
    code: '01',
    title: 'Organization Information',
    shortTitle: 'Organization',
    subtitle: 'Identity, official website, location, and mission',
  },
  {
    step: 2,
    code: '02',
    title: 'Authorized Representative',
    shortTitle: 'Representative',
    subtitle: 'Private moderator contact authorized to act for the organization',
  },
  {
    step: 3,
    code: '03',
    title: 'Verification Evidence',
    shortTitle: 'Verification',
    subtitle: 'Type-specific registration credentials and proof of authority',
  },
];

export const ORG_TYPE_DESCRIPTIONS: Record<OrganizationType, string> = {
  Company: 'Employers, engineering teams & hiring portals',
  Startup: 'Early-stage ventures & technical product teams',
  University: 'Universities, colleges & academic cells',
  'Research Institute': 'Research labs, fellowships & R&D centers',
  'Government Body': 'Public agencies, ministries & nodal portals',
  'Non-Profit / Foundation': 'Foundations, scholarship trusts & NGOs',
  'Student Organization': 'Student chapters, communities & hackathon hosts',
};

const STEP_1_FIELDS = new Set<string>([
  'displayName',
  'legalName',
  'organizationType',
  'officialWebsite',
  'industryDomain',
  'officialContactEmail',
  'country',
  'stateRegion',
  'city',
  'description',
  'organizationSize',
  'foundedYear',
  'publicContactInfo',
]);

const STEP_2_FIELDS = new Set<string>([
  'representativeName',
  'representativeDesignation',
  'representativeWorkEmail',
  'representativePhone',
]);

const STEP_3_FIELDS = new Set<string>([
  'registrationIdentifier',
  'authorityProofSummary',
  'supportingReferences',
  'verificationNotesFromOrg',
]);

/**
 * Returns a strictly clean initial organization registration payload with zero
 * invented defaults (no fabricated city, state, industry, designation, or year).
 * Only verified signed-in user identity hints may be pre-populated when supplied.
 */
export function createEmptyOrganizationRegistrationInput(userHint?: {
  email?: string | null;
  displayName?: string | null;
}): RegisterOrganizationInput {
  const email = (userHint?.email || '').trim();
  const displayName = (userHint?.displayName || '').trim();

  return {
    displayName: '',
    legalName: '',
    organizationType: 'Company',
    officialWebsite: '',
    country: '',
    stateRegion: '',
    city: '',
    description: '',
    industryDomain: '',
    organizationSize: '',
    foundedYear: undefined,
    officialContactEmail: email,
    publicContactInfo: '',
    representativeName: displayName,
    representativeDesignation: '',
    representativeWorkEmail: email,
    representativePhone: '',
    registrationIdentifier: '',
    authorityProofSummary: '',
    supportingReferences: '',
    verificationNotesFromOrg: '',
    submitForVerificationImmediately: true,
  };
}

/**
 * Validates only the fields belonging to a single step of the 3-step registration wizard,
 * using the canonical `validateOrganizationRegistration` rules without weakening checks.
 */
export function validateRegistrationWizardStep(
  step: RegistrationWizardStep,
  input: RegisterOrganizationInput,
  options?: { submitForVerificationImmediately?: boolean }
): { valid: boolean; errors: Record<string, string> } {
  const submitForVerificationImmediately =
    options?.submitForVerificationImmediately ?? true;

  const fullResult = validateOrganizationRegistration(
    {
      ...input,
      submitForVerificationImmediately,
    },
    []
  );

  const allowedFields =
    step === 1
      ? STEP_1_FIELDS
      : step === 2
        ? STEP_2_FIELDS
        : STEP_3_FIELDS;

  const stepErrors: Record<string, string> = {};
  for (const [key, message] of Object.entries(fullResult.errors)) {
    if (allowedFields.has(key)) {
      stepErrors[key] = message;
    }
  }

  // Optional foundedYear range validation on Step 1 when provided
  if (step === 1 && input.foundedYear !== undefined) {
    const currentYear = new Date().getFullYear();
    if (
      !Number.isInteger(input.foundedYear) ||
      input.foundedYear < 1800 ||
      input.foundedYear > currentYear
    ) {
      stepErrors.foundedYear = `Enter a valid year between 1800 and ${currentYear}.`;
    }
  }

  // Optional supportingReferences URL check on Step 3 when provided
  if (step === 3 && (input.supportingReferences || '').trim().length > 0) {
    const trimmedRef = (input.supportingReferences || '').trim();
    if (
      !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmedRef) &&
      trimmedRef.length < 8
    ) {
      stepErrors.supportingReferences =
        'Enter a valid https:// reference link or leave blank.';
    }
  }

  return {
    valid: Object.keys(stepErrors).length === 0,
    errors: stepErrors,
  };
}

/**
 * Determines the earliest step containing a validation error so submitting on Step 3
 * can smoothly guide the user back to fix any missing field.
 */
export function findEarliestStepWithErrors(
  errors: Record<string, string>
): RegistrationWizardStep | null {
  const keys = Object.keys(errors);
  if (keys.some((k) => STEP_1_FIELDS.has(k))) return 1;
  if (keys.some((k) => STEP_2_FIELDS.has(k))) return 2;
  if (keys.some((k) => STEP_3_FIELDS.has(k))) return 3;
  return null;
}

export interface StoredOrganizationRegistrationDraft {
  ownerUid: string;
  step: RegistrationWizardStep;
  savedAtIso: string;
  form: RegisterOrganizationInput;
}

export function getOrgRegistrationDraftStorageKey(uid: string): string {
  return `maukaloop_v2_org_reg_draft_${uid}`;
}

export function saveOrgRegistrationDraftToStorage(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  uid: string,
  step: RegistrationWizardStep,
  form: RegisterOrganizationInput,
  nowIso = new Date().toISOString()
): StoredOrganizationRegistrationDraft | null {
  if (!storage || !uid) return null;
  const payload: StoredOrganizationRegistrationDraft = {
    ownerUid: uid,
    step,
    savedAtIso: nowIso,
    form,
  };
  try {
    storage.setItem(getOrgRegistrationDraftStorageKey(uid), JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function loadOrgRegistrationDraftFromStorage(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  uid: string
): StoredOrganizationRegistrationDraft | null {
  if (!storage || !uid) return null;
  try {
    const raw = storage.getItem(getOrgRegistrationDraftStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOrganizationRegistrationDraft>;
    if (!parsed || parsed.ownerUid !== uid || !parsed.form) return null;

    const rawType = parsed.form.organizationType;
    const safeType: OrganizationType =
      rawType && ORGANIZATION_TYPES.includes(rawType) ? rawType : 'Company';
    const safeStep: RegistrationWizardStep =
      parsed.step === 1 || parsed.step === 2 || parsed.step === 3
        ? parsed.step
        : 1;

    return {
      ownerUid: uid,
      step: safeStep,
      savedAtIso:
        typeof parsed.savedAtIso === 'string'
          ? parsed.savedAtIso
          : new Date().toISOString(),
      form: {
        ...createEmptyOrganizationRegistrationInput(),
        ...parsed.form,
        organizationType: safeType,
        foundedYear:
          typeof parsed.form.foundedYear === 'number' &&
          Number.isInteger(parsed.form.foundedYear)
            ? parsed.form.foundedYear
            : undefined,
      },
    };
  } catch {
    return null;
  }
}

export function clearOrgRegistrationDraftFromStorage(
  storage: Pick<Storage, 'removeItem'> | null | undefined,
  uid: string
): void {
  if (!storage || !uid) return;
  try {
    storage.removeItem(getOrgRegistrationDraftStorageKey(uid));
  } catch {
    // ignore storage errors
  }
}

export function getOrgTypeVerificationSummary(orgType: OrganizationType): {
  registrationLabel: string;
  registrationRequired: boolean;
  expectedDomainHint: string;
  supportingDocHint: string;
  authorityProofLabel: string;
} {
  const spec = getVerificationRequirementsForOrgType(orgType);
  return {
    registrationLabel: spec.registrationLabel,
    registrationRequired: spec.registrationRequired,
    expectedDomainHint: spec.expectedDomainHint,
    supportingDocHint: spec.supportingDocHint,
    authorityProofLabel: spec.authorityProofLabel,
  };
}
