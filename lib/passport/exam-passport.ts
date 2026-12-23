import type { ExamQualificationRecord } from '@/lib/opportunities-data';

export interface ExamPresetMeta {
  exam: string;
  badge: string;
  shortTitle: string;
  category: 'nqt' | 'gate' | 'research' | 'entrance';
  accent: 'indigo' | 'amber' | 'cobalt' | 'plum';
  subtitle: string;
  paperLabel: string;
  paperPlaceholder: string;
  scoreLabel: string;
  scorePlaceholder: string;
  yearPlaceholder: string;
  validityLabel: string;
  validityPlaceholder: string;
  disclaimer: string;
}

export const EXAM_PASSPORT_PRESETS: ExamPresetMeta[] = [
  {
    exam: 'TCS iON NQT',
    badge: 'Scorecard',
    shortTitle: 'TCS iON NQT',
    category: 'nqt',
    accent: 'amber',
    subtitle: 'Independent employability assessment scorecard shared with participating employers.',
    paperLabel: 'Variant / Subject Paper',
    paperPlaceholder: 'e.g., Cognitive + IT Programming',
    scoreLabel: 'Score / Percentage',
    scorePlaceholder: 'e.g., 78% Cognitive · 84% IT',
    yearPlaceholder: 'e.g., 2026',
    validityLabel: 'Scorecard Validity',
    validityPlaceholder: 'e.g., Valid 2 years (until 2028)',
    disclaimer:
      'TCS iON NQT is an independent assessment scorecard and is never equated with direct TCS company recruitment.',
  },
  {
    exam: 'GATE',
    badge: 'National Exam',
    shortTitle: 'GATE',
    category: 'gate',
    accent: 'indigo',
    subtitle: 'Graduate Aptitude Test in Engineering for PSU technical hiring, M.Tech, and labs.',
    paperLabel: 'Paper Code / Subject',
    paperPlaceholder: 'e.g., CS, DA, EC, EE, ME',
    scoreLabel: 'GATE Score / AIR',
    scorePlaceholder: 'e.g., 742 / 1000 · AIR 518',
    yearPlaceholder: 'e.g., 2026',
    validityLabel: 'Score Validity',
    validityPlaceholder: 'e.g., Valid 3 years (until Mar 2029)',
    disclaimer:
      'Self-reported GATE scorecard. Always verify paper code, category cutoff, and PSU year validity in the official notification.',
  },
  {
    exam: 'UGC NET',
    badge: 'Research & Academic',
    shortTitle: 'UGC NET',
    category: 'research',
    accent: 'plum',
    subtitle: 'National Eligibility Test for JRF fellowships, PhD admissions, and teaching routes.',
    paperLabel: 'Subject / Paper',
    paperPlaceholder: 'e.g., Computer Science & Applications',
    scoreLabel: 'Percentile / Qualification',
    scorePlaceholder: 'e.g., 99.1 percentile · JRF',
    yearPlaceholder: 'e.g., 2026',
    validityLabel: 'Award / Validity',
    validityPlaceholder: 'e.g., JRF valid 3 years',
    disclaimer:
      'Self-reported qualification. Confirm JRF award letter validity and subject eligibility in official notices.',
  },
  {
    exam: 'CSIR NET',
    badge: 'Science Fellowship',
    shortTitle: 'CSIR NET',
    category: 'research',
    accent: 'cobalt',
    subtitle: 'Joint CSIR-UGC NET for national science labs, doctoral fellowships, and research.',
    paperLabel: 'Science Subject',
    paperPlaceholder: 'e.g., Mathematical / Physical / Life Sciences',
    scoreLabel: 'Rank / Percentile',
    scorePlaceholder: 'e.g., AIR 142 · JRF',
    yearPlaceholder: 'e.g., 2026',
    validityLabel: 'Validity Period',
    validityPlaceholder: 'e.g., Valid 2 years from issue',
    disclaimer:
      'Self-reported qualification. Confirm CSIR/UGC fellowship tenure and lab criteria directly with the hosting institution.',
  },
  {
    exam: 'CAT',
    badge: 'Management',
    shortTitle: 'CAT',
    category: 'entrance',
    accent: 'amber',
    subtitle: 'Common Admission Test for postgraduate management and fellowship programmes.',
    paperLabel: 'Sectional Focus (Optional)',
    paperPlaceholder: 'e.g., VARC / DILR / QA',
    scoreLabel: 'Overall Percentile',
    scorePlaceholder: 'e.g., 97.6 percentile',
    yearPlaceholder: 'e.g., 2025',
    validityLabel: 'Score Validity',
    validityPlaceholder: 'e.g., Valid for 2026 admission cycle',
    disclaimer:
      'Self-reported score. Official sectional and overall cutoffs vary by institution and admission year.',
  },
  {
    exam: 'JEE Advanced',
    badge: 'Engineering Entrance',
    shortTitle: 'JEE Advanced',
    category: 'entrance',
    accent: 'cobalt',
    subtitle: 'National entrance rank referenced by select undergraduate scholarships and programmes.',
    paperLabel: 'Track / Stream',
    paperPlaceholder: 'e.g., B.Tech / BS / Integrated',
    scoreLabel: 'CRL / Rank',
    scorePlaceholder: 'e.g., CRL 4250',
    yearPlaceholder: 'e.g., 2024',
    validityLabel: 'Cycle Reference',
    validityPlaceholder: 'e.g., 2024 admission year',
    disclaimer:
      'Self-reported qualification. Scholarship and programme authorities verify official JEE rank cards independently.',
  },
  {
    exam: 'TCS NQT',
    badge: 'Hiring Drive',
    shortTitle: 'TCS NQT (Direct Drive)',
    category: 'nqt',
    accent: 'plum',
    subtitle: 'Direct TCS campus or off-campus National Qualifier Test hiring drive only.',
    paperLabel: 'Drive Track',
    paperPlaceholder: 'e.g., Ninja / Digital / Prime',
    scoreLabel: 'Status / Band (Optional)',
    scorePlaceholder: 'e.g., Shortlisted (Digital)',
    yearPlaceholder: 'e.g., 2026',
    validityLabel: 'Drive Cycle',
    validityPlaceholder: 'e.g., 2026 hiring batch',
    disclaimer:
      'Only add this for a direct TCS hiring drive. Keep independent TCS iON NQT scorecards recorded separately under TCS iON NQT.',
  },
];

