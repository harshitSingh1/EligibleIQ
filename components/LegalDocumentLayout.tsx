'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Printer, ShieldAlert } from 'lucide-react';
import type { LegalDocumentGovernanceMeta } from '@/lib/legal/legal-governance';
import styles from './LegalDocumentLayout.module.css';

export interface LegalSectionItem {
  id: string;
  title: string;
  plainLanguageSummary: string;
  content: React.ReactNode;
}

export function LegalDocumentSeal() {
  return (
    <div className={styles.sealWrap} aria-hidden="true">
      <svg viewBox="0 0 240 200" className={styles.sealSvg} focusable="false">
        <defs>
          <linearGradient id="legal-seal-face" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#9D85FF" />
            <stop offset="100%" stopColor="#5030D5" />
          </linearGradient>
        </defs>
        <ellipse cx="120" cy="176" rx="82" ry="12" fill="#643CFF" opacity="0.12" />
        <rect
          x="52"
          y="24"
          width="116"
          height="136"
          rx="14"
          fill="#FAF8FF"
          stroke="#5030D5"
          strokeWidth="2"
        />
        <rect x="70" y="48" width="68" height="8" rx="4" fill="#643CFF" opacity="0.75" />
        <rect x="70" y="68" width="80" height="6" rx="3" fill="#9D85FF" opacity="0.6" />
        <rect x="70" y="84" width="72" height="6" rx="3" fill="#9D85FF" opacity="0.5" />
        <rect x="70" y="100" width="58" height="6" rx="3" fill="#9D85FF" opacity="0.5" />
        <rect
          x="132"
          y="96"
          width="58"
          height="64"
          rx="12"
          fill="url(#legal-seal-face)"
          stroke="#5030D5"
          strokeWidth="2"
        />
        <path
          d="M150 128 L158 136 L174 118"
          fill="none"
          stroke="#FFC857"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export default function LegalDocumentLayout({
  governance,
  sections,
  crossLinks,
}: {
  governance: LegalDocumentGovernanceMeta;
  sections: readonly LegalSectionItem[];
  crossLinks: readonly { href: string; label: string }[];
}) {
  const [activeSectionId, setActiveSectionId] = useState<string>(
    sections[0]?.id ?? ''
  );

  useEffect(() => {
    if (typeof window === 'undefined' || sections.length === 0) return;

    const observedIds = sections.map((s) => s.id);
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-12% 0px -65% 0px',
        threshold: 0.05,
      }
    );

    for (const id of observedIds) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [sections]);

  function handleMobileJump(sectionId: string) {
    setActiveSectionId(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ block: 'start' });
    }
  }

  return (
    <div className={styles.root}>
      {/* Governance Status & Version Banner */}
      <section className={styles.governanceBar} aria-label="Policy publication status">
        <div className={styles.governanceMetaGrid}>
          <div className={styles.governanceMetaItems}>
            <span className={styles.statusTag}>
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{governance.statusLabel}</span>
            </span>
            <span>
              Version: <strong>{governance.version}</strong>
            </span>
            <span>
              Effective date: <strong>{governance.effectiveDateLabel}</strong>
            </span>
            <span>
              Architecture review: <strong>{governance.lastArchitectureReviewIso}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className={`${styles.printBtn} ${styles.noPrint}`}
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print page</span>
          </button>
        </div>
        <p className={styles.governanceSummary}>{governance.governanceSummary}</p>
      </section>

      {/* Mobile Jump Navigation */}
      <nav aria-label="Jump to section" className={styles.mobileNav}>
        <label htmlFor="legal-section-jump">Jump to section</label>
        <select
          id="legal-section-jump"
          value={activeSectionId}
          onChange={(e) => handleMobileJump(e.target.value)}
          className={styles.mobileSelect}
        >
          {sections.map((section, idx) => (
            <option key={section.id} value={section.id}>
              {idx + 1}. {section.title}
            </option>
          ))}
        </select>
      </nav>

      {/* Main Two-Column Reading Experience */}
      <div className={styles.layoutGrid}>
        <aside aria-label="Table of contents" className={styles.tocAside}>
          <p className={styles.tocHeading}>On this page</p>
          <ol className={styles.tocList}>
            {sections.map((section, idx) => {
              const isActive = activeSectionId === section.id;
              return (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    aria-current={isActive ? 'location' : undefined}
                    onClick={() => setActiveSectionId(section.id)}
                    className={
                      isActive
                        ? `${styles.tocLink} ${styles.tocLinkActive}`
                        : styles.tocLink
                    }
                  >
                    {idx + 1}. {section.title}
                  </a>
                </li>
              );
            })}
          </ol>
        </aside>

        <div className={styles.articleColumn}>
          {sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              aria-labelledby={`${section.id}-heading`}
              className={styles.sectionBlock}
            >
              <div className={styles.sectionHeadingRow}>
                <h2 id={`${section.id}-heading`}>{section.title}</h2>
                <a
                  href={`#${section.id}`}
                  aria-label={`Link to ${section.title}`}
                  className={styles.anchorLink}
                >
                  #
                </a>
              </div>

              <div className={styles.plainSummary}>
                <span className={styles.plainSummaryLabel}>In plain language</span>
                <p>{section.plainLanguageSummary}</p>
              </div>

              <div className={styles.sectionBody}>{section.content}</div>
            </section>
          ))}

          {/* Connected Legal & Self-Service Routes */}
          <nav aria-label="Related EligibleIQ pages" className={styles.crossLinks}>
            <h2>Related platform and support pages</h2>
            <div className={styles.crossLinksNav}>
              {crossLinks.map((link) => (
                <Link key={link.href} href={link.href} className={styles.crossLinkItem}>
                  <span>{link.label}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </nav>
        </div>
      </div>
    </div>
  );
}
