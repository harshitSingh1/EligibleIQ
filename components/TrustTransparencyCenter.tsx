'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  Flag,
  HelpCircle,
  ShieldCheck,
} from 'lucide-react';
import { REPORT_REASONS, type OpportunityRecord } from '@/lib/opportunities-data';
import { getVerificationStatusLabel } from '@/lib/admin/opportunity-studio';
import styles from './TrustTransparencyCenter.module.css';

export interface PublicTrustIndicators {
  computedAtIso: string;
  computedAtLabel: string;
  livePublishedCount: number;
  officiallyVerifiedCount: number;
  verifiedThirdPartyCount: number;
  verifiedWithin30DaysCount: number;
  announcedOrExtendedDeadlineCount: number;
  rollingDeadlineCount: number;
}

export interface PublicSanitizedExample {
  id: string;
  slug?: string;
  title: string;
  organization: string;
  sourceName: string;
  sourceType: OpportunityRecord['sourceType'];
  verificationStatusLabel: string;
  lastVerifiedLabel: string;
  deadline: string;
  deadlineType: OpportunityRecord['deadlineType'];
  compensation: string;
  applicationFee?: string;
  assessmentDate?: string;
  eligibilitySummary: string;
  officialDomain: string;
}

interface VerificationStage {
  id: string;
  num: string;
  zone: string;
  title: string;
  shortDesc: string;
  detail: string;
  whatHappens: string;
  boundary: string;
}

const VERIFICATION_STAGES: VerificationStage[] = [
  {
    id: 'source-discovery',
    num: '01',
    zone: 'Private source registry',
    title: 'Approved source discovery',
    shortDesc: 'Registered official domains, feeds, and permitted crawls only.',
    detail:
      'EligibleIQ only fetches from sources recorded in the source registry with explicit domain allowances, path constraints, acquisition method rules (official APIs, authorized partner feeds, permitted RSS/Atom feeds, permitted public crawling, or verified organizer portals), and active source health.',
    whatHappens:
      'Unapproved domains, disabled connectors, and private network addresses are rejected before any content is fetched.',
    boundary:
      'A source appearing in the registry enables structured monitoring, not automatic publication of every item it emits.',
  },
  {
    id: 'extraction',
    num: '02',
    zone: 'Private staging intake',
    title: 'Opportunity information extraction',
    shortDesc: 'Structured fields captured alongside source excerpts.',
    detail:
      'Candidate titles, descriptions, official links, opening dates, deadlines, assessment dates, fees, compensation notes, and eligibility rules are captured together with source field excerpts inside private raw and staging records.',
    whatHappens:
      'Missing or ambiguous attributes remain explicitly unconfirmed rather than being filled with guessed defaults.',
    boundary:
      'Automated extraction never sets an official verification status and never writes directly to the public student catalogue.',
  },
  {
    id: 'normalization',
    num: '03',
    zone: 'Private staging intake',
    title: 'Normalization and duplicate detection',
    shortDesc: 'Indian academic terms aligned and existing cycles compared.',
    detail:
      'Dates, compensation disclosures, degree labels, academic stages, and canonical URLs are normalized, then checked across URL matching, provider identifiers, and multi-signal title and organization comparisons.',
    whatHappens:
      'Unchanged records are skipped cleanly, recurring annual programs are separated into distinct cycles, and overlaps across sources are flagged for duplicate review.',
    boundary:
      'Duplicate candidates wait for human resolution so students do not encounter conflicting deadlines for the same opening.',
  },
  {
    id: 'safety-checks',
    num: '04',
    zone: 'Automated validation gate',
    title: 'Evidence and safety checks',
    shortDesc: 'URL safety, redirect checks, and schema validation.',
    detail:
      'Every official URL, application link, and canonical URL must pass public http(s) safety checks blocking unsafe schemes, credentials in URLs, private/loopback hosts, and suspicious redirect hops. Malformed records are quarantined privately.',
    whatHappens:
      'If a notice lacks a safe public URL, required text fields, or valid calendar formatting, it cannot enter public discovery.',
    boundary:
      'Passing technical URL and schema checks only proves technical validity; it does not establish organizer legitimacy on its own.',
  },
  {
    id: 'moderation',
    num: '05',
    zone: 'Human review gate',
    title: 'Mandatory moderation where applicable',
    shortDesc: 'Independent moderator inspection and self-approval block.',
    detail:
      'Community submissions, first-time records, quarantined edits, duplicate conflicts, and material changes route into a private moderation queue where authorized reviewers inspect extracted evidence against primary source links.',
    whatHappens:
      'Server-side self-approval controls prevent any submitter from approving and publishing their own pending submission.',
    boundary:
      'Reviews record supporting evidence, verification method, and explicit moderator notes privately without exposing reviewer identities.',
  },
  {
    id: 'publication',
    num: '06',
    zone: 'Public catalogue gate',
    title: 'Verified publication',
    shortDesc: 'Allowlisted public fields synced only when gates pass.',
    detail:
      'Only records carrying an approved published state, an explicit verified classification, a valid verification timestamp, and recorded verification evidence sync to the public discovery catalogue.',
    whatHappens:
      'A strict public field allowlist strips internal audit logs, connector metadata, reviewer notes, and submitter identities before publication.',
    boundary:
      'Drafts, pending reviews, quarantined items, expired notices, and rejected records remain excluded from public search.',
  },
  {
    id: 'freshness',
    num: '07',
    zone: 'Continuous monitoring',
    title: 'Freshness monitoring and material-change review',
    shortDesc: 'Detects link failures, stale verification, and date or fee shifts.',
    detail:
      'Scheduled monitoring re-checks published source links and compares content hashes against recorded fields. Broken links, stale verification windows, or changes to deadlines, compensation, eligibility, or application URLs raise review flags.',
    whatHappens:
      'Material changes are held as private review proposals rather than silently overwriting verified student-facing details.',
    boundary:
      'Because organizers can revise external portals between scheduled checks, students should always confirm final terms on the official notice.',
  },
];