export const EXAM_PASSPORT_MAX_RECORDS = 10;
export const EXAM_FIELD_LIMITS = {
  exam: 40,
  score: 60,
  paper: 80,
  year: 10,
  validity: 60,
} as const;

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const YEAR_REGEX = /^(199\d|20[0-3]\d)$/;

export function examKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function getExamPresetMeta(examName: string): ExamPresetMeta {
  const key = examKey(examName);
  const found = EXAM_PASSPORT_PRESETS.find((preset) => examKey(preset.exam) === key);
  if (found) return found;
  return {
    exam: examName.trim(),
    badge: 'Other Exam',
    shortTitle: examName.trim() || 'Custom Exam',
    category: 'entrance',
    accent: 'cobalt',
    subtitle: 'Self-reported competitive exam, fellowship test, or hiring assessment.',
    paperLabel: 'Paper / Subject / Track',
    paperPlaceholder: 'e.g., Paper code, domain, or track',
    scoreLabel: 'Score / Rank / Percentile',
    scorePlaceholder: 'e.g., Score, AIR, or percentile',
    yearPlaceholder: 'e.g., 2026',
    validityLabel: 'Score Validity',
    validityPlaceholder: 'e.g., Valid until 2028 or cycle year',
    disclaimer:
      'Self-reported qualification only. EligibleIQ does not independently verify exam scorecards.',
  };
}

function cleanOptionalField(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

export function sanitizeExamQualifications(
  raw: unknown,
  maxItems = EXAM_PASSPORT_MAX_RECORDS
): ExamQualificationRecord[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, ExamQualificationRecord>();

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const exam = cleanOptionalField(obj.exam, EXAM_FIELD_LIMITS.exam);
    if (!exam) continue;
    const key = examKey(exam);
    if (!key) continue;

    const score = cleanOptionalField(obj.score, EXAM_FIELD_LIMITS.score);
    const paper = cleanOptionalField(obj.paper, EXAM_FIELD_LIMITS.paper);
    const year = cleanOptionalField(obj.year, EXAM_FIELD_LIMITS.year);
    const validity = cleanOptionalField(obj.validity, EXAM_FIELD_LIMITS.validity);

    const record: ExamQualificationRecord = {
      exam,
      ...(score ? { score } : {}),
      ...(paper ? { paper } : {}),
      ...(year ? { year } : {}),
      ...(year && typeof obj.month==='string' && /^(0[1-9]|1[0-2])$/.test(obj.month) ? {month:obj.month}:{}),
      ...(validity ? { validity } : {}),
    };

    const existing = byKey.get(key);
    if (existing) {
      byKey.set(key, {
        exam: existing.exam,
        ...(existing.score || record.score ? { score: record.score ?? existing.score } : {}),
        ...(existing.paper || record.paper ? { paper: record.paper ?? existing.paper } : {}),
        ...(record.month ? {month:record.month} :
          existing.month && (!record.year || existing.year===record.year) ? {month:existing.month} : {}),
        ...(existing.year || record.year ? { year: record.year ?? existing.year } : {}),
        ...(existing.validity || record.validity
          ? { validity: record.validity ?? existing.validity }
          : {}),
      });
    } else if (byKey.size < maxItems) {
      byKey.set(key, record);
    }
  }

  return Array.from(byKey.values());
}

