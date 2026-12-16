'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Ticket,
} from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { auth } from '@/lib/firebase';

const AuthenticationModal = dynamic(() => import('./AuthenticationModal'), {
  ssr: false,
});
import {
  SUPPORT_CATEGORIES,
  type RequesterSupportTicketView,
  type SupportCategory,
  type SupportEmailDispatchOutcome,
} from '@/lib/support/support-ticket-types';
import styles from './HelpCenterExperience.module.css';
import ExperienceState, { sanitizeUserFacingError } from './ExperienceState';

interface HelpRouteAction {
  href: string;
  label: string;
}

interface HelpFaqItem {
  id: string;
  topicId: HelpTopicId;
  topicLabel: string;
  question: string;
  answer: string;
  keywords: string[];
  routes: HelpRouteAction[];
}

type HelpTopicId =
  | 'getting_started'
  | 'discovery_search'
  | 'passport_matches'
  | 'exams_qualifications'
  | 'applications_tracker'
  | 'calendar_notifications'
  | 'account_privacy'
  | 'reporting_verification'
  | 'organizations_publishing';

interface HelpTopicDef {
  id: HelpTopicId;
  title: string;
  summary: string;
}

const HELP_TOPICS: readonly HelpTopicDef[] = [
  {
    id: 'getting_started',
    title: 'Getting started',
    summary: 'How EligibleIQ works for early-career students',
  },
  {
    id: 'discovery_search',
    title: 'Opportunity discovery & search',
    summary: 'Filtering verified fellowships, internships, and grants',
  },
  {
    id: 'passport_matches',
    title: 'Eligibility Passport & matches',
    summary: 'Academic stage, degree, and personalized fit',
  },
  {
    id: 'exams_qualifications',
    title: 'Examination qualifications',
    summary: 'Score profiles, exam mapping, and pathways',
  },
  {
    id: 'applications_tracker',
    title: 'Applications, saves & tracker',
    summary: 'Tracking saved listings without submitting',
  },
  {
    id: 'calendar_notifications',
    title: 'Calendar & notifications',
    summary: 'Deadline schedules and reminder preferences',
  },
  {
    id: 'account_privacy',
    title: 'Account access, privacy & deletion',
    summary: 'Data export, session access, and account removal',
  },
  {
    id: 'reporting_verification',
    title: 'Reporting & verification',
    summary: 'Flagging bad deadlines and understanding labels',
  },
  {
    id: 'organizations_publishing',
    title: 'Organization registration & publishing',
    summary: 'Verification review for host institutions',
  },
];