type CanonicalStatusKey =
  | 'officially_verified'
  | 'verified_third_party'
  | 'needs_review'
  | 'community_unverified'
  | 'rejected';

interface VerificationStatusGuideItem {
  key: CanonicalStatusKey;
  label: string;
  visibility: string;
  establishes: string;
  doesNotEstablish: string;
  studentCheck: string;
}

const VERIFICATION_STATUS_GUIDE: VerificationStatusGuideItem[] = [
  {
    key: 'officially_verified',
    label: getVerificationStatusLabel('officially_verified'),
    visibility: 'Eligible for public discovery',
    establishes:
      'Recorded checks matched primary official evidence (such as the organizer portal, ministry notice, or university announcement) with a verification timestamp and recorded evidence method.',
    doesNotEstablish:
      'Does not guarantee selection, seat availability, or that the organizer has not updated terms on its own portal after the timestamp shown.',
    studentCheck:
      'Open the official source link directly, confirm domain authenticity, and check final eligibility clauses, fees, and documents before applying.',
  },
  {
    key: 'verified_third_party',
    label: getVerificationStatusLabel('verified_third_party'),
    visibility: 'Eligible for public discovery',
    establishes:
      'Recorded checks matched an authorized partner or trusted third-party source rather than a direct primary page hosted by the ultimate employer or institution.',
    doesNotEstablish:
      'Does not establish direct official sponsorship by the named organization, nor guarantee that a third-party listing updates immediately when the host portal closes.',
    studentCheck:
      'Look for the organizer primary notice on its official website before submitting sensitive identity documents or application fees.',
  },
  {
    key: 'needs_review',
    label: getVerificationStatusLabel('needs_review'),
    visibility: 'Held from public discovery',
    establishes:
      'Verification evidence is incomplete, a verification timestamp is missing or stale, a source link needs re-checking, or a material change is awaiting moderator review.',
    doesNotEstablish:
      'Neither an endorsement nor an accusation of wrongdoing; it simply means current recorded evidence does not meet publication requirements.',
    studentCheck:
      'Do not rely on unverified or pending entries. Wait for verification or consult the official organizer website directly.',
  },
  {
    key: 'community_unverified',
    label: getVerificationStatusLabel('community_unverified'),
    visibility: 'Private moderation queue only',
    establishes:
      'The record entered through a verified user or external submission pathway and is isolated in the private review queue awaiting source verification.',
    doesNotEstablish:
      'A working link, a valid submitter email address, or an organization profile verification alone never establishes that an individual opportunity is legitimate.',
    studentCheck:
      'Treat unverified submissions cautiously and verify independently through primary institutional channels.',
  },
  {
    key: 'rejected',
    label: getVerificationStatusLabel('rejected'),
    visibility: 'Excluded from public discovery',
    establishes:
      'A moderator rejected the listing due to missing proof, misleading wording, invalid or unsafe URLs, duplicate conflict, or policy violation.',
    doesNotEstablish:
      'Rejection of an individual submission does not necessarily mean the named organization itself is illegitimate if a third party submitted bad data.',
    studentCheck:
      'Rely only on active published records that display verified status and current official source details.',
  },
];

