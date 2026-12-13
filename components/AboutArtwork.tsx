'use client';

import { useRef, type PointerEvent } from 'react';
import type { CategoryPillarId } from '@/lib/discovery/discovery-types';
import styles from './AboutEligibleIQExperience.module.css';

export function AboutJourneyHeroArtwork() {
  const stageRef = useRef<HTMLDivElement>(null);

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (
      event.pointerType !== 'mouse' ||
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const xRatio = (event.clientX - rect.left) / rect.width - 0.5;
    const yRatio = 0.5 - (event.clientY - rect.top) / rect.height;
    stageRef.current?.style.setProperty('--about-rx', `${(yRatio * 8).toFixed(2)}deg`);
    stageRef.current?.style.setProperty('--about-ry', `${(xRatio * 10).toFixed(2)}deg`);
  }

  function handlePointerLeave() {
    stageRef.current?.style.setProperty('--about-rx', '0deg');
    stageRef.current?.style.setProperty('--about-ry', '0deg');
  }

  return (
    <div
      className={styles.heroArtworkStage}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-hidden="true"
    >
      <div ref={stageRef} className={styles.heroArtworkScene}>
        <svg viewBox="0 0 560 440" className={styles.heroArtworkSvg} focusable="false">
          <defs>
            <radialGradient id="about-stage-glow" cx="50%" cy="62%" r="52%">
              <stop offset="0%" stopColor="#643CFF" stopOpacity="0.24" />
              <stop offset="65%" stopColor="#4263FF" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#643CFF" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="about-arc-beam" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#4263FF" />
              <stop offset="52%" stopColor="#643CFF" />
              <stop offset="100%" stopColor="#FF527D" />
            </linearGradient>
            <linearGradient id="about-prism-top" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#E8DFFF" />
            </linearGradient>
            <linearGradient id="about-prism-side-a" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9D85FF" />
              <stop offset="100%" stopColor="#643CFF" />
            </linearGradient>
            <linearGradient id="about-prism-side-b" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#643CFF" />
              <stop offset="100%" stopColor="#3B21A8" />
            </linearGradient>
            <linearGradient id="about-sun-crest" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFE196" />
              <stop offset="100%" stopColor="#FFC857" />
            </linearGradient>
          </defs>

          <ellipse cx="282" cy="368" rx="224" ry="48" fill="url(#about-stage-glow)" />

          <g fill="none" stroke="#9D85FF" strokeOpacity="0.34" strokeWidth="1.5">
            <ellipse cx="284" cy="236" rx="228" ry="88" transform="rotate(-18 284 236)" strokeDasharray="4 8" />
            <ellipse cx="284" cy="232" rx="176" ry="66" transform="rotate(-18 284 232)" />
          </g>

          <path
            d="M72 318 C154 316, 206 238, 286 196 C362 156, 418 112, 486 82"
            fill="none"
            stroke="url(#about-arc-beam)"
            strokeWidth="8"
            strokeLinecap="round"
            opacity="0.92"
          />

          <g>
            <polygon points="74,316 122,292 170,316 122,340" fill="url(#about-prism-top)" stroke="#5030D5" strokeWidth="1.8" />
            <polygon points="74,316 122,340 122,366 74,342" fill="#D5C6FF" stroke="#5030D5" strokeWidth="1.8" />
            <polygon points="122,340 170,316 170,342 122,366" fill="#8C6EFF" stroke="#5030D5" strokeWidth="1.8" />
          </g>

          <g>
            <polygon points="172,262 224,236 276,262 224,288" fill="url(#about-prism-top)" stroke="#5030D5" strokeWidth="1.8" />
            <polygon points="172,262 224,288 224,332 172,306" fill="#C4B0FF" stroke="#5030D5" strokeWidth="1.8" />
            <polygon points="224,288 276,262 276,306 224,332" fill="url(#about-prism-side-a)" stroke="#5030D5" strokeWidth="1.8" />
          </g>

          <g>
            <polygon points="274,204 330,176 386,204 330,232" fill="url(#about-prism-top)" stroke="#5030D5" strokeWidth="2" />
            <polygon points="274,204 330,232 330,298 274,270" fill="#B299FF" stroke="#5030D5" strokeWidth="2" />
            <polygon points="330,232 386,204 386,270 330,298" fill="url(#about-prism-side-b)" stroke="#5030D5" strokeWidth="2" />
          </g>

          <g>
            <polygon points="382,138 446,106 510,138 446,170" fill="url(#about-sun-crest)" stroke="#5030D5" strokeWidth="2" />
            <polygon points="382,138 446,170 446,260 382,228" fill="#9D85FF" stroke="#5030D5" strokeWidth="2" />
            <polygon points="446,170 510,138 510,228 446,260" fill="url(#about-prism-side-b)" stroke="#5030D5" strokeWidth="2" />
            <path
              d="M428 136 L443 147 L468 122"
              fill="none"
              stroke="#18152C"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          <circle cx="122" cy="272" r="10" fill="#4263FF" stroke="#FFFFFF" strokeWidth="3" />
          <circle cx="224" cy="218" r="11" fill="#643CFF" stroke="#FFFFFF" strokeWidth="3" />
          <circle cx="330" cy="158" r="12" fill="#FF527D" stroke="#FFFFFF" strokeWidth="3" />
          <circle cx="446" cy="84" r="13" fill="#FFC857" stroke="#18152C" strokeWidth="3" />
        </svg>

        <div className={`${styles.heroFloatingTag} ${styles.heroFloatingTagEarly}`}>
          <span>Year 1</span>
          <strong>Explore early</strong>
        </div>
        <div className={`${styles.heroFloatingTag} ${styles.heroFloatingTagMid}`}>
          <span>Passport</span>
          <strong>Check fit first</strong>
        </div>
        <div className={`${styles.heroFloatingTag} ${styles.heroFloatingTagPeak}`}>
          <span>Cycles</span>
          <strong>Apply on time</strong>
        </div>
      </div>
    </div>
  );
}