export function syncExamPassportFields(params: {
  qualifiedExams?: string[] | null;
  examQualifications?: ExamQualificationRecord[] | null;
}): {
  qualifiedExams: string[];
  examQualifications: ExamQualificationRecord[];
} {
  const structured = sanitizeExamQualifications(params.examQualifications);
  const byKey = new Map<string, ExamQualificationRecord>();

  for (const rec of structured) {
    byKey.set(examKey(rec.exam), rec);
  }

  if (Array.isArray(params.qualifiedExams)) {
    for (const rawName of params.qualifiedExams) {
      const exam = cleanOptionalField(rawName, EXAM_FIELD_LIMITS.exam);
      if (!exam) continue;
      const key = examKey(exam);
      if (!key || byKey.has(key)) continue;
      if (byKey.size >= EXAM_PASSPORT_MAX_RECORDS) break;
      byKey.set(key, { exam });
    }
  }

  const examQualifications = Array.from(byKey.values());
  const qualifiedExams = examQualifications.map((rec) => rec.exam);

  return { qualifiedExams, examQualifications };
}

export function parseStrictExamQualifications(
  value: unknown,
  onError: (message: string) => never
): ExamQualificationRecord[] {
  if (!Array.isArray(value) || value.length > EXAM_PASSPORT_MAX_RECORDS) {
    onError('Invalid examQualifications');
  }

  const items = value as unknown[];
  const byKey = new Map<string, ExamQualificationRecord>();

  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      onError('Invalid examQualifications entry');
    }
    const obj = raw as Record<string, unknown>;
    if (
      typeof obj.exam !== 'string' ||
      !obj.exam.trim() ||
      obj.exam.trim().length > EXAM_FIELD_LIMITS.exam ||
      CONTROL_CHAR_REGEX.test(obj.exam)
    ) {
      onError('Invalid examQualifications.exam');
    }
    const exam = obj.exam.trim();
    const key = examKey(exam);
    if (!key) onError('Invalid examQualifications.exam');

    const checkOptional = (field: 'score' | 'paper' | 'year' | 'validity') => {
      const val = obj[field];
      if (val === undefined || val === null || val === '') return undefined;
      if (
        typeof val !== 'string' ||
        val.trim().length > EXAM_FIELD_LIMITS[field] ||
        CONTROL_CHAR_REGEX.test(val)
      ) {
        onError(`Invalid examQualifications.${field}`);
      }
      const trimmed = (val as string).trim();
      if (field === 'year' && !YEAR_REGEX.test(trimmed)) {
        onError('Invalid examQualifications.year');
      }
      return trimmed;
    };

    const score = checkOptional('score');
    const paper = checkOptional('paper');
    if(obj.month!==undefined && (typeof obj.month!=='string'|| !/^(0[1-9]|1[0-2])$/.test(obj.month)||!obj.year))onError('Invalid examQualifications.month');
    const year = checkOptional('year');
    const validity = checkOptional('validity');

    byKey.set(key, {
      exam,
      ...(score ? { score } : {}),
      ...(paper ? { paper } : {}),
      ...(year ? { year } : {}),
      ...(year && typeof obj.month==='string' && /^(0[1-9]|1[0-2])$/.test(obj.month) ? {month:obj.month}:{}),
      ...(validity ? { validity } : {}),
    });
  }

  return Array.from(byKey.values());
}