const EVIDENCE_FIELDS = [
  {
    title: 'Official source link & application URL',
    detail:
      'Check the domain name in your browser bar (such as .gov.in, .ac.in, or the official organization domain). EligibleIQ separates the official reference URL from the direct application form link when they differ.',
  },
  {
    title: 'Source name & source type',
    detail:
      'Shows whether the record originates from an Official source, Authorized partner source, Trusted third-party source, or verified Community submission, so you always know how direct the evidence is.',
  },
  {
    title: 'Last checked & last verified timestamps',
    detail:
      'Last checked records the latest link or content inspection; Last verified records when verification evidence was approved. Older timestamps mean you should verify live status on the source portal.',
  },
  {
    title: 'Deadlines, opening & assessment dates',
    detail:
      'Closing dates are paired with a deadline type so fixed official cutoffs, extended dates, rolling intake, and historical estimates are never blurred together.',
  },
  {
    title: 'Application fees & compensation',
    detail:
      'Stated fees and stipends or grants reflect documented notice text. Missing fee text is never treated as guaranteed free entry unless stated, and unofficial intermediaries requesting fees are warning signs.',
  },
  {
    title: 'Eligibility & ambiguous notes',
    detail:
      'Structured degree, batch, stage, branch, and CGPA thresholds sit alongside explicit ambiguous eligibility notes when an official notice leaves edge cases open to organizer discretion.',
  },
];

const DEADLINE_TYPES = [
  {
    type: 'Officially announced',
    code: 'Confirmed cutoff',
    description:
      'A specific opening or closing calendar date published directly in an official organizer notice.',
  },
  {
    type: 'Extended',
    code: 'Revised cutoff',
    description:
      'An official notice extended the closing window beyond the originally published deadline.',
  },
  {
    type: 'Rolling applications',
    code: 'Continuous review',
    description:
      'Applications are evaluated on a rolling basis until seats or cohorts fill. Early submission reduces risk of sudden closure.',
  },
  {
    type: 'Historically estimated',
    code: 'Preparation guide',
    description:
      'Projected timeframe inferred from past annual editions so students can prepare ahead. Never treat an estimate as a confirmed open deadline.',
  },
  {
    type: 'Closed',
    code: 'No longer open',
    description:
      'An official closure notice was recorded or the confirmed deadline has passed. Kept transparent so students do not apply to closed cycles.',
  },
];

const ILLUSTRATIVE_ANATOMY: PublicSanitizedExample = {
  id: 'illustrative-schema-example',
  title: 'National Research & Technical Fellowship (Schema Anatomy Example)',
  organization: 'Public Research Organization (Illustrative Example)',
  sourceName: 'Official Research Portal (Example Format)',
  sourceType: 'Official source',
  verificationStatusLabel: 'Officially verified (Example label)',
  lastVerifiedLabel: 'Recorded ISO timestamp when verified',
  deadline: 'YYYY-MM-DD (or Rolling)',
  deadlineType: 'Officially announced',
  compensation: 'Documented stipend or grant text (never invented)',
  applicationFee: 'Recorded fee disclosure if stated by organizer',
  assessmentDate: 'YYYY-MM-DD (only when announced)',
  eligibilitySummary:
    'Explicit degrees, graduation batches, stages, and ambiguous eligibility notes separated clearly.',
  officialDomain: 'official-organizer-domain.example',
};

