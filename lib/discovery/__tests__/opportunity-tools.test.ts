import { describe, expect, test } from 'bun:test';
import {
  DISCOVERY_COLLECTIONS,
  buildComparisonMatrix,
  collectionRecords,
  comparisonRows,
  findSuggestedMonth,
  formatIstCalendarLabel,
  groupEventsByDate,
  parseSelectionStages,
  publicCalendarEvents,
} from '../opportunity-tools';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const now = new Date('2026-12-12T08:00:00Z');

const record: OpportunityRecord = {
  id: 'tools-test',
  title: 'Government Software Engineer',
  organization: 'Test institution',
  category: 'Government',
  classification: 'Software',
  summary: 'Test fixture only',
  location: 'India',
  workMode: 'On-site',
  compensation: 'Not specified',
  compensationType: 'Salary',
  deadline: '2026-12-30',
  deadlineType: 'Officially announced',
  eligibleStages: ['Recent Graduate'],
  eligibleDegrees: ['B.Tech'],
  eligibleBatches: [2026],
  maxExperienceMonths: 12,
  requiredSkills: [],
  requiredExam: 'None',
  officialUrl: 'https://example.org/notice',
  sourceType: 'Official source',
  sourceName: 'Test notice',
  lastChecked: '2026-12-12',
  lastVerifiedAt: '2026-12-12T00:00:00Z',
  verificationStatus: 'officially_verified',
  status: 'published',
  createdBy: '',
};

const secondRecord: OpportunityRecord = {
  ...record,
  id: 'tools-test-2',
  slug: 'tools-test-2',
  title: 'National Research Fellowship',
  organization: 'National Science Institute',
  category: 'Fellowships',
  classification: 'Research',
  workMode: 'Hybrid',
  location: 'Bengaluru',
  compensation: 'INR 37,000 / month',
  applicationFee: 'INR 500',
  deadline: '2027-01-15',
  selectionProcess: 'Online Screening -> Technical Interview -> Final Offer',
  requiredDocuments: ['Resume', 'Academic Transcripts'],
};

describe('public opportunity tools', () => {
  test('only official dated events appear; no inferred exam date', () => {
    expect(publicCalendarEvents([record], now).map((e) => e.kind)).toEqual(['deadline']);
    expect(
      publicCalendarEvents([{ ...record, deadlineType: 'Historically estimated' }], now)
    ).toEqual([]);
    expect(publicCalendarEvents([{ ...record, isDemoData: true }], now)).toEqual([]);
    expect(
      publicCalendarEvents(
        [{ ...record, assessmentDate: '2026-12-29', requiredExam: 'GATE' }],
        now
      ).some((e) => e.kind === 'assessment')
    ).toBe(true);
    expect(
      publicCalendarEvents([{ ...record, requiredExam: 'GATE' }], now).some(
        (e) => e.kind === 'assessment'
      )
    ).toBe(false);
  });

  test('calendar timeline grouping, IST labels, and suggested month jump work deterministically', () => {
    const events = publicCalendarEvents(
      [
        { ...record, assessmentDate: '2026-12-29' },
        secondRecord,
      ],
      now
    );
    const grouped = groupEventsByDate(events);
    expect(grouped.length).toBe(3);
    expect(formatIstCalendarLabel('2026-12-30')).toContain('2026');
    expect(findSuggestedMonth(events, '2027-01')).toBe('2027-01');
  });

  test('collections require explicit matching evidence and carry editorial metadata', () => {
    expect(collectionRecords([record], 'gov-it', now).length).toBe(1);
    expect(collectionRecords([record], 'first-year', now)).toEqual([]);
    expect(collectionRecords([{ ...record, isDemoData: true }], 'gov-it', now)).toEqual([]);
    expect(DISCOVERY_COLLECTIONS.every((c) => c.category && c.artwork && c.pathwayHref)).toBe(true);
  });

  test('comparison does not infer fees or documents and computes differences accurately', () => {
    expect(comparisonRows([record]).find((row) => row[0] === 'Application fee')).toEqual([
      'Application fee',
      'Not specified',
    ]);
    expect(
      comparisonRows([{ ...record, applicationFee: 'INR 500' }]).find(
        (row) => row[0] === 'Application fee'
      )
    ).toEqual(['Application fee', 'INR 500']);

    const matrix = buildComparisonMatrix([record, secondRecord]);
    const feeRow = matrix.find((r) => r.id === 'fee');
    expect(feeRow?.values).toEqual(['Not specified', 'INR 500']);
    expect(feeRow?.hasDifference).toBe(true);

    const degreeRow = matrix.find((r) => r.id === 'degrees');
    expect(degreeRow?.hasDifference).toBe(false);

    const selectionRow = matrix.find((r) => r.id === 'selection');
    expect(selectionRow?.stagesList?.[1]).toEqual([
      'Online Screening',
      'Technical Interview',
      'Final Offer',
    ]);
    expect(parseSelectionStages('Not specified')).toEqual([]);
  });
});