export function validateExamQualificationsList(
  records?: ExamQualificationRecord[]
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Array.isArray(records) || records.length === 0) return errors;

  if (records.length > EXAM_PASSPORT_MAX_RECORDS) {
    errors.examQualifications = `You can save up to ${EXAM_PASSPORT_MAX_RECORDS} exam qualifications.`;
  }

  const seen = new Set<string>();
  records.forEach((rec, index) => {
    const label = rec.exam?.trim() || `Exam #${index + 1}`;
    const key = examKey(rec.exam || '');
    if (!rec.exam || !rec.exam.trim() || rec.exam.trim().length > EXAM_FIELD_LIMITS.exam) {
      errors[`exam_${index}_exam`] = 'Enter an exam name (up to 40 characters).';
    } else if (seen.has(key)) {
      errors[`exam_${index}_exam`] = `${label} is already added in your Exam Passport.`;
    } else {
      seen.add(key);
    }

    if (rec.paper && rec.paper.trim().length > EXAM_FIELD_LIMITS.paper) {
      errors[`exam_${index}_paper`] = `${label}: Paper / subject must be 80 characters or fewer.`;
    }
    if (rec.score && rec.score.trim().length > EXAM_FIELD_LIMITS.score) {
      errors[`exam_${index}_score`] = `${label}: Score must be 60 characters or fewer.`;
    }
    if (rec.year && rec.year.trim()) {
      if (!YEAR_REGEX.test(rec.year.trim())) {
        errors[`exam_${index}_year`] = `${label}: Enter a valid 4-digit exam year (1990–2039).`;
      }
    }
    if (rec.validity && rec.validity.trim().length > EXAM_FIELD_LIMITS.validity) {
      errors[`exam_${index}_validity`] = `${label}: Validity note must be 60 characters or fewer.`;
    }
  });

  return errors;
}

export function mergeExamQualifications(
  accountRecords?: ExamQualificationRecord[] | null,
  guestRecords?: ExamQualificationRecord[] | null,
  mergedExamNames?: string[]
): ExamQualificationRecord[] {
  const byKey = new Map<string, ExamQualificationRecord>();

  for (const rec of sanitizeExamQualifications(guestRecords)) {
    byKey.set(examKey(rec.exam), rec);
  }

  for (const rec of sanitizeExamQualifications(accountRecords)) {
    const key = examKey(rec.exam);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, rec);
    } else {
      byKey.set(key, {
        exam: rec.exam,
        ...(rec.score || existing.score ? { score: rec.score ?? existing.score } : {}),
        ...(rec.paper || existing.paper ? { paper: rec.paper ?? existing.paper } : {}),
        ...(rec.month ? {month:rec.month} :
          existing.month && (!rec.year || existing.year===rec.year) ? {month:existing.month} : {}),
        ...(rec.year || existing.year ? { year: rec.year ?? existing.year } : {}),
        ...(rec.validity || existing.validity
          ? { validity: rec.validity ?? existing.validity }
          : {}),
      });
    }
  }

  for (const name of mergedExamNames || []) {
    const cleaned = cleanOptionalField(name, EXAM_FIELD_LIMITS.exam);
    if (!cleaned) continue;
    const key = examKey(cleaned);
    if (!byKey.has(key) && byKey.size < EXAM_PASSPORT_MAX_RECORDS) {
      byKey.set(key, { exam: cleaned });
    }
  }

  return Array.from(byKey.values()).slice(0, EXAM_PASSPORT_MAX_RECORDS);
}

/**
 * Merges published authoritative examination definitions into the Exam Passport preset list
 * while preserving canonical presets and keeping TCS iON NQT separate from direct TCS NQT.
 */
export function mergeExamPresetsWithDefinitions(
  additionalPresets?: readonly ExamPresetMeta[] | null
): ExamPresetMeta[] {
  const byKey = new Map<string, ExamPresetMeta>();
  for (const preset of EXAM_PASSPORT_PRESETS) {
    byKey.set(examKey(preset.exam), preset);
  }
  for (const extra of additionalPresets || []) {
    if (!extra || !extra.exam || !extra.exam.trim()) continue;
    byKey.set(examKey(extra.exam), extra);
  }
  return Array.from(byKey.values());
}

export function resolveExamPresetMeta(
  examName: string,
  presets: readonly ExamPresetMeta[] = EXAM_PASSPORT_PRESETS
): ExamPresetMeta {
  const key = examKey(examName);
  const matched = presets.find((p) => examKey(p.exam) === key);
  if (matched) return matched;
  return getExamPresetMeta(examName);
}

