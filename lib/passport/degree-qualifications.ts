/**
 * Qualification families. Legacy multi-degree labels are ambiguous, not synonyms.
 * Engineering variants remain one family for compatibility with existing Passport data.
 * No stored student value is silently migrated or expanded.
 */
const DEGREES: ReadonlyArray<{ label: string; pattern: RegExp; undergraduate?: boolean }> = [
  { label: 'B.Tech / B.E.', pattern: /\b(?:b\.?\s*tech\b|b\s*\.\s*e\b\.?|bachelor(?:'s)?\s+of\s+(?:technology|engineering)\b)/i, undergraduate: true },
  { label: 'B.Sc', pattern: /\b(?:b\.?\s*sc\b|b\.s\.|bachelor\s+of\s+science\b)/i, undergraduate: true },
  { label: 'BCA', pattern: /\b(?:b\.?\s*c\.?\s*a\b|bachelor\s+of\s+computer\s+applications\b)/i, undergraduate: true },
  { label: 'M.Tech / M.E.', pattern: /\b(?:m\.?\s*tech\b|m\s*\.\s*e\b\.?|master(?:'s)?\s+of\s+(?:technology|engineering)\b)/i },
  { label: 'MCA', pattern: /\b(?:m\.?\s*c\.?\s*a\b|master\s+of\s+computer\s+applications\b)/i },
  { label: 'M.Sc', pattern: /\b(?:m\.?\s*sc\b|m\.s\.|master\s+of\s+science\b)/i },
  { label: 'Integrated Dual Degree', pattern: /\b(?:integrated\s+(?:degree|dual\s+degree)|dual\s+degree|bs-ms)\b/i },
  { label: 'B.Com', pattern: /\b(?:b\.?\s*com\b|bachelor\s+of\s+commerce\b)/i, undergraduate: true },
  { label: 'BBA', pattern: /\b(?:b\.?\s*b\.?\s*a\b|bachelor\s+of\s+business\s+administration\b)/i, undergraduate: true },
  { label: 'MBA', pattern: /\b(?:m\.?\s*b\.?\s*a\b|master\s+of\s+business\s+administration\b)/i },
  { label: 'PGDM', pattern: /\b(?:pgdm|postgraduate\s+diploma\s+in\s+management)\b/i },
  { label: 'B.A. / Humanities', pattern: /\b(?:b\.a\b\.?|bachelor\s+of\s+arts\b)/i, undergraduate: true },
  { label: 'B.Des', pattern: /\b(?:b\.?\s*des\b|bachelor\s+of\s+design\b)/i, undergraduate: true },
  { label: 'M.Des', pattern: /\b(?:m\.?\s*des\b|master\s+of\s+design\b)/i },
  { label: 'PhD / Doctoral', pattern: /\b(?:ph\.?\s*d\b|doctoral|doctorate)\b/i },
];

export const EXACT_DEGREE_OPTIONS = DEGREES.map(({ label }) => label);

export function extractNamedDegreeLabels(text: string): string[] {
  if (text.trim().toLowerCase() === 'ba') return ['B.A. / Humanities'];
  return DEGREES.filter(({ pattern }) => pattern.test(text)).map(({ label }) => label);
}

export function isAmbiguousDegreeLabel(value: string): boolean {
  return extractNamedDegreeLabels(value).length > 1;
}

export type DegreeMatch = 'Pass' | 'Fail' | 'Unknown';

/** Only a definite match can meet a mandatory requirement. */
export function evaluateDegreeRequirement(profile: string, requirements: readonly string[]): DegreeMatch {
  const value = profile.trim();
  if (!value) return 'Unknown';
  if (requirements.some((r) => /\b(?:all degrees|any degree|open to all|all streams)\b/i.test(r))) return 'Pass';
  const student = extractNamedDegreeLabels(value);
  const definite = new Set<string>();
  const ambiguous = new Set<string>();
  let allUndergraduate = false;
  let literalMatch = false;
  let unrecognizedRequirement = false;
  for (const requirement of requirements) {
    if (/\ball undergraduate\b/i.test(requirement) || requirement.trim() === 'Bachelor (General)') {
      allUndergraduate = true;
      continue;
    }
    const named = extractNamedDegreeLabels(requirement);
    if (named.length > 1) {
      // An old grouped catalogue label does not prove each member was required.
      named.forEach((degree) => ambiguous.add(degree));
    } else if (named.length === 1) {
      definite.add(named[0]);
    } else if (requirement.trim().toLowerCase() === value.toLowerCase()) {
      literalMatch = true;
    } else {
      unrecognizedRequirement = true;
    }
  }
  if (student.length === 0) return literalMatch ? 'Pass' : 'Unknown';
  if (allUndergraduate) {
    DEGREES.filter((degree) => degree.undergraduate).forEach(({ label }) => definite.add(label));
  }
  if (student.every((degree) => definite.has(degree))) return 'Pass';
  if (student.some((degree) => definite.has(degree) || ambiguous.has(degree))) return 'Unknown';
  return unrecognizedRequirement ? 'Unknown' : 'Fail';
}

/**
 * Protect pending ATS proposals produced when the extractor stored unrelated
 * qualifications under one label. Also catch missing or extra newly exact degrees.
 * Do not disturb unrelated legacy engineering-only audit rules.
 */
export function hasExactDegreeReconciliationNeeded(staged: readonly string[], extracted: readonly string[]): boolean {
  const needsExact = (value: string) =>
    isAmbiguousDegreeLabel(value) ||
    EXACT_DEGREE_OPTIONS.some((label) =>
      label !== 'B.Tech / B.E.' && label !== 'PhD / Doctoral' &&
      label.toLowerCase() === value.trim().toLowerCase());
  if (![...staged, ...extracted].some(needsExact)) return false;
  const normalize = (values: readonly string[]) => [...new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean))].sort().join('|');
  return normalize(staged) !== normalize(extracted);
}