const HELP_FAQS: readonly HelpFaqItem[] = [
  {
    id: 'faq-start-1',
    topicId: 'getting_started',
    topicLabel: 'Getting started',
    question: 'Do I need an account just to browse public opportunities?',
    answer:
      'No. You can explore the public discovery feed, recurring programs, examination directories, and career pathways without signing in. Creating and verifying an account is only required when you want to sync your Eligibility Passport, save opportunities, track applications across devices, or view tracked support ticket replies.',
    keywords: ['browse', 'guest', 'account', 'start', 'sign in', 'public'],
    routes: [
      { href: '/?tab=discover', label: 'Explore opportunities' },
      { href: '/about', label: 'About EligibleIQ' },
    ],
  },
  {
    id: 'faq-start-2',
    topicId: 'getting_started',
    topicLabel: 'Getting started',
    question: 'What is the difference between EligibleIQ and an application portal?',
    answer:
      'EligibleIQ organizes verified opportunity intelligence, eligibility rules, deadlines, and preparation guidance across official organizations. Actual applications are submitted on the host organization official website or designated portal linked inside each listing.',
    keywords: ['apply', 'portal', 'official', 'discover', 'how it works'],
    routes: [{ href: '/?tab=discover', label: 'Open discovery feed' }],
  },
  {
    id: 'faq-discover-1',
    topicId: 'discovery_search',
    topicLabel: 'Opportunity discovery & search',
    question: 'How do I filter opportunities by category, stage, work mode, or deadline?',
    answer:
      'Open the discovery workspace and combine search keywords with category chips, academic stage, degree, graduation batch, work mode, or paid-only filters. You can also explore recurring annual programs directly in the Programs directory.',
    keywords: ['filter', 'search', 'category', 'stipend', 'remote', 'programs'],
    routes: [
      { href: '/?tab=discover', label: 'Search opportunities' },
      { href: '/programs', label: 'Browse recurring programs' },
    ],
  },
  {
    id: 'faq-discover-2',
    topicId: 'discovery_search',
    topicLabel: 'Opportunity discovery & search',
    question: 'Why are some older listings marked Expired or Closed?',
    answer:
      'When an opportunity deadline passes or an official closure notice is recorded, EligibleIQ keeps accurate historical context without recommending it as actively open. You can choose whether to exclude expired listings from discovery results.',
    keywords: ['expired', 'closed', 'deadline passed', 'stale'],
    routes: [{ href: '/?tab=discover', label: 'Filter active opportunities' }],
  },
  {
    id: 'faq-passport-1',
    topicId: 'passport_matches',
    topicLabel: 'Eligibility Passport & matches',
    question: 'Why am I not seeing personalized matches or seeing a borderline match?',
    answer:
      'Personalized matches compare your Eligibility Passport fields (academic stage, degree, branch, graduation batch, CGPA or percentage, skills, and exam qualifications) against published criteria. Missing profile fields or organizer-ambiguous rules produce conservative review flags so you can verify exact eligibility before applying.',
    keywords: ['passport', 'match', 'ineligible', 'borderline', 'cgpa', 'branch'],
    routes: [
      { href: '/?tab=passport', label: 'Update Eligibility Passport' },
      { href: '/?tab=matches', label: 'View personalized matches' },
      { href: '/eligibility-explorer', label: 'Open Eligibility Explorer' },
    ],
  },
  {
    id: 'faq-exam-1',
    topicId: 'exams_qualifications',
    topicLabel: 'Examination qualifications',
    question: 'How do national and academic examinations connect to opportunities?',
    answer:
      'You can record qualifying exams, target papers, and score details in your Passport and inspect how accepted examinations map to fellowships, public sector roles, research tracks, and higher-study opportunities in Career Pathways.',
    keywords: ['exam', 'gate', 'cat', 'net', 'score', 'qualification', 'pathway'],
    routes: [
      { href: '/programs', label: 'View exams & programs' },
      { href: '/career-pathways', label: 'Explore Career Pathways' },
    ],
  },
  {
    id: 'faq-tracker-1',
    topicId: 'applications_tracker',
    topicLabel: 'Applications, saves & tracker',
    question: 'Does saving or adding an opportunity to the tracker submit an application?',
    answer:
      'No. Bookmarking an opportunity or moving it across stages in the Application Tracker only helps you organize deadlines, required documents, and notes. You must complete submission directly on the organizer official application URL.',
    keywords: ['save', 'bookmark', 'tracker', 'submit', 'application status'],
    routes: [{ href: '/?tab=tracker', label: 'Open Application Tracker' }],
  },
  {
    id: 'faq-cal-1',
    topicId: 'calendar_notifications',
    topicLabel: 'Calendar & notifications',
    question: 'Where do I check upcoming opening dates, assessment dates, and reminder preferences?',
    answer:
      'Open the Opportunity Calendar to view tracked deadlines, assessment windows, and opening dates in one chronological view. Notification preferences and digest controls live inside Account Settings when signed in.',
    keywords: ['calendar', 'reminder', 'notification', 'assessment date', 'digest'],
    routes: [
      { href: '/opportunity-calendar', label: 'Open Opportunity Calendar' },
      { href: '/settings', label: 'Manage notification settings' },
    ],
  },
  {
    id: 'faq-privacy-1',
    topicId: 'account_privacy',
    topicLabel: 'Account access, privacy & deletion',
    question: 'How do I export my data or request account deletion?',
    answer:
      'Sign in and open Account Settings to review connected account details, export your saved Passport and application tracker data, or initiate account deletion. If you lost access to your sign-in method or need a privacy review, submit a Privacy request or Account access ticket below.',
    keywords: ['export', 'delete', 'privacy', 'password', 'login', 'access'],
    routes: [
      { href: '/settings', label: 'Open Account Settings' },
      { href: '/privacy', label: 'Read Privacy Policy' },
    ],
  },
  {
    id: 'faq-trust-1',
    topicId: 'reporting_verification',
    topicLabel: 'Reporting & verification',
    question: 'How do I report an inaccurate deadline, broken link, or suspicious listing?',
    answer:
      'Use the reporting action directly inside the opportunity detail drawer in the discovery feed and include the official notice reference whenever possible. You can also learn what each verification label proves and does not prove in the Trust & verification center.',
    keywords: ['report', 'wrong deadline', 'scam', 'verify', 'verification status'],
    routes: [
      { href: '/trust', label: 'Trust & verification guide' },
      { href: '/?tab=discover', label: 'Find listing to report' },
    ],
  },
  {
    id: 'faq-org-1',
    topicId: 'organizations_publishing',
    topicLabel: 'Organization registration & publishing',
    question: 'How can my university, research lab, or organization publish verified opportunities?',
    answer:
      'Create an organization workspace in the Organization Portal, complete official domain and representative verification checks, and submit structured opportunities or campaigns for moderation review. Passing verification review does not bypass individual opportunity evidence requirements.',
    keywords: ['organization', 'publish', 'domain', 'employer', 'university', 'campaign'],
    routes: [
      { href: '/organizations', label: 'Open Organization Portal' },
      { href: '/trust', label: 'Review verification rules' },
    ],
  },
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export default function HelpCenterExperience() {
  const {
    canonicalIdentity,
    authenticatedUserSummary,
    authReady,
    openAuthModal,
    isAuthModalOpen,
    closeAuthModal,
    authController,
    providerCapabilities,
    migrationReport,
    isProfileIncomplete,
    applications,
    authModalOptions,
    signOutUser,
  } = useFirebase();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState<HelpTopicId | 'all'>('all');
  const [openFaqId, setOpenFaqId] = useState<string | null>(HELP_FAQS[0]?.id ?? null);

  // Support Request Form State
  const [category, setCategory] = useState<SupportCategory>('General question');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [websiteTrap, setWebsiteTrap] = useState('');
  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdReceipt, setCreatedReceipt] = useState<{
    ticket: RequesterSupportTicketView;
    emailOutcome: SupportEmailDispatchOutcome;
  } | null>(null);

  // Authenticated Requester Ticket Tracker State
  const [myTickets, setMyTickets] = useState<RequesterSupportTicketView[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);

  const isVerifiedSignedIn =
    authReady &&
    canonicalIdentity.authenticated &&
    canonicalIdentity.emailVerified;

  const isUnverifiedSignedIn =
    authReady &&
    canonicalIdentity.authenticated &&
    !canonicalIdentity.emailVerified;

  const buildRequestHeaders = useCallback(
    async (withJsonBody: boolean): Promise<Record<string, string>> => {
      const headers: Record<string, string> = {};
      if (withJsonBody) {
        headers['Content-Type'] = 'application/json';
      }
      if (isVerifiedSignedIn && canonicalIdentity.canonicalUid) {
        headers['X-Expected-Account-Uid'] = canonicalIdentity.canonicalUid;
        if (canonicalIdentity.kind === 'firebase') {
          const current = auth?.currentUser;
          if (!current || current.uid !== canonicalIdentity.canonicalUid) {
            throw new Error('Your sign-in session changed. Refresh or sign in again.');
          }
          headers.Authorization = `Bearer ${await current.getIdToken()}`;
        }
      }
      return headers;
    },
    [isVerifiedSignedIn, canonicalIdentity.canonicalUid, canonicalIdentity.kind]
  );

  const activeUid = canonicalIdentity.canonicalUid ?? null;

  const [previousTicketIdentity, setPreviousTicketIdentity] = useState({ activeUid, isVerifiedSignedIn });
  if (previousTicketIdentity.activeUid !== activeUid || previousTicketIdentity.isVerifiedSignedIn !== isVerifiedSignedIn) {
    setPreviousTicketIdentity({ activeUid, isVerifiedSignedIn });
    setMyTickets([]);
    setTicketsError(null);
    setCreatedReceipt(null);
    setReplyDrafts({});
    setReplyError(null);
    setSubmitError(null);
    setTicketsLoading(false);
    setReplyBusyId(null);
  }

  const loadMyTickets = useCallback(async (signal?: AbortSignal) => {
    if (!isVerifiedSignedIn || !activeUid) {
      setMyTickets([]);
      setTicketsError(null);
      return;
    }
    const expectedUid = activeUid;
    setTicketsLoading(true);
    setTicketsError(null);
    try {
      const headers = await buildRequestHeaders(false);
      const res = await fetch('/api/v1/support/tickets', {
        method: 'GET',
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      });
      if (signal?.aborted) return;
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { tickets?: RequesterSupportTicketView[] };
        error?: { message?: string };
      } | null;

      if (signal?.aborted) return;
      if (auth?.currentUser && auth?.currentUser.uid !== expectedUid) return;

      if (!res.ok || !json?.success) {
        throw new Error(
          json?.error?.message || 'Unable to load your support tickets right now.'
        );
      }
      setMyTickets(json.data?.tickets || []);
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      setTicketsError(
        err instanceof Error
          ? err.message
          : 'Support ticket tracking is temporarily unavailable.'
      );
    } finally {
      if (!signal?.aborted) {
        setTicketsLoading(false);
      }
    }
  }, [isVerifiedSignedIn, activeUid, buildRequestHeaders]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadMyTickets(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadMyTickets]);

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return HELP_FAQS.filter((faq) => {
      if (selectedTopic !== 'all' && faq.topicId !== selectedTopic) {
        return false;
      }
      if (!q) return true;
      return (
        faq.question.toLowerCase().includes(q) ||
        faq.answer.toLowerCase().includes(q) ||
        faq.topicLabel.toLowerCase().includes(q) ||
        faq.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, selectedTopic]);

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    if (submitLoading) return;
    setSubmitError(null);
    setCreatedReceipt(null);

    if (isUnverifiedSignedIn) {
      setSubmitError(
        'Your signed-in account email is not verified yet. Complete email verification first, or sign out to submit an unauthenticated inquiry.'
      );
      return;
    }

    setSubmitLoading(true);
    try {
      const headers = await buildRequestHeaders(true);
      const payload: Record<string, unknown> = {
        category,
        subject: subject.trim(),
        message: message.trim(),
        opportunityId: opportunityId.trim() || undefined,
        websiteTrap,
      };
      if (!isVerifiedSignedIn) {
        payload.contactEmail = guestEmail.trim();
      }

      const res = await fetch('/api/v1/support/tickets', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        credentials: 'same-origin',
        cache: 'no-store',
      });

      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: {
          ticket?: RequesterSupportTicketView;
          emailOutcome?: SupportEmailDispatchOutcome;
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success || !json.data?.ticket) {
        throw new Error(
          json?.error?.message ||
            'Your support request could not be saved right now. No ticket reference was generated.'
        );
      }

      setCreatedReceipt({
        ticket: json.data.ticket,
        emailOutcome: json.data.emailOutcome ?? {
          attempted: false,
          dispatched: false,
          statusLabel: 'provider_unconfigured',
        },
      });
      setSubject('');
      setMessage('');
      setOpportunityId('');
      if (!isVerifiedSignedIn) {
        setGuestEmail('');
      } else {
        void loadMyTickets();
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Support submission failed. Please try again later.'
      );
    } finally {
      setSubmitLoading(false);
    }
  }

  async function handleSendFollowUp(ticketId: string) {
    const draft = (replyDrafts[ticketId] || '').trim();
    if (!draft || replyBusyId || !isVerifiedSignedIn) return;
    setReplyBusyId(ticketId);
    setReplyError(null);
    try {
      const headers = await buildRequestHeaders(true);
      const res = await fetch(
        `/api/v1/support/tickets/${encodeURIComponent(ticketId)}/reply`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ message: draft }),
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { ticket?: RequesterSupportTicketView };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success || !json.data?.ticket) {
        throw new Error(
          json?.error?.message || 'Unable to send follow-up reply.'
        );
      }

      const updated = json.data.ticket;
      setMyTickets((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
    } catch (err) {
      setReplyError(
        err instanceof Error ? err.message : 'Unable to send reply right now.'
      );
    } finally {
      setReplyBusyId(null);
    }
  }

  return (
    <div className={styles.root}>
      {/* Search + 9 Topic Filter Grid */}
      <section className={styles.searchSection} aria-label="Searchable Help Center">
        <div className={styles.searchPanel}>
          <div className={styles.searchHeader}>
            <h2>Search help topics & answers</h2>
            <span className={styles.searchCount}>
              {filteredFaqs.length} {filteredFaqs.length === 1 ? 'answer' : 'answers'} shown
            </span>
          </div>
          <div className={styles.searchInputWrap}>
            <Search className={`w-5 h-5 ${styles.searchIcon}`} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Passport matches, exam qualifications, tracker, privacy export, or org verification..."
              aria-label="Search help questions"
              className={styles.searchInput}
            />
            {(searchQuery.trim() || selectedTopic !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedTopic('all');
                }}
                className={styles.clearBtn}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className={styles.topicGrid} role="group" aria-label="Help categories">
          <button
            type="button"
            onClick={() => setSelectedTopic('all')}
            aria-pressed={selectedTopic === 'all'}
            className={
              selectedTopic === 'all'
                ? `${styles.topicCard} ${styles.topicCardActive}`
                : styles.topicCard
            }
          >
            <div className={styles.topicTop}>
              <span className={styles.topicTitle}>All help topics</span>
            </div>
            <span className={styles.topicMeta}>
              {HELP_FAQS.length} self-service guides
            </span>
          </button>

          {HELP_TOPICS.map((topic) => {
            const active = selectedTopic === topic.id;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => setSelectedTopic(topic.id)}
                aria-pressed={active}
                className={
                  active
                    ? `${styles.topicCard} ${styles.topicCardActive}`
                    : styles.topicCard
                }
              >
                <div className={styles.topicTop}>
                  <span className={styles.topicTitle}>{topic.title}</span>
                </div>
                <span className={styles.topicMeta}>{topic.summary}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Two-Column Section: FAQs Left, Distraction-Free Support Ticket Form Right */}
      <section className={styles.faqSection} aria-label="Answers and support request">
        <div className={styles.faqListWrap} id="faq-answers">
          <div className={styles.sectionHeading}>
            <h2>Answers & direct destinations</h2>
          </div>

          {filteredFaqs.length === 0 ? (
            <ExperienceState
              kind="no-search-results"
              variant="section"
              headingLevel="h3"
              compact={true}
              title={`No help articles matched "${searchQuery.trim() || 'your filter'}"`}
              description="Reset the filter or send a specific question using the support request form."
              onSecondaryAction={() => {
                setSearchQuery('');
                setSelectedTopic('all');
              }}
              secondaryActionLabel="Reset search"
            >
              <button
                type="button"
                onClick={() => {
                  if (searchQuery.trim() && !subject.trim()) {
                    setSubject(searchQuery.trim().slice(0, 140));
                  }
                  const reduceMotion =
                    typeof window !== 'undefined' &&
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                  document
                    .getElementById('support-request-form')
                    ?.scrollIntoView({
                      behavior: reduceMotion ? 'auto' : 'smooth',
                      block: 'start',
                    });
                }}
              >
                <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
                <span>Ask via support request</span>
              </button>
            </ExperienceState>
          ) : (
            filteredFaqs.map((faq) => {
              const isOpen = openFaqId === faq.id;
              return (
                <article
                  key={faq.id}
                  className={
                    isOpen ? `${styles.faqItem} ${styles.faqItemOpen}` : styles.faqItem
                  }
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`${faq.id}-panel`}
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    className={styles.faqTrigger}
                  >
                    <span>
                      <span className={styles.faqCategoryLabel}>{faq.topicLabel}</span>
                      <span className={styles.faqQuestion}>{faq.question}</span>
                    </span>
                    <ChevronDown
                      className={`w-5 h-5 ${styles.faqChevron} ${
                        isOpen ? styles.faqChevronOpen : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {isOpen && (
                    <div id={`${faq.id}-panel`} className={styles.faqAnswerPanel}>
                      <p>{faq.answer}</p>
                      {faq.routes.length > 0 && (
                        <div className={styles.faqRouteLinks}>
                          {faq.routes.map((route) => (
                            <Link
                              key={`${faq.id}-${route.href}`}
                              href={route.href}
                              className={styles.faqRouteLink}
                            >
                              <span>{route.label}</span>
                              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        {/* Contact & Support Request Form */}
        <aside id="support-request-form" className={styles.supportCard}>
          <div className={styles.supportCardHeader}>
            <h2>Submit a support request</h2>
            <p>
              Questions, account access help, privacy inquiries, or feedback that self-service
              cannot resolve. Stored securely with a tracked ticket reference.
            </p>
          </div>

          <div className={styles.safetyBanner} role="note">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Never submit passwords, OTPs, private exam documents, or payment credentials in a
              support request.
            </span>
          </div>

          <div className={styles.identityBar}>
            {isVerifiedSignedIn ? (
              <>
                <span>
                  Submitting as{' '}
                  <strong className={styles.identityStrong}>
                    {authenticatedUserSummary?.email || canonicalIdentity.email || 'Verified account'}
                  </strong>{' '}
                  (identity attached server-side)
                </span>
              </>
            ) : isUnverifiedSignedIn ? (
              <>
                <span>
                  Signed-in email unverified. Complete email verification or sign out for guest
                  inquiry.
                </span>
              </>
            ) : (
              <>
                <span>Submitting as guest.</span>
                <button
                  type="button"
                  onClick={() => openAuthModal({ mode: 'login' })}
                  className={styles.linkButton}
                >
                  Sign in to track replies here
                </button>
              </>
            )}
          </div>

          {createdReceipt && (
            <div className={styles.receiptCard} role="status">
              <div className="flex items-center gap-2 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4 text-[var(--eiq-primary)]" aria-hidden="true" />
                <span>Support request recorded</span>
              </div>
              <div>
                <div className={styles.fieldHint}>Ticket reference code</div>
                <div className={styles.receiptCode}>
                  {createdReceipt.ticket.referenceCode}
                </div>
              </div>
              <p className={styles.fieldHint}>
                Status: <strong>{createdReceipt.ticket.status}</strong> · Category:{' '}
                <strong>{createdReceipt.ticket.category}</strong>
              </p>
              <p className={styles.fieldHint}>
                {createdReceipt.emailOutcome.dispatched
                  ? 'A confirmation update was sent to your recorded contact email.'
                  : isVerifiedSignedIn
                    ? 'Track status changes and staff replies directly under My support tickets below.'
                    : 'Keep this reference code for your records.'}
              </p>
            </div>
          )}

          {submitError && (
            <div className={styles.errorAlert} role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#FF527D]" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <form onSubmit={handleSubmitTicket} className={styles.formGrid} noValidate>
            <label className={styles.fieldLabel}>
              <span>Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportCategory)}
                className={styles.selectControl}
                required
              >
                {SUPPORT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            {!isVerifiedSignedIn && (
              <label className={styles.fieldLabel}>
                <span>Contact email</span>
                <input
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  maxLength={200}
                  className={styles.inputControl}
                />
                <span className={styles.fieldHint}>
                  Collected only for follow-up on this guest request.
                </span>
              </label>
            )}

            <label className={styles.fieldLabel}>
              <span>Subject</span>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your question or issue"
                required
                minLength={5}
                maxLength={160}
                className={styles.inputControl}
              />
            </label>

            <label className={styles.fieldLabel}>
              <span>
                Opportunity reference ID <span className={styles.fieldHint}>(optional)</span>
              </span>
              <input
                type="text"
                value={opportunityId}
                onChange={(e) => setOpportunityId(e.target.value)}
                placeholder="e.g. opp-1234 (if related to a listing)"
                maxLength={128}
                className={styles.inputControl}
              />
            </label>

            <label className={styles.fieldLabel}>
              <span>Message</span>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what you need help with (minimum 15 characters)..."
                required
                minLength={15}
                maxLength={3000}
                className={styles.textareaControl}
              />
            </label>

            {/* Hidden anti-spam honeypot field */}
            <div className={styles.honeypotField} aria-hidden="true">
              <label>
                Website
                <input
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteTrap}
                  onChange={(e) => setWebsiteTrap(e.target.value)}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={submitLoading}
              className={styles.submitButton}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{submitLoading ? 'Saving support request...' : 'Submit support request'}</span>
            </button>
          </form>
        </aside>
      </section>

      {/* Signed-in User Tracked Tickets */}
      <section className={styles.ticketsSection} aria-label="My support tickets">
        <div className={styles.ticketsHeader}>
          <div>
            <h2 className="flex items-center gap-2">
              <Ticket className="w-5 h-5 text-[var(--eiq-primary)]" aria-hidden="true" />
              <span>My support tickets</span>
            </h2>
            <p className={styles.fieldHint}>
              Account-linked inquiries, live status updates, and staff responses are strictly private
              to your signed-in account.
            </p>
          </div>
          {isVerifiedSignedIn && (
            <button
              type="button"
              onClick={() => void loadMyTickets()}
              disabled={ticketsLoading}
              className={styles.faqRouteLink}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${ticketsLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{ticketsLoading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          )}
        </div>

        {!isVerifiedSignedIn ? (
          <ExperienceState
            kind={isUnverifiedSignedIn ? 'restricted' : 'auth-required'}
            variant="inline"
            headingLevel="h3"
            compact={true}
            title={
              isUnverifiedSignedIn
                ? 'Verify your email address first'
                : 'Sign in to inspect your support tickets'
            }
            description={
              isUnverifiedSignedIn
                ? 'Account-linked support ticket threads require a verified email identity.'
                : 'Sign in with your verified account to track ticket statuses and staff replies.'
            }
            onSecondaryAction={
              !isUnverifiedSignedIn ? () => openAuthModal({ mode: 'login' }) : undefined
            }
            secondaryActionLabel={!isUnverifiedSignedIn ? 'Sign in' : undefined}
          />
        ) : ticketsError && myTickets.length === 0 ? (
          <ExperienceState
            kind={
              typeof navigator !== 'undefined' && navigator.onLine === false
                ? 'offline'
                : 'unavailable'
            }
            variant="section"
            headingLevel="h3"
            compact={true}
            title="Unable to load your support tickets"
            description={sanitizeUserFacingError(
              ticketsError,
              'Support ticket storage is temporarily unreachable. Please retry in a moment.'
            )}
            onRetry={() => void loadMyTickets()}
            retryLabel="Retry tickets"
          />
        ) : ticketsLoading && myTickets.length === 0 ? (
          <ExperienceState
            kind="loading"
            variant="section"
            headingLevel="h3"
            skeleton="list"
            skeletonCount={2}
            title="Loading your support tickets"
            description="Retrieving private status updates and replies."
          />
        ) : myTickets.length === 0 ? (
          <ExperienceState
            kind="empty"
            variant="section"
            headingLevel="h3"
            compact={true}
            title="No support tickets submitted yet"
            description="When you send an inquiry using the form above while signed in, its reference code and staff responses appear here."
          />
        ) : (
          <>
            {replyError && (
              <div className={styles.errorAlert} role="alert">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#FF527D]" />
                <span>{replyError}</span>
              </div>
            )}
            <div className={styles.ticketList}>
              {myTickets.map((ticket) => (
                <article key={ticket.id} className={styles.ticketItem}>
                  <div className={styles.ticketMetaRow}>
                    <span className={styles.ticketRef}>{ticket.referenceCode}</span>
                    <span className={styles.ticketStatus}>{ticket.status}</span>
                  </div>
                  <div>
                    <strong className="text-sm">{ticket.subject}</strong>
                    <div className={styles.fieldHint}>
                      {ticket.category} · Updated {formatDateTime(ticket.updatedAt)}
                    </div>
                  </div>

                  {ticket.resolutionSummary && (
                    <div className={styles.threadBubble}>
                      <strong>Resolution summary:</strong> {ticket.resolutionSummary}
                    </div>
                  )}

                  <div className={styles.ticketThread}>
                    {ticket.messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={
                          msg.authorRole === 'support'
                            ? `${styles.threadBubble} ${styles.threadBubbleSupport}`
                            : styles.threadBubble
                        }
                      >
                        <div className={styles.threadAuthor}>
                          <span>{msg.authorLabel}</span>
                          <span>{formatDateTime(msg.createdAt)}</span>
                        </div>
                        <p className="whitespace-pre-wrap">{msg.body}</p>
                      </div>
                    ))}
                  </div>

                  {ticket.status !== 'Closed' && (
                    <div className={styles.replyRow}>
                      <input
                        type="text"
                        value={replyDrafts[ticket.id] || ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [ticket.id]: e.target.value,
                          }))
                        }
                        placeholder="Add a follow-up reply..."
                        aria-label={`Follow-up reply for ${ticket.referenceCode}`}
                        maxLength={3000}
                        className={styles.inputControl}
                      />
                      <button
                        type="button"
                        disabled={
                          replyBusyId === ticket.id ||
                          !(replyDrafts[ticket.id] || '').trim()
                        }
                        onClick={() => void handleSendFollowUp(ticket.id)}
                        className={styles.replyButton}
                      >
                        {replyBusyId === ticket.id ? 'Sending...' : 'Reply'}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      <AuthenticationModal
        isOpen={isAuthModalOpen}
        onClose={closeAuthModal}
        controller={authController}
        authenticatedUser={authenticatedUserSummary}
        providerCapabilities={providerCapabilities}
        migrationReport={migrationReport}
        isProfileIncomplete={isProfileIncomplete}
        trackedAppsCount={applications.length}
        initialMode={authModalOptions.mode}
        initialMethod={authModalOptions.method}
        onSignOut={signOutUser}
        onNavigateToPassport={() => {
          window.location.href = '/?tab=passport';
        }}
        onNavigateToTracker={() => {
          window.location.href = '/?tab=tracker';
        }}
      />
    </div>
  );
}