export function PillarDimensionalArtwork({
  pillar,
}: {
  pillar: Exclude<CategoryPillarId, 'all'>;
}) {
  switch (pillar) {
    case 'career_experience':
      return (
        <svg viewBox="0 0 120 96" className={styles.pillarSvg} aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="about-pillar-career" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="55%" stopColor="#D6C8FF" />
              <stop offset="100%" stopColor="#643CFF" />
            </linearGradient>
          </defs>
          <polygon points="18,68 40,57 60,67 38,78" fill="#FAF8FF" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="18,68 38,78 38,88 18,78" fill="#D5C6FF" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="38,78 60,67 60,77 38,88" fill="#8C6EFF" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="44,48 68,36 90,47 66,59" fill="#FAF8FF" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="44,48 66,59 66,75 44,64" fill="#C4B0FF" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="66,59 90,47 90,63 66,75" fill="url(#about-pillar-career)" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="68,25 92,13 110,22 86,34" fill="#FFC857" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="68,25 86,34 86,52 68,43" fill="#9D85FF" stroke="#5030D5" strokeWidth="1.6" />
          <polygon points="86,34 110,22 110,40 86,52" fill="#5030D5" stroke="#5030D5" strokeWidth="1.6" />
        </svg>
      );
    case 'financial_aid':
      return (
        <svg viewBox="0 0 120 96" className={styles.pillarSvg} aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="about-pillar-aid" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="50%" stopColor="#FF527D" />
              <stop offset="100%" stopColor="#643CFF" />
            </linearGradient>
          </defs>
          <ellipse cx="62" cy="64" rx="40" ry="13" fill="none" stroke="#FF527D" strokeWidth="2.4" opacity="0.7" />
          <polygon points="62,12 34,48 62,60" fill="#FAF8FF" stroke="#5030D5" strokeWidth="1.8" />
          <polygon points="62,12 90,48 62,60" fill="url(#about-pillar-aid)" stroke="#5030D5" strokeWidth="1.8" />
          <polygon points="34,48 62,60 62,84" fill="#E8DFFF" stroke="#5030D5" strokeWidth="1.8" />
          <polygon points="90,48 62,60 62,84" fill="#643CFF" stroke="#5030D5" strokeWidth="1.8" />
          <circle cx="95" cy="24" r="5" fill="#FFC857" />
        </svg>
      );
    case 'academic_research':
      return (
        <svg viewBox="0 0 120 96" className={styles.pillarSvg} aria-hidden="true" focusable="false">
          <ellipse cx="60" cy="48" rx="40" ry="16" transform="rotate(-24 60 48)" fill="none" stroke="#4263FF" strokeWidth="2.2" />
          <ellipse cx="60" cy="48" rx="40" ry="16" transform="rotate(24 60 48)" fill="none" stroke="#643CFF" strokeWidth="2.2" />
          <circle cx="60" cy="48" r="14" fill="#E8DFFF" stroke="#5030D5" strokeWidth="2" />
          <circle cx="56" cy="44" r="5" fill="#643CFF" />
          <circle cx="94" cy="34" r="5" fill="#FF527D" />
          <circle cx="26" cy="62" r="5" fill="#FFC857" />
        </svg>
      );
    case 'competitions_challenges':
      return (
        <svg viewBox="0 0 120 96" className={styles.pillarSvg} aria-hidden="true" focusable="false">
          <polygon points="60,12 92,30 92,66 60,84 28,66 28,30" fill="#E8DFFF" stroke="#5030D5" strokeWidth="1.8" />
          <polygon points="60,12 92,30 60,48 28,30" fill="#FAF8FF" stroke="#5030D5" strokeWidth="1.8" />
          <polygon points="60,48 92,30 92,66 60,84" fill="#4263FF" stroke="#5030D5" strokeWidth="1.8" />
          <path d="M46 49 L54 41 L64 51 L74 37" fill="none" stroke="#FFC857" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'government_exams':
      return (
        <svg viewBox="0 0 120 96" className={styles.pillarSvg} aria-hidden="true" focusable="false">
          <path d="M24 34 L60 14 L96 34 V38 H24 V34Z" fill="#DCEBFF" stroke="#4263FF" strokeWidth="1.8" strokeLinejoin="round" />
          <rect x="33" y="38" width="9" height="32" rx="2" fill="#FAF8FF" stroke="#4263FF" strokeWidth="1.6" />
          <rect x="55" y="38" width="9" height="32" rx="2" fill="#9D85FF" stroke="#5030D5" strokeWidth="1.6" />
          <rect x="77" y="38" width="9" height="32" rx="2" fill="#4263FF" stroke="#4263FF" strokeWidth="1.6" />
          <rect x="22" y="70" width="76" height="10" rx="4" fill="#5030D5" />
          <circle cx="60" cy="26" r="4" fill="#FFC857" />
        </svg>
      );
  }
}
