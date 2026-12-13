'use client';

import React, { useId } from 'react';

interface ArtworkProps {
  className?: string;
}

/**
 * Dimensional editorial artwork for the D06.01 Admin Operations Console header.
 * Uses violet, ivory, cobalt blue, and coral surfaces without decorative green.
 */
export function AdminOverviewHeroArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const bgGrad = `adm-hero-bg-${uid}`;
  const cardGrad = `adm-hero-card-${uid}`;
  const violetGrad = `adm-hero-violet-${uid}`;
  const blueGrad = `adm-hero-blue-${uid}`;
  const coralGrad = `adm-hero-coral-${uid}`;

  return (
    <svg
      viewBox="0 0 320 184"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgGrad} x1="16" y1="12" x2="304" y2="176" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" stopOpacity="0.16" />
          <stop offset="52%" stopColor="#2E5BFF" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#FF527D" stopOpacity="0.14" />
        </linearGradient>
        <linearGradient id={cardGrad} x1="40" y1="24" x2="256" y2="162" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
          <stop offset="100%" stopColor="#F3EEFF" stopOpacity="0.88" />
        </linearGradient>
        <linearGradient id={violetGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5630EB" />
        </linearGradient>
        <linearGradient id={blueGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4F74FF" />
          <stop offset="100%" stopColor="#2A4CE0" />
        </linearGradient>
        <linearGradient id={coralGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF6B92" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      {/* Soft dimensional ivory-violet backdrop */}
      <rect x="10" y="10" width="300" height="164" rx="24" fill={`url(#${bgGrad})`} />

      {/* Subtle architectural perspective arcs */}
      <path
        d="M28 152C76 112 138 98 206 108C244 114 274 96 296 64"
        stroke="#643CFF"
        strokeOpacity="0.22"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray="4 6"
      />
      <circle cx="274" cy="40" r="24" fill="#643CFF" fillOpacity="0.1" />
      <circle cx="48" cy="148" r="18" fill="#2E5BFF" fillOpacity="0.1" />

      {/* Back stacked dossier sheet */}
      <rect
        x="48"
        y="32"
        width="186"
        height="112"
        rx="16"
        fill="#ECE6FF"
        fillOpacity="0.72"
        stroke="#643CFF"
        strokeOpacity="0.2"
        strokeWidth="1"
      />

      {/* Primary dimensional review ledger */}
      <rect
        x="34"
        y="44"
        width="196"
        height="112"
        rx="16"
        fill={`url(#${cardGrad})`}
        stroke="#643CFF"
        strokeOpacity="0.24"
        strokeWidth="1.2"
      />

      {/* Ledger top bar */}
      <rect x="52" y="60" width="64" height="8" rx="4" fill={`url(#${violetGrad})`} />
      <rect x="124" y="62" width="42" height="5" rx="2.5" fill="#9E93C4" fillOpacity="0.55" />
      <circle cx="208" cy="64" r="6" fill={`url(#${coralGrad})`} />

      {/* Three structured priority queue tracks */}
      <rect x="52" y="82" width="160" height="16" rx="6" fill="#FAF8FF" stroke="#643CFF" strokeOpacity="0.14" />
      <circle cx="64" cy="90" r="3.5" fill={`url(#${coralGrad})`} />
      <rect x="74" y="87.5" width="74" height="5" rx="2.5" fill="#2D254D" fillOpacity="0.72" />
      <rect x="172" y="87.5" width="28" height="5" rx="2.5" fill="#FF527D" fillOpacity="0.45" />

      <rect x="52" y="104" width="160" height="16" rx="6" fill="#FAF8FF" stroke="#2E5BFF" strokeOpacity="0.16" />
      <circle cx="64" cy="112" r="3.5" fill={`url(#${blueGrad})`} />
      <rect x="74" y="109.5" width="88" height="5" rx="2.5" fill="#2D254D" fillOpacity="0.62" />
      <rect x="176" y="109.5" width="24" height="5" rx="2.5" fill="#2E5BFF" fillOpacity="0.4" />

      <rect x="52" y="126" width="160" height="16" rx="6" fill="#FAF8FF" stroke="#643CFF" strokeOpacity="0.14" />
      <circle cx="64" cy="134" r="3.5" fill={`url(#${violetGrad})`} />
      <rect x="74" y="131.5" width="66" height="5" rx="2.5" fill="#2D254D" fillOpacity="0.55" />
      <rect x="168" y="131.5" width="32" height="5" rx="2.5" fill="#643CFF" fillOpacity="0.38" />

      {/* Floating verification prism badge */}
      <g>
        <rect
          x="212"
          y="74"
          width="82"
          height="74"
          rx="16"
          fill={`url(#${violetGrad})`}
        />
        <rect
          x="218"
          y="80"
          width="70"
          height="62"
          rx="12"
          stroke="#FFFFFF"
          strokeOpacity="0.24"
          strokeWidth="1"
        />
        <path
          d="M253 95L269 102V114C269 124 262.1 131.6 253 135C243.9 131.6 237 124 237 114V102L253 95Z"
          fill="#FFFFFF"
          fillOpacity="0.16"
          stroke="#FFFFFF"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M246.5 114.5L251 119L260.5 109.5"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

/**
 * Subtle dimensional catalogue layers illustration for the Catalogue Health section.
 */
export function AdminCatalogueHealthArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const ringViolet = `adm-health-v-${uid}`;
  const ringBlue = `adm-health-b-${uid}`;
  const ringCoral = `adm-health-c-${uid}`;

  return (
    <svg
      viewBox="0 0 132 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={ringViolet} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5630EB" />
        </linearGradient>
        <linearGradient id={ringBlue} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5378FF" />
          <stop offset="100%" stopColor="#2A4CE0" />
        </linearGradient>
        <linearGradient id={ringCoral} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      {/* Three dimensional stacked catalogue planes */}
      <path
        d="M66 16L116 34L66 52L16 34L66 16Z"
        fill={`url(#${ringViolet})`}
        fillOpacity="0.18"
        stroke={`url(#${ringViolet})`}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M16 49L66 67L116 49"
        stroke={`url(#${ringBlue})`}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M24 64L66 79L108 64"
        stroke={`url(#${ringCoral})`}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.86"
      />
      <circle cx="66" cy="34" r="5" fill={`url(#${ringViolet})`} />
      <circle cx="96" cy="27" r="3" fill={`url(#${ringBlue})`} />
      <circle cx="38" cy="28" r="2.5" fill={`url(#${ringCoral})`} />
    </svg>
  );
}

/**
 * Dimensional category-specific artwork for D06.02 Opportunity Management Studio.
 * Covers all 13 canonical opportunity categories using violet, ivory, cobalt, and coral surfaces.
 */
export function OpportunityCategoryArtwork({
  category,
  className,
}: {
  category: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `cat-bg-${uid}`;
  const accentId = `cat-ac-${uid}`;
  const secondaryId = `cat-sec-${uid}`;

  const palette = (() => {
    switch (category) {
      case 'Internships':
      case 'Apprenticeships':
      case 'Virtual experiences':
        return {
          bgStart: '#F2EDFF',
          bgEnd: '#E7EEFF',
          primaryStart: '#7C5CFF',
          primaryEnd: '#5630EB',
          secondary: '#2E5BFF',
        };
      case 'Jobs':
      case 'Government':
      case 'Exam-based recruitment':
        return {
          bgStart: '#ECF1FF',
          bgEnd: '#F5EEFF',
          primaryStart: '#4F74FF',
          primaryEnd: '#2A4CE0',
          secondary: '#643CFF',
        };
      case 'Hackathons':
      case 'Competitions':
      case 'Open source':
        return {
          bgStart: '#FFF0F4',
          bgEnd: '#F3EEFF',
          primaryStart: '#FF6B92',
          primaryEnd: '#E13E68',
          secondary: '#643CFF',
        };
      case 'Scholarships':
      case 'Fellowships':
      case 'Research':
      case 'Student programs':
      default:
        return {
          bgStart: '#F6F1FF',
          bgEnd: '#FFF1F5',
          primaryStart: '#6D47FF',
          primaryEnd: '#4B28D9',
          secondary: '#E13E68',
        };
    }
  })();

  const renderGlyph = () => {
    switch (category) {
      case 'Internships':
      case 'Jobs':
      case 'Apprenticeships':
        return (
          <>
            <rect x="13" y="21" width="30" height="21" rx="5" fill={`url(#${accentId})`} />
            <path
              d="M22 21V17.5C22 16.1 23.1 15 24.5 15H31.5C32.9 15 34 16.1 34 17.5V21"
              stroke={`url(#${accentId})`}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <rect x="24" y="28" width="8" height="4.5" rx="2" fill="#FFFFFF" fillOpacity="0.92" />
            <path d="M13 29.5H23M33 29.5H43" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.4" />
          </>
        );
      case 'Government':
      case 'Exam-based recruitment':
        return (
          <>
            <path
              d="M28 13L43 21H13L28 13Z"
              fill={`url(#${accentId})`}
            />
            <rect x="16" y="24" width="4" height="14" rx="1.5" fill={`url(#${accentId})`} fillOpacity="0.88" />
            <rect x="26" y="24" width="4" height="14" rx="1.5" fill={`url(#${accentId})`} />
            <rect x="36" y="24" width="4" height="14" rx="1.5" fill={`url(#${accentId})`} fillOpacity="0.88" />
            <rect x="12" y="39" width="32" height="4" rx="2" fill={palette.secondary} />
          </>
        );
      case 'Hackathons':
      case 'Competitions':
        return (
          <>
            <path
              d="M20 15H36V25C36 29.4 32.4 33 28 33C23.6 33 20 29.4 20 25V15Z"
              fill={`url(#${accentId})`}
            />
            <path
              d="M20 18H15C15 22.5 17 25 20 25M36 18H41C41 22.5 39 25 36 25"
              stroke={palette.secondary}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <rect x="26" y="33" width="4" height="6" rx="1.5" fill={palette.secondary} />
            <rect x="21" y="39" width="14" height="3.5" rx="1.75" fill={`url(#${accentId})`} />
          </>
        );
      case 'Scholarships':
      case 'Fellowships':
      case 'Student programs':
        return (
          <>
            <path
              d="M28 15L44 23L28 31L12 23L28 15Z"
              fill={`url(#${accentId})`}
            />
            <path
              d="M18 26.5V34.5C18 37 22.5 39.5 28 39.5C33.5 39.5 38 37 38 34.5V26.5"
              stroke={palette.secondary}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path d="M41 24.5V35" stroke={`url(#${accentId})`} strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="41" cy="36.5" r="2.2" fill={palette.secondary} />
          </>
        );
      case 'Research':
        return (
          <>
            <circle cx="28" cy="28" r="4.5" fill={`url(#${accentId})`} />
            <ellipse
              cx="28"
              cy="28"
              rx="15"
              ry="6.5"
              transform="rotate(-28 28 28)"
              stroke={`url(#${accentId})`}
              strokeWidth="2"
            />
            <ellipse
              cx="28"
              cy="28"
              rx="15"
              ry="6.5"
              transform="rotate(28 28 28)"
              stroke={palette.secondary}
              strokeWidth="2"
              strokeOpacity="0.85"
            />
          </>
        );
      case 'Open source':
        return (
          <>
            <circle cx="19" cy="19" r="4" fill={`url(#${accentId})`} />
            <circle cx="37" cy="21" r="4" fill={palette.secondary} />
            <circle cx="28" cy="38" r="4.5" fill={`url(#${accentId})`} />
            <path
              d="M19 23V28C19 31.5 23 33.5 28 33.5M37 25V28C37 31.5 33 33.5 28 33.5"
              stroke={`url(#${accentId})`}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </>
        );
      case 'Virtual experiences':
      default:
        return (
          <>
            <rect x="13" y="16" width="30" height="20" rx="5" fill={`url(#${accentId})`} />
            <rect x="17" y="20" width="22" height="12" rx="2.5" fill="#FFFFFF" fillOpacity="0.88" />
            <path d="M25 23.5L32 26L25 28.5V23.5Z" fill={palette.secondary} />
            <rect x="20" y="39" width="16" height="3.2" rx="1.6" fill={palette.secondary} />
          </>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="4" x2="52" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bgStart} />
          <stop offset="100%" stopColor={palette.bgEnd} />
        </linearGradient>
        <linearGradient id={accentId} x1="12" y1="12" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.primaryStart} />
          <stop offset="100%" stopColor={palette.primaryEnd} />
        </linearGradient>
        <linearGradient id={secondaryId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.secondary} stopOpacity="0.22" />
          <stop offset="100%" stopColor={palette.primaryStart} stopOpacity="0.06" />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="52" height="52" rx="15" fill={`url(#${bgId})`} />
      <rect
        x="2.6"
        y="2.6"
        width="50.8"
        height="50.8"
        rx="14.4"
        stroke={palette.primaryStart}
        strokeOpacity="0.18"
        strokeWidth="1.2"
      />
      <circle cx="43" cy="13" r="6" fill={`url(#${secondaryId})`} />
      {renderGlyph()}
    </svg>
  );
}

/**
 * Editorial studio header motif for D06.02 Opportunity Management & Creation Studio.
 */
export function AdminOpportunityStudioArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const backId = `cms-back-${uid}`;
  const sheetId = `cms-sheet-${uid}`;
  const violetId = `cms-v-${uid}`;
  const blueId = `cms-b-${uid}`;
  const coralId = `cms-c-${uid}`;

  return (
    <svg
      viewBox="0 0 280 154"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={backId} x1="12" y1="10" x2="268" y2="146" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" stopOpacity="0.14" />
          <stop offset="55%" stopColor="#2E5BFF" stopOpacity="0.09" />
          <stop offset="100%" stopColor="#E13E68" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={sheetId} x1="28" y1="22" x2="236" y2="136" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#F5F0FF" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id={violetId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5630EB" />
        </linearGradient>
        <linearGradient id={blueId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5378FF" />
          <stop offset="100%" stopColor="#2A4CE0" />
        </linearGradient>
        <linearGradient id={coralId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      <rect x="8" y="8" width="264" height="138" rx="22" fill={`url(#${backId})`} />

      {/* Layered editorial folio */}
      <rect
        x="38"
        y="24"
        width="164"
        height="100"
        rx="14"
        fill="#ECE6FF"
        fillOpacity="0.7"
        stroke="#643CFF"
        strokeOpacity="0.2"
      />
      <rect
        x="24"
        y="34"
        width="172"
        height="100"
        rx="14"
        fill={`url(#${sheetId})`}
        stroke="#643CFF"
        strokeOpacity="0.24"
        strokeWidth="1.2"
      />

      {/* Editorial headline & structured fields */}
      <rect x="40" y="50" width="76" height="8" rx="4" fill={`url(#${violetId})`} />
      <rect x="40" y="65" width="136" height="5" rx="2.5" fill="#2A2247" fillOpacity="0.52" />
      <rect x="40" y="76" width="108" height="5" rx="2.5" fill="#2A2247" fillOpacity="0.34" />

      <rect x="40" y="92" width="60" height="26" rx="8" fill="#FAF8FF" stroke="#643CFF" strokeOpacity="0.16" />
      <rect x="48" y="100" width="28" height="4.5" rx="2.25" fill={`url(#${blueId})`} />
      <rect x="48" y="108" width="42" height="4" rx="2" fill="#8378AB" fillOpacity="0.5" />

      <rect x="108" y="92" width="72" height="26" rx="8" fill="#FAF8FF" stroke="#E13E68" strokeOpacity="0.18" />
      <rect x="116" y="100" width="34" height="4.5" rx="2.25" fill={`url(#${coralId})`} />
      <rect x="116" y="108" width="52" height="4" rx="2" fill="#8378AB" fillOpacity="0.5" />

      {/* Floating student preview card */}
      <rect x="182" y="56" width="74" height="72" rx="14" fill={`url(#${violetId})`} />
      <rect x="192" y="68" width="34" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="192" y="79" width="52" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.52" />
      <rect x="192" y="89" width="44" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.4" />
      <rect x="192" y="103" width="54" height="14" rx="7" fill="#FFFFFF" fillOpacity="0.2" />
      <path
        d="M208 110H230"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Governed 4-stage ingestion pipeline topology diagram for D06.03 Source Management Studio:
 * Approved Source -> SSRF & Robots Guard -> Raw & Staging -> Moderator Review.
 */
export function SourcePipelineTopologyArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `src-pipe-bg-${uid}`;
  const violetId = `src-pipe-v-${uid}`;
  const cobaltId = `src-pipe-c-${uid}`;
  const coralId = `src-pipe-r-${uid}`;

  return (
    <svg
      viewBox="0 0 380 176"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="8" x2="372" y2="168" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" stopOpacity="0.14" />
          <stop offset="55%" stopColor="#2E5BFF" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#E13E68" stopOpacity="0.11" />
        </linearGradient>
        <linearGradient id={violetId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5630EB" />
        </linearGradient>
        <linearGradient id={cobaltId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4F74FF" />
          <stop offset="100%" stopColor="#2A4CE0" />
        </linearGradient>
        <linearGradient id={coralId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF6B92" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      <rect x="6" y="6" width="368" height="164" rx="22" fill={`url(#${bgId})`} />

      {/* Connecting governance rail */}
      <path
        d="M68 88H312"
        stroke="#643CFF"
        strokeOpacity="0.34"
        strokeWidth="2"
        strokeDasharray="5 5"
      />
      <circle cx="116" cy="88" r="3" fill="#643CFF" />
      <circle cx="194" cy="88" r="3" fill="#2E5BFF" />
      <circle cx="272" cy="88" r="3" fill="#E13E68" />

      {/* Stage 1: Approved Source */}
      <rect x="22" y="42" width="76" height="92" rx="14" fill="#FFFFFF" fillOpacity="0.94" stroke="#643CFF" strokeOpacity="0.28" />
      <rect x="38" y="56" width="44" height="32" rx="9" fill={`url(#${violetId})`} />
      <circle cx="60" cy="72" r="7" stroke="#FFFFFF" strokeWidth="1.8" />
      <path d="M53 72H67M60 65V79" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="34" y="98" width="52" height="5.5" rx="2.75" fill="#2D254D" fillOpacity="0.72" />
      <rect x="40" y="109" width="40" height="4.5" rx="2.25" fill="#643CFF" fillOpacity="0.42" />

      {/* Stage 2: SSRF & Robots Guard */}
      <rect x="112" y="42" width="76" height="92" rx="14" fill="#FFFFFF" fillOpacity="0.94" stroke="#2E5BFF" strokeOpacity="0.28" />
      <rect x="128" y="56" width="44" height="32" rx="9" fill={`url(#${cobaltId})`} />
      <path
        d="M150 63L160 67V73.5C160 79 155.8 82.8 150 84.5C144.2 82.8 140 79 140 73.5V67L150 63Z"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <rect x="124" y="98" width="52" height="5.5" rx="2.75" fill="#2D254D" fillOpacity="0.72" />
      <rect x="130" y="109" width="40" height="4.5" rx="2.25" fill="#2E5BFF" fillOpacity="0.45" />

      {/* Stage 3: Private Staging */}
      <rect x="202" y="42" width="76" height="92" rx="14" fill="#FFFFFF" fillOpacity="0.94" stroke="#643CFF" strokeOpacity="0.28" />
      <rect x="218" y="56" width="44" height="32" rx="9" fill="#ECE6FF" />
      <rect x="226" y="64" width="28" height="4.5" rx="2.25" fill="#643CFF" />
      <rect x="226" y="72" width="22" height="4.5" rx="2.25" fill="#2E5BFF" fillOpacity="0.72" />
      <rect x="226" y="80" width="16" height="4" rx="2" fill="#E13E68" fillOpacity="0.72" />
      <rect x="214" y="98" width="52" height="5.5" rx="2.75" fill="#2D254D" fillOpacity="0.72" />
      <rect x="220" y="109" width="40" height="4.5" rx="2.25" fill="#643CFF" fillOpacity="0.42" />

      {/* Stage 4: Human Approval Gate */}
      <rect x="292" y="42" width="68" height="92" rx="14" fill={`url(#${coralId})`} />
      <circle cx="326" cy="72" r="13" fill="#FFFFFF" fillOpacity="0.2" stroke="#FFFFFF" strokeWidth="1.8" />
      <path d="M320.5 72.5L324.5 76.5L332.5 68.5" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="306" y="98" width="40" height="5.5" rx="2.75" fill="#FFFFFF" fillOpacity="0.9" />
      <rect x="311" y="109" width="30" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.56" />
    </svg>
  );
}

/**
 * Dimensional glyph artwork representing each governed source acquisition method.
 */
export function SourceMethodArtwork({
  method,
  className,
}: {
  method: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `src-m-bg-${uid}`;
  const fgId = `src-m-fg-${uid}`;

  const palette = (() => {
    switch (method) {
      case 'official_api':
      case 'authorized_partner_feed':
        return { bg1: '#EDE9FF', bg2: '#E1EAFF', fg1: '#643CFF', fg2: '#2E5BFF' };
      case 'rss_atom_feed':
        return { bg1: '#E6EEFF', bg2: '#F2EDFF', fg1: '#2E5BFF', fg2: '#643CFF' };
      case 'permitted_public_web_crawler':
        return { bg1: '#FCE9F0', bg2: '#EFEAFF', fg1: '#E13E68', fg2: '#643CFF' };
      default:
        return { bg1: '#F3EEFF', bg2: '#FAF8FF', fg1: '#643CFF', fg2: '#8B6CFF' };
    }
  })();

  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bg1} />
          <stop offset="100%" stopColor={palette.bg2} />
        </linearGradient>
        <linearGradient id={fgId} x1="8" y1="8" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.fg1} />
          <stop offset="100%" stopColor={palette.fg2} />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="44" height="44" rx="13" fill={`url(#${bgId})`} stroke={palette.fg1} strokeOpacity="0.22" />

      {(method === 'official_api' || method === 'authorized_partner_feed') && (
        <>
          <path d="M18 17L12 24L18 31" stroke={`url(#${fgId})`} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M30 17L36 24L30 31" stroke={`url(#${fgId})`} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M26 15L22 33" stroke={`url(#${fgId})`} strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}

      {method === 'rss_atom_feed' && (
        <>
          <circle cx="16" cy="32" r="3" fill={`url(#${fgId})`} />
          <path d="M14 23C20.075 23 25 27.925 25 34" stroke={`url(#${fgId})`} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M14 15C24.493 15 33 23.507 33 34" stroke={`url(#${fgId})`} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}

      {method === 'permitted_public_web_crawler' && (
        <>
          <circle cx="24" cy="24" r="10.5" stroke={`url(#${fgId})`} strokeWidth="2.2" />
          <path d="M14 24H34" stroke={`url(#${fgId})`} strokeWidth="1.8" strokeLinecap="round" />
          <ellipse cx="24" cy="24" rx="5" ry="10.5" stroke={`url(#${fgId})`} strokeWidth="1.8" />
        </>
      )}

      {method !== 'official_api' &&
        method !== 'authorized_partner_feed' &&
        method !== 'rss_atom_feed' &&
        method !== 'permitted_public_web_crawler' && (
          <>
            <rect x="14" y="13" width="20" height="22" rx="4" stroke={`url(#${fgId})`} strokeWidth="2.2" />
            <path d="M19 20H29M19 25H26" stroke={`url(#${fgId})`} strokeWidth="2" strokeLinecap="round" />
            <circle cx="30" cy="30" r="3" fill={`url(#${fgId})`} />
          </>
        )}
    </svg>
  );
}