export default function TrustTransparencyCenter({
  publicIndicators,
  sanitizedExample,
}: {
  publicIndicators: PublicTrustIndicators | null;
  sanitizedExample: PublicSanitizedExample | null;
}) {
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [activeStatusKey, setActiveStatusKey] =
    useState<CanonicalStatusKey>('officially_verified');
  const stageTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const statusTabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleStageKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % VERIFICATION_STAGES.length;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + VERIFICATION_STAGES.length) % VERIFICATION_STAGES.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = VERIFICATION_STAGES.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveStageIdx(nextIdx);
      stageTabRefs.current[nextIdx]?.focus();
    }
  };

  const handleStatusKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % VERIFICATION_STATUS_GUIDE.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx =
        (idx - 1 + VERIFICATION_STATUS_GUIDE.length) %
        VERIFICATION_STATUS_GUIDE.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = VERIFICATION_STATUS_GUIDE.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveStatusKey(VERIFICATION_STATUS_GUIDE[nextIdx].key);
      statusTabRefs.current[nextIdx]?.focus();
    }
  };

  const currentStage = VERIFICATION_STAGES[activeStageIdx] ?? VERIFICATION_STAGES[0];
  const currentStatus =
    VERIFICATION_STATUS_GUIDE.find((item) => item.key === activeStatusKey) ??
    VERIFICATION_STATUS_GUIDE[0];

  const exampleToShow = sanitizedExample ?? ILLUSTRATIVE_ANATOMY;
  const isLiveExample = sanitizedExample !== null;

  return (
    <div className={styles.trustRoot}>
      <section
        id="verification-journey"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="journey-title"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>01 / Visual verification journey</span>
            <h2 id="journey-title" className={styles.sectionTitle}>
              From approved source to <em>verified publication.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Every opportunity passes through governed collection, safety checks, normalization, and verification gates before reaching public discovery.
          </p>
        </div>

        <div className={styles.boundaryCallout}>
          <span className={styles.boundaryIcon} aria-hidden="true">
            <ShieldCheck size={20} />
          </span>
          <div>
            <strong>Automated discovery is never official verification</strong>
            <p>
              Automated ingestion discovers, extracts, deduplicates, and stages candidate records strictly inside private moderation queues. No automated crawl or community submission publishes directly to students without passing evidence and publication checks.
            </p>
          </div>
        </div>

        <div className={styles.journeyGrid}>
          <div className={styles.pipelineList} role="tablist" aria-label="Verification workflow stages" aria-orientation="vertical">
            {VERIFICATION_STAGES.map((stage, idx) => {
              const isActive = idx === activeStageIdx;
              return (
                <button
                  key={stage.id}
                  ref={(node) => {
                    stageTabRefs.current[idx] = node;
                  }}
                  id={`trust-stage-tab-${stage.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`trust-stage-panel-${stage.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveStageIdx(idx)}
                  onKeyDown={(e) => handleStageKeyDown(e, idx)}
                  className={
                    isActive
                      ? `${styles.pipelineBtn} ${styles.pipelineBtnActive}`
                      : styles.pipelineBtn
                  }
                >
                  <span className={styles.pipelineNum}>{stage.num}</span>
                  <span>
                    <span className={styles.pipelineBtnTitle}>{stage.title}</span>
                    <span className={styles.pipelineBtnSub}>{stage.shortDesc}</span>
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <aside
            id={`trust-stage-panel-${currentStage.id}`}
            aria-labelledby={`trust-stage-tab-${currentStage.id}`}
            className={styles.pipelineSpotlight}
            role="tabpanel"
            aria-live="polite"
          >
            <div className={styles.spotlightHead}>
              <span className={styles.spotlightZone}>
                Step {currentStage.num}: {currentStage.zone}
              </span>
            </div>

            <div>
              <h3>{currentStage.title}</h3>
              <p className={styles.spotlightBody}>{currentStage.detail}</p>
            </div>

            <div className={styles.spotlightDetailBox}>
              <span>What happens at this stage</span>
              <p>{currentStage.whatHappens}</p>
            </div>

            <div className={styles.spotlightDetailBox}>
              <span>Strict boundary</span>
              <p>{currentStage.boundary}</p>
            </div>
          </aside>
        </div>
      </section>

      <section
        id="verification-statuses"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="statuses-title"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>02 / Verification status guide</span>
            <h2 id="statuses-title" className={styles.sectionTitle}>
              What each verification status <em>actually establishes.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Select any canonical platform status to inspect its exact evidentiary meaning, limits, and independent student checks.
          </p>
        </div>

        <div className={styles.statusSelectorGrid} role="tablist" aria-label="Canonical verification statuses">
          {VERIFICATION_STATUS_GUIDE.map((item, idx) => {
            const isSelected = item.key === activeStatusKey;
            return (
              <button
                key={item.key}
                ref={(node) => {
                  statusTabRefs.current[idx] = node;
                }}
                id={`trust-status-tab-${item.key}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`trust-status-panel-${item.key}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveStatusKey(item.key)}
                onKeyDown={(e) => handleStatusKeyDown(e, idx)}
                className={
                  isSelected
                    ? `${styles.statusTabBtn} ${styles.statusTabBtnActive}`
                    : styles.statusTabBtn
                }
              >
                <span className={styles.statusCode}>{item.key}</span>
                <strong>{item.label}</strong>
                <span className={styles.statusVisibility}>{item.visibility}</span>
              </button>
            );
          })}
        </div>

        <div
          id={`trust-status-panel-${currentStatus.key}`}
          aria-labelledby={`trust-status-tab-${currentStatus.key}`}
          className={styles.statusInspector}
          role="tabpanel"
          aria-live="polite"
        >
          <div className={styles.statusInspectorHead}>
            <h3>{currentStatus.label}</h3>
            <span className={styles.statusInspectorCode}>
              {currentStatus.key} ({currentStatus.visibility})
            </span>
          </div>

          <div className={styles.statusThreeCol}>
            <div className={styles.statusColumn}>
              <span>What this establishes</span>
              <p>{currentStatus.establishes}</p>
            </div>
            <div className={styles.statusColumn}>
              <span>What it does not establish</span>
              <p>{currentStatus.doesNotEstablish}</p>
            </div>
            <div className={styles.statusColumn}>
              <span>Independent check</span>
              <p>{currentStatus.studentCheck}</p>
            </div>
          </div>
        </div>

        <div className={styles.boundaryCallout}>
          <span className={styles.boundaryIcon} aria-hidden="true">
            <AlertTriangle size={20} />
          </span>
          <div>
            <strong>Why single signals never equal verification</strong>
            <p>
              A reachable website URL, a verified user email address, or even verification of an organization profile does not automatically guarantee the legitimacy or accuracy of every individual opportunity listing. Always inspect the primary organizer notice and never pay unofficial intermediaries or share passwords and OTPs.
            </p>
          </div>
        </div>
      </section>

      <section
        id="evidence-guide"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="evidence-title"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>03 / Opportunity evidence guide</span>
            <h2 id="evidence-title" className={styles.sectionTitle}>
              How to read an opportunity <em>before you apply.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Every public listing follows an allowlisted evidence schema separating verified organizer details from internal review notes.
          </p>
        </div>

        <div className={styles.evidenceSplit}>
          <div className={styles.evidenceFieldList}>
            {EVIDENCE_FIELDS.map((field) => (
              <article key={field.title} className={styles.evidenceFieldItem}>
                <h3>{field.title}</h3>
                <p>{field.detail}</p>
              </article>
            ))}
          </div>

          <aside className={styles.sampleCard} aria-label="Sanitized opportunity evidence example">
            <div className={styles.sampleLabelRow}>
              <span className={styles.sampleTag}>
                {isLiveExample
                  ? 'Live sanitized published record'
                  : 'Illustrative schema anatomy example'}
              </span>
              <span className={styles.sampleKind}>
                {isLiveExample ? 'Public allowlisted fields' : 'Not a live open listing'}
              </span>
            </div>

            <div>
              <h3>{exampleToShow.title}</h3>
              <p className={styles.sampleOrg}>{exampleToShow.organization}</p>
            </div>

            <div className={styles.sampleKvGrid}>
              <div className={styles.sampleKv}>
                <span>Source &amp; type</span>
                <strong>
                  {exampleToShow.sourceName} ({exampleToShow.sourceType})
                </strong>
              </div>
              <div className={styles.sampleKv}>
                <span>Verification status</span>
                <strong>{exampleToShow.verificationStatusLabel}</strong>
              </div>
              <div className={styles.sampleKv}>
                <span>Last verified</span>
                <strong>{exampleToShow.lastVerifiedLabel}</strong>
              </div>
              <div className={styles.sampleKv}>
                <span>Deadline &amp; type</span>
                <strong>
                  {exampleToShow.deadline} ({exampleToShow.deadlineType})
                </strong>
              </div>
              <div className={styles.sampleKv}>
                <span>Compensation</span>
                <strong>{exampleToShow.compensation}</strong>
              </div>
              <div className={styles.sampleKv}>
                <span>Application fee</span>
                <strong>{exampleToShow.applicationFee || 'Not specified in notice'}</strong>
              </div>
              <div className={styles.sampleKv}>
                <span>Official host domain</span>
                <strong>{exampleToShow.officialDomain}</strong>
              </div>
              <div className={styles.sampleKv}>
                <span>Assessment date</span>
                <strong>{exampleToShow.assessmentDate || 'Not separately announced'}</strong>
              </div>
            </div>

            <div className={styles.spotlightDetailBox}>
              <span>Eligibility interpretation</span>
              <p>{exampleToShow.eligibilitySummary}</p>
            </div>

            {isLiveExample ? (
              <div>
                <Link
                  href={`/opportunities/${encodeURIComponent(exampleToShow.slug || exampleToShow.id)}`}
                  className={styles.secondaryBtn}
                >
                  Inspect public listing page
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
              </div>
            ) : null}
          </aside>
        </div>
      </section>

      <section
        id="date-program-transparency"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="dates-title"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>04 / Date and program transparency</span>
            <h2 id="dates-title" className={styles.sectionTitle}>
              Clear timelines without <em>guessed deadlines.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            EligibleIQ classifies every recorded date explicitly and separates recurring preparation programs from active recruitment claims.
          </p>
        </div>

        <div className={styles.dateGrid}>
          {DEADLINE_TYPES.map((item) => (
            <article key={item.type} className={styles.dateCard}>
              <span className={styles.dateTag}>{item.code}</span>
              <h3>{item.type}</h3>
              <p>{item.description}</p>
            </article>
          ))}
        </div>

        <div className={styles.recurringNote}>
          <div>
            <h3>Why recurring programs remain visible when cycles are closed</h3>
            <p>
              Major fellowships, open-source cohorts, and national challenges open for short registration windows after months of preparation. Keeping guides visible in the <Link href="/programs">Program Library</Link> lets students prepare early while explicitly disclosing whether an active cycle is open or unconfirmed.
            </p>
          </div>
          <Link href="/programs" className={styles.secondaryBtn}>
            Explore program library
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>

        <div className={styles.distinctionGrid}>
          <article className={styles.distinctionCard}>
            <span className={styles.distinctionLabel}>Exam vs. company hiring</span>
            <h3>TCS iON NQT is separate from direct TCS recruitment</h3>
            <p>
              TCS iON NQT is an independent assessment scorecard used across participating employers. Holding a TCS iON NQT score does not constitute direct TCS employment or a guaranteed TCS company offer; direct TCS hiring drives operate through their own official recruitment notices.
            </p>
          </article>

          <article className={styles.distinctionCard}>
            <span className={styles.distinctionLabel}>Program vs. employment</span>
            <h3>Google Summer of Code (GSoC) is not Google employment</h3>
            <p>
              GSoC is a global mentored open-source contributor program pairing participants with independent open-source organizations. Acceptance is neither a Google corporate internship nor Google employment.
            </p>
          </article>

          <article className={styles.distinctionCard}>
            <span className={styles.distinctionLabel}>Eligibility vs. outcome</span>
            <h3>Exam qualification never guarantees selection</h3>
            <p>
              Qualifying scores in examinations such as GATE, TCS NQT, or UGC/CSIR NET establish eligibility for mapped fellowships, interviews, or recruitment tracks. Shortlisting, interview performance, and final selection rest solely with the official host institution.
            </p>
          </article>
        </div>
      </section>

      <section
        id="public-indicators"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="indicators-title"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>05 / Public trust indicators</span>
            <h2 id="indicators-title" className={styles.sectionTitle}>
              Verifiable public catalogue <em>coverage snapshot.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Aggregate figures below reflect only live, strictly allowlisted public records, omitting private moderation queues, audit records, and internal source configurations.
          </p>
        </div>

        {publicIndicators ? (
          <>
            <div className={styles.metricsGrid}>
              <article className={styles.metricCard}>
                <span className={styles.metricLabel}>Public denominator</span>
                <div className={styles.metricValue}>
                  {publicIndicators.livePublishedCount}
                </div>
                <p className={styles.metricMeta}>
                  Live published opportunities currently passing public safety and evidence gates.
                </p>
              </article>

              <article className={styles.metricCard}>
                <span className={styles.metricLabel}>Officially verified</span>
                <div className={styles.metricValue}>
                  {publicIndicators.officiallyVerifiedCount}
                </div>
                <p className={styles.metricMeta}>
                  Verified against primary official organizer evidence out of{' '}
                  {publicIndicators.livePublishedCount} live records.
                </p>
              </article>

              <article className={styles.metricCard}>
                <span className={styles.metricLabel}>Verified third-party</span>
                <div className={styles.metricValue}>
                  {publicIndicators.verifiedThirdPartyCount}
                </div>
                <p className={styles.metricMeta}>
                  Verified against trusted partner or secondary sources, distinct from official host confirmation.
                </p>
              </article>

              <article className={styles.metricCard}>
                <span className={styles.metricLabel}>Fresh within 30 days</span>
                <div className={styles.metricValue}>
                  {publicIndicators.verifiedWithin30DaysCount}
                </div>
                <p className={styles.metricMeta}>
                  Live records with a recorded verification timestamp inside the last 30 days.
                </p>
              </article>
            </div>

            <div className={styles.disclosureBox}>
              <strong>Snapshot disclosure ({publicIndicators.computedAtLabel}):</strong>{' '}
              Denominator includes all {publicIndicators.livePublishedCount} live published public records
              ({publicIndicators.announcedOrExtendedDeadlineCount} with officially announced or extended deadlines,{' '}
              {publicIndicators.rollingDeadlineCount} with rolling applications). Drafts, unverified submissions, pending reviews, quarantined items, expired listings, and records beyond bounded public scan limits are excluded. Private connector health, audit logs, and moderation queues are never exposed publicly.
            </div>
          </>
        ) : (
          <div className={styles.disclosureBox}>
            <strong>Aggregate indicators omitted:</strong> Authoritative live catalogue counts are temporarily unavailable or zero published records are present in this snapshot. EligibleIQ omits quantitative trust indicators rather than displaying invented numbers or misleading zeros.
          </div>
        )}
      </section>

      <section
        id="reporting"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="reporting-title"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>06 / Student reporting and corrections</span>
            <h2 id="reporting-title" className={styles.sectionTitle}>
              Spot something wrong? <em>Flag it for review.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Community error flags help keep deadlines, official URLs, compensation text, and eligibility rules accurate across the catalogue.
          </p>
        </div>

        <div className={styles.reportingSplit}>
          <div className={styles.reportPanel}>
            <div>
              <span className={styles.eyebrow}>Supported report categories</span>
              <ul className={styles.reportReasonList}>
                {REPORT_REASONS.map((reason) => (
                  <li key={reason}>
                    <Check size={16} aria-hidden="true" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={styles.disclosureBox}>
              <strong>How reports are handled:</strong> Submitted flags enter the moderation review queue alongside primary source checks. Submitting a report does not trigger automatic listing removal and does not promise a fixed response timeframe.
            </div>
          </div>

          <div className={styles.reportDarkPanel}>
            <div>
              <h3>How to submit a verification report</h3>
              <p>
                Open any listing in Opportunity Radar, scroll to the verification and source footer inside the opportunity detail drawer, and choose Report Opportunity Issue with your verified account. For suspicious impersonation or general questions, reach out through Help &amp; Contact.
              </p>
            </div>

            <div className={styles.reportDarkActions}>
              <Link href="/?tab=discover" className={styles.inverseAction}>
                <Flag size={16} aria-hidden="true" />
                Open Opportunity Radar
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
              <Link href="/help" className={styles.ghostAction}>
                <HelpCircle size={16} aria-hidden="true" />
                Help &amp; contact
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
