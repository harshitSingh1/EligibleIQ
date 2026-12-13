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

/**
 * Dimensional architecture illustration for D06.04 Program & Exam Management Studio:
 * Recurring Program Cycles -> Examination Definitions -> Mapped Career Pathways.
 */
export function ProgramExamStudioHeroArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `pe-hero-bg-${uid}`;
  const violetId = `pe-hero-v-${uid}`;
  const cobaltId = `pe-hero-c-${uid}`;
  const coralId = `pe-hero-r-${uid}`;

  return (
    <svg
      viewBox="0 0 360 176"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="8" x2="352" y2="168" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" stopOpacity="0.14" />
          <stop offset="55%" stopColor="#2E5BFF" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#E13E68" stopOpacity="0.11" />
        </linearGradient>
        <linearGradient id={violetId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5630EB" />
        </linearGradient>
        <linearGradient id={cobaltId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5277FF" />
          <stop offset="100%" stopColor="#2A4CE0" />
        </linearGradient>
        <linearGradient id={coralId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      <rect x="6" y="6" width="348" height="164" rx="22" fill={`url(#${bgId})`} />

      {/* Explicit connecting arcs */}
      <path
        d="M112 88C136 88 134 62 152 62"
        stroke="#643CFF"
        strokeOpacity="0.4"
        strokeWidth="2"
        strokeDasharray="4 4"
      />
      <path
        d="M226 62C246 62 246 92 264 92"
        stroke="#2E5BFF"
        strokeOpacity="0.42"
        strokeWidth="2"
        strokeDasharray="4 4"
      />
      <path
        d="M112 108C170 132 214 132 264 110"
        stroke="#E13E68"
        strokeOpacity="0.34"
        strokeWidth="1.8"
      />

      {/* Node 1: Recurring Program & Explicit Cycles */}
      <rect x="22" y="34" width="94" height="108" rx="16" fill="#FFFFFF" fillOpacity="0.95" stroke="#643CFF" strokeOpacity="0.26" />
      <rect x="34" y="46" width="44" height="28" rx="8" fill={`url(#${violetId})`} />
      <rect x="42" y="55" width="28" height="4" rx="2" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="42" y="62" width="18" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.58" />
      <rect x="34" y="84" width="70" height="6" rx="3" fill="#2A2247" fillOpacity="0.72" />
      <rect x="34" y="96" width="54" height="5" rx="2.5" fill="#643CFF" fillOpacity="0.38" />
      <rect x="34" y="110" width="32" height="18" rx="6" fill="#F3EEFF" stroke="#643CFF" strokeOpacity="0.22" />
      <rect x="70" y="110" width="34" height="18" rx="6" fill="#F3EEFF" stroke="#2E5BFF" strokeOpacity="0.24" />

      {/* Node 2: Examination Definition & Papers */}
      <rect x="148" y="24" width="84" height="92" rx="16" fill="#FFFFFF" fillOpacity="0.96" stroke="#2E5BFF" strokeOpacity="0.28" />
      <circle cx="190" cy="52" r="16" fill={`url(#${cobaltId})`} />
      <path d="M183 52L188 57L198 46" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="162" y="76" width="56" height="5.5" rx="2.75" fill="#2A2247" fillOpacity="0.72" />
      <rect x="168" y="87" width="44" height="4.5" rx="2.25" fill="#2E5BFF" fillOpacity="0.4" />
      <rect x="164" y="98" width="52" height="8" rx="4" fill="#EEF3FF" />

      {/* Node 3: Mapped Opportunities & Passport */}
      <rect x="260" y="54" width="78" height="92" rx="16" fill={`url(#${coralId})`} />
      <rect x="272" y="68" width="36" height="5.5" rx="2.75" fill="#FFFFFF" fillOpacity="0.94" />
      <rect x="272" y="79" width="54" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.58" />
      <rect x="272" y="89" width="44" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.44" />
      <rect x="272" y="106" width="54" height="24" rx="8" fill="#FFFFFF" fillOpacity="0.2" />
      <circle cx="284" cy="118" r="4" fill="#FFFFFF" fillOpacity="0.88" />
      <rect x="293" y="115.5" width="24" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.76" />
    </svg>
  );
}

/**
 * Dimensional glyph for recurring programs and examination categories in D06.04 library cards.
 */
export function ProgramExamEntityArtwork({
  kind,
  className,
}: ArtworkProps & { kind: 'program' | 'nqt' | 'gate' | 'research' | 'entrance' }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `pe-ent-bg-${uid}`;
  const fgId = `pe-ent-fg-${uid}`;

  const palette =
    kind === 'program'
      ? { bg1: '#F3EEFF', bg2: '#E4DAFF', fg1: '#7C5CFF', fg2: '#5630EB' }
      : kind === 'gate'
        ? { bg1: '#ECF2FF', bg2: '#D9E5FF', fg1: '#4F74FF', fg2: '#2A4CE0' }
        : kind === 'nqt'
          ? { bg1: '#FFF0F5', bg2: '#FFDCE7', fg1: '#FF7196', fg2: '#E13E68' }
          : kind === 'research'
            ? { bg1: '#F5EEFF', bg2: '#E7DAFF', fg1: '#8D5CFF', fg2: '#5B2CE0' }
            : { bg1: '#EEF2FF', bg2: '#DFE7FF', fg1: '#5E68FF', fg2: '#3B42D8' };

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

      <rect
        x="2"
        y="2"
        width="44"
        height="44"
        rx="13"
        fill={`url(#${bgId})`}
        stroke={palette.fg1}
        strokeOpacity="0.24"
      />

      {kind === 'program' && (
        <>
          <rect x="13" y="14" width="22" height="20" rx="5" stroke={`url(#${fgId})`} strokeWidth="2.2" />
          <path d="M13 20H35" stroke={`url(#${fgId})`} strokeWidth="2" />
          <path d="M19 11V16M29 11V16" stroke={`url(#${fgId})`} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="20" cy="27" r="2.2" fill={`url(#${fgId})`} />
          <rect x="25" y="25.5" width="6" height="3" rx="1.5" fill={`url(#${fgId})`} />
        </>
      )}

      {kind === 'gate' && (
        <>
          <path d="M24 12L35 18V30L24 36L13 30V18L24 12Z" stroke={`url(#${fgId})`} strokeWidth="2.2" strokeLinejoin="round" />
          <circle cx="24" cy="24" r="4.5" fill={`url(#${fgId})`} />
        </>
      )}

      {kind === 'nqt' && (
        <>
          <rect x="13" y="13" width="22" height="22" rx="6" stroke={`url(#${fgId})`} strokeWidth="2.2" />
          <path d="M18 24L22 28L30 19" stroke={`url(#${fgId})`} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'research' && (
        <>
          <circle cx="24" cy="24" r="9.5" stroke={`url(#${fgId})`} strokeWidth="2.2" />
          <circle cx="24" cy="24" r="3.5" fill={`url(#${fgId})`} />
          <path d="M24 11V14.5M24 33.5V37M11 24H14.5M33.5 24H37" stroke={`url(#${fgId})`} strokeWidth="2" strokeLinecap="round" />
        </>
      )}

      {kind === 'entrance' && (
        <>
          <path d="M14 29L24 14L34 29H14Z" stroke={`url(#${fgId})`} strokeWidth="2.2" strokeLinejoin="round" />
          <circle cx="24" cy="24.5" r="2.4" fill={`url(#${fgId})`} />
        </>
      )}
    </svg>
  );
}

/**
 * Dimensional editorial artwork for D06.05 Moderation & Verification Hub:
 * Side-by-side Evidence Ledger + Sanitized Student Preview -> Verified Seal.
 */
export function ModerationHubHeroArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `mod-hero-bg-${uid}`;
  const violetId = `mod-hero-v-${uid}`;
  const cobaltId = `mod-hero-c-${uid}`;
  const coralId = `mod-hero-r-${uid}`;

  return (
    <svg
      viewBox="0 0 360 172"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="8" x2="352" y2="164" gradientUnits="userSpaceOnUse">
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
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      <rect x="6" y="6" width="348" height="160" rx="22" fill={`url(#${bgId})`} />

      {/* Left sheet: Source Evidence & Audit Checkpoints */}
      <rect x="24" y="28" width="136" height="116" rx="16" fill="#FFFFFF" fillOpacity="0.96" stroke="#643CFF" strokeOpacity="0.26" />
      <rect x="38" y="42" width="66" height="7" rx="3.5" fill={`url(#${violetId})`} />
      <rect x="38" y="57" width="106" height="5" rx="2.5" fill="#2A2247" fillOpacity="0.52" />
      <rect x="38" y="68" width="88" height="5" rx="2.5" fill="#2A2247" fillOpacity="0.32" />

      <rect x="38" y="84" width="108" height="20" rx="7" fill="#F4F0FF" stroke="#643CFF" strokeOpacity="0.18" />
      <circle cx="50" cy="94" r="4.5" fill={`url(#${cobaltId})`} />
      <rect x="61" y="91.5" width="70" height="5" rx="2.5" fill="#2A2247" fillOpacity="0.62" />

      <rect x="38" y="110" width="108" height="20" rx="7" fill="#FFF3F6" stroke="#E13E68" strokeOpacity="0.2" />
      <circle cx="50" cy="120" r="4.5" fill={`url(#${coralId})`} />
      <rect x="61" y="117.5" width="60" height="5" rx="2.5" fill="#2A2247" fillOpacity="0.62" />

      {/* Center bridge */}
      <path d="M164 86H196" stroke="#643CFF" strokeOpacity="0.45" strokeWidth="2" strokeDasharray="4 4" />
      <circle cx="180" cy="86" r="15" fill={`url(#${cobaltId})`} />
      <path d="M174 86L178.5 90.5L187 81.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />

      {/* Right sheet: Sanitized Student Preview */}
      <rect x="200" y="28" width="136" height="116" rx="16" fill={`url(#${violetId})`} />
      <rect x="214" y="42" width="52" height="6" rx="3" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="214" y="55" width="102" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.56" />
      <rect x="214" y="66" width="84" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.42" />
      <rect x="214" y="84" width="108" height="44" rx="10" fill="#FFFFFF" fillOpacity="0.16" />
      <rect x="224" y="96" width="58" height="5.5" rx="2.75" fill="#FFFFFF" fillOpacity="0.9" />
      <rect x="224" y="108" width="84" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.55" />
    </svg>
  );
}

/**
 * Dimensional 44x44 queue emblem for the 5 unified moderation streams.
 */
export function ModerationQueueTypeArtwork({
  kind,
  className,
}: ArtworkProps & {
  kind: 'opportunity' | 'staging' | 'organization' | 'campaign' | 'report';
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `mod-q-bg-${uid}`;
  const fgId = `mod-q-fg-${uid}`;

  const palette =
    kind === 'opportunity'
      ? { bg1: '#F3EEFF', bg2: '#E4DAFF', fg1: '#7C5CFF', fg2: '#5630EB' }
      : kind === 'staging'
        ? { bg1: '#ECF2FF', bg2: '#D8E5FF', fg1: '#4F74FF', fg2: '#2A4CE0' }
        : kind === 'organization'
          ? { bg1: '#F5EEFF', bg2: '#E6DAFF', fg1: '#643CFF', fg2: '#3D27B8' }
          : kind === 'campaign'
            ? { bg1: '#EEF2FF', bg2: '#DCE5FF', fg1: '#5378FF', fg2: '#314CE0' }
            : { bg1: '#FFF0F5', bg2: '#FFDCE7', fg1: '#FF7196', fg2: '#E13E68' };

  return (
    <svg
      viewBox="0 0 44 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bg1} />
          <stop offset="100%" stopColor={palette.bg2} />
        </linearGradient>
        <linearGradient id={fgId} x1="8" y1="8" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.fg1} />
          <stop offset="100%" stopColor={palette.fg2} />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="40"
        height="40"
        rx="12"
        fill={`url(#${bgId})`}
        stroke={palette.fg1}
        strokeOpacity="0.24"
      />

      {kind === 'opportunity' && (
        <>
          <rect x="12" y="13" width="20" height="18" rx="4" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <path d="M17 19H27M17 24H23" stroke={`url(#${fgId})`} strokeWidth="2" strokeLinecap="round" />
        </>
      )}

      {kind === 'staging' && (
        <>
          <circle cx="15" cy="22" r="3.5" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <circle cx="29" cy="22" r="3.5" fill={`url(#${fgId})`} />
          <path d="M19 22H25" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
        </>
      )}

      {kind === 'organization' && (
        <>
          <path d="M22 11L32 15.5V22.5C32 27.8 27.6 31.8 22 33.5C16.4 31.8 12 27.8 12 22.5V15.5L22 11Z" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinejoin="round" />
          <path d="M18.5 22L21 24.5L26 19.5" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'campaign' && (
        <>
          <rect x="12" y="14" width="20" height="17" rx="4" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <path d="M12 20H32M17 11V15M27 11V15" stroke={`url(#${fgId})`} strokeWidth="2" strokeLinecap="round" />
        </>
      )}

      {kind === 'report' && (
        <>
          <path d="M22 12L32 30H12L22 12Z" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinejoin="round" />
          <path d="M22 19V23.5" stroke={`url(#${fgId})`} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="22" cy="27" r="1.4" fill={`url(#${fgId})`} />
        </>
      )}
    </svg>
  );
}

/**
 * Dimensional telemetry illustration for D06.06 Ingestion & Worker Monitoring:
 * Scheduled Windows -> Lease & Idempotency Guard -> Dead-Letter & Material Diff Ledger.
 */
export function WorkerMonitoringHeroArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `wm-hero-bg-${uid}`;
  const violetId = `wm-hero-v-${uid}`;
  const cobaltId = `wm-hero-c-${uid}`;
  const coralId = `wm-hero-r-${uid}`;

  return (
    <svg
      viewBox="0 0 372 172"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="8" x2="364" y2="164" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" stopOpacity="0.14" />
          <stop offset="52%" stopColor="#2E5BFF" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#E13E68" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={violetId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5630EB" />
        </linearGradient>
        <linearGradient id={cobaltId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5277FF" />
          <stop offset="100%" stopColor="#2A4CE0" />
        </linearGradient>
        <linearGradient id={coralId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      <rect x="6" y="6" width="360" height="160" rx="22" fill={`url(#${bgId})`} />

      {/* Connecting telemetry rails */}
      <path d="M126 62H164" stroke="#643CFF" strokeOpacity="0.42" strokeWidth="2" strokeDasharray="4 4" />
      <path d="M126 112H164" stroke="#2E5BFF" strokeOpacity="0.42" strokeWidth="2" strokeDasharray="4 4" />
      <path d="M236 86H268" stroke="#E13E68" strokeOpacity="0.42" strokeWidth="2" strokeDasharray="4 4" />

      {/* Left Column: Ingestion & Worker Execution Streams */}
      <rect x="22" y="28" width="104" height="52" rx="13" fill="#FFFFFF" fillOpacity="0.96" stroke="#643CFF" strokeOpacity="0.26" />
      <rect x="33" y="40" width="26" height="26" rx="8" fill={`url(#${violetId})`} />
      <path d="M40 53L44 49L48 55L53 47" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="67" y="44" width="46" height="5.5" rx="2.75" fill="#2A2247" fillOpacity="0.72" />
      <rect x="67" y="55" width="34" height="4.5" rx="2.25" fill="#643CFF" fillOpacity="0.45" />

      <rect x="22" y="92" width="104" height="52" rx="13" fill="#FFFFFF" fillOpacity="0.96" stroke="#2E5BFF" strokeOpacity="0.26" />
      <rect x="33" y="104" width="26" height="26" rx="8" fill={`url(#${cobaltId})`} />
      <circle cx="46" cy="117" r="6" stroke="#FFFFFF" strokeWidth="1.9" />
      <path d="M46 114V117.5L48.5 119" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="67" y="108" width="44" height="5.5" rx="2.75" fill="#2A2247" fillOpacity="0.72" />
      <rect x="67" y="119" width="36" height="4.5" rx="2.25" fill="#2E5BFF" fillOpacity="0.45" />

      {/* Center Hub: Lease, Checkpoint & Idempotency Guard */}
      <rect x="160" y="34" width="78" height="104" rx="16" fill={`url(#${violetId})`} />
      <circle cx="199" cy="66" r="16" fill="#FFFFFF" fillOpacity="0.18" stroke="#FFFFFF" strokeWidth="1.9" />
      <path d="M193 66.5L197 70.5L205.5 62" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="174" y="94" width="50" height="5.5" rx="2.75" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="180" y="106" width="38" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.56" />
      <rect x="176" y="118" width="46" height="8" rx="4" fill="#FFFFFF" fillOpacity="0.22" />

      {/* Right Column: Dead-Letter Isolation & Material Diffs */}
      <rect x="266" y="28" width="84" height="52" rx="13" fill={`url(#${coralId})`} />
      <rect x="278" y="42" width="44" height="5.5" rx="2.75" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="278" y="53" width="58" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.56" />
      <rect x="278" y="64" width="34" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.34" />

      <rect x="266" y="92" width="84" height="52" rx="13" fill="#FFFFFF" fillOpacity="0.96" stroke="#643CFF" strokeOpacity="0.26" />
      <rect x="278" y="105" width="40" height="5.5" rx="2.75" fill="#643CFF" fillOpacity="0.72" />
      <rect x="278" y="116" width="58" height="4.5" rx="2.25" fill="#2E5BFF" fillOpacity="0.45" />
      <rect x="278" y="126" width="46" height="4.5" rx="2.25" fill="#E13E68" fillOpacity="0.52" />
    </svg>
  );
}

/**
 * Dimensional 40x40 domain emblem for D06.06 monitoring tabs and empty states.
 */
export function MonitoringDomainArtwork({
  kind,
  className,
}: ArtworkProps & {
  kind: 'ingestion' | 'workers' | 'dead_letter' | 'freshness' | 'duplicates' | 'material_changes';
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `wm-dom-bg-${uid}`;
  const fgId = `wm-dom-fg-${uid}`;

  const palette =
    kind === 'ingestion'
      ? { bg1: '#F3EEFF', bg2: '#E4DAFF', fg1: '#7C5CFF', fg2: '#5630EB' }
      : kind === 'workers'
        ? { bg1: '#ECF2FF', bg2: '#D8E5FF', fg1: '#4F74FF', fg2: '#2A4CE0' }
        : kind === 'dead_letter'
          ? { bg1: '#FFF0F5', bg2: '#FFDCE7', fg1: '#FF7196', fg2: '#E13E68' }
          : kind === 'freshness'
            ? { bg1: '#EEF2FF', bg2: '#DCE5FF', fg1: '#5277FF', fg2: '#3B42D8' }
            : kind === 'duplicates'
              ? { bg1: '#F5EEFF', bg2: '#E6DAFF', fg1: '#643CFF', fg2: '#2E5BFF' }
              : { bg1: '#FFF2F6', bg2: '#EFE8FF', fg1: '#E13E68', fg2: '#643CFF' };

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bg1} />
          <stop offset="100%" stopColor={palette.bg2} />
        </linearGradient>
        <linearGradient id={fgId} x1="8" y1="8" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.fg1} />
          <stop offset="100%" stopColor={palette.fg2} />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="11"
        fill={`url(#${bgId})`}
        stroke={palette.fg1}
        strokeOpacity="0.24"
      />

      {kind === 'ingestion' && (
        <path d="M10 22H14.5L17.5 14L22.5 26L25.5 19H30" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {kind === 'workers' && (
        <>
          <circle cx="20" cy="20" r="8" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <path d="M20 15.5V20L23 22" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
        </>
      )}
      {kind === 'dead_letter' && (
        <>
          <path d="M20 11L29 27H11L20 11Z" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinejoin="round" />
          <path d="M20 17.5V21.5" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="20" cy="24.5" r="1.2" fill={`url(#${fgId})`} />
        </>
      )}
      {kind === 'freshness' && (
        <>
          <path d="M28 19A8 8 0 1 1 25.2 12.9" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M26 10.5V14.5H22" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === 'duplicates' && (
        <>
          <rect x="11" y="14" width="12" height="14" rx="3" stroke={`url(#${fgId})`} strokeWidth="2" />
          <rect x="17" y="11" width="12" height="14" rx="3" fill="#FFFFFF" fillOpacity="0.65" stroke={`url(#${fgId})`} strokeWidth="2" />
        </>
      )}
      {kind === 'material_changes' && (
        <>
          <path d="M12 15H24M12 20H28M12 25H21" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="27" cy="25" r="3" fill={`url(#${fgId})`} />
        </>
      )}
    </svg>
  );
}

/**
 * Dimensional identity & tenant architecture illustration for D06.07 Users & Organizations:
 * Student Accounts, Verified Organizations, and Authoritative Admin RBAC separated by clear trust boundaries.
 */
export function PeopleOrgsHeroArtwork({ className }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `po-hero-bg-${uid}`;
  const irisId = `po-hero-iris-${uid}`;
  const blueId = `po-hero-blue-${uid}`;
  const coralId = `po-hero-coral-${uid}`;

  return (
    <svg
      viewBox="0 0 364 168"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="6" x2="358" y2="162" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" stopOpacity="0.14" />
          <stop offset="55%" stopColor="#2E5BFF" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#E13E68" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id={irisId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5630EB" />
        </linearGradient>
        <linearGradient id={blueId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5277FF" />
          <stop offset="100%" stopColor="#2A4CE0" />
        </linearGradient>
        <linearGradient id={coralId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
      </defs>

      <rect x="6" y="6" width="352" height="156" rx="22" fill={`url(#${bgId})`} />

      {/* Trust-boundary connectors */}
      <path d="M114 84H142" stroke="#643CFF" strokeOpacity="0.38" strokeWidth="2" strokeDasharray="4 4" />
      <path d="M222 84H250" stroke="#2E5BFF" strokeOpacity="0.38" strokeWidth="2" strokeDasharray="4 4" />

      {/* Pillar 1: Student Operational Identity */}
      <rect x="22" y="28" width="92" height="112" rx="16" fill="#FFFFFF" fillOpacity="0.96" stroke="#643CFF" strokeOpacity="0.24" />
      <circle cx="68" cy="58" r="16" fill={`url(#${blueId})`} />
      <circle cx="68" cy="53" r="5" fill="#FFFFFF" />
      <path d="M58.5 67C60.5 62.6 64 60.5 68 60.5C72 60.5 75.5 62.6 77.5 67" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      <rect x="38" y="86" width="60" height="5.5" rx="2.75" fill="#181330" fillOpacity="0.72" />
      <rect x="44" y="98" width="48" height="4.5" rx="2.25" fill="#2E5BFF" fillOpacity="0.42" />
      <rect x="40" y="112" width="56" height="14" rx="6" fill="#EEF3FF" />

      {/* Pillar 2: Verified Multi-Tenant Organization */}
      <rect x="140" y="22" width="84" height="124" rx="16" fill={`url(#${irisId})`} />
      <rect x="158" y="38" width="48" height="36" rx="10" fill="#FFFFFF" fillOpacity="0.18" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1.6" />
      <rect x="167" y="48" width="10" height="16" rx="2" fill="#FFFFFF" fillOpacity="0.9" />
      <rect x="181" y="44" width="10" height="20" rx="2" fill="#FFFFFF" fillOpacity="0.65" />
      <rect x="195" y="52" width="6" height="12" rx="1.5" fill="#FFFFFF" fillOpacity="0.45" />
      <rect x="154" y="86" width="56" height="5.5" rx="2.75" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="160" y="98" width="44" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.56" />
      <rect x="156" y="114" width="52" height="16" rx="7" fill="#FFFFFF" fillOpacity="0.22" />

      {/* Pillar 3: Durable Admin RBAC & Audit Seal */}
      <rect x="250" y="28" width="92" height="112" rx="16" fill="#FFFFFF" fillOpacity="0.96" stroke="#E13E68" strokeOpacity="0.26" />
      <path
        d="M296 42L312 48.5V58C312 66.2 305.4 72.4 296 75C286.6 72.4 280 66.2 280 58V48.5L296 42Z"
        fill={`url(#${coralId})`}
      />
      <path d="M290.5 58.5L294.5 62.5L302 54.5" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="266" y="86" width="60" height="5.5" rx="2.75" fill="#181330" fillOpacity="0.72" />
      <rect x="272" y="98" width="48" height="4.5" rx="2.25" fill="#E13E68" fillOpacity="0.45" />
      <rect x="268" y="112" width="56" height="14" rx="6" fill="#FFF1F5" />
    </svg>
  );
}

/**
 * Dimensional 40x40 domain emblem for D06.07 Users & Organizations empty and status states.
 */
export function PeopleDomainEmblem({
  kind,
  className,
}: ArtworkProps & {
  kind: 'students' | 'organizations' | 'admins' | 'history';
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `po-dom-bg-${uid}`;
  const fgId = `po-dom-fg-${uid}`;

  const palette =
    kind === 'students'
      ? { bg1: '#EEF3FF', bg2: '#DCE7FF', fg1: '#4F74FF', fg2: '#2A4CE0' }
      : kind === 'organizations'
        ? { bg1: '#F3EEFF', bg2: '#E4DAFF', fg1: '#7C5CFF', fg2: '#5630EB' }
        : kind === 'admins'
          ? { bg1: '#FFF0F5', bg2: '#FFDCE7', fg1: '#FF7196', fg2: '#E13E68' }
          : { bg1: '#F2EEFF', bg2: '#E2E9FF', fg1: '#643CFF', fg2: '#2E5BFF' };

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bg1} />
          <stop offset="100%" stopColor={palette.bg2} />
        </linearGradient>
        <linearGradient id={fgId} x1="8" y1="8" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.fg1} />
          <stop offset="100%" stopColor={palette.fg2} />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="11"
        fill={`url(#${bgId})`}
        stroke={palette.fg1}
        strokeOpacity="0.24"
      />

      {kind === 'students' && (
        <>
          <circle cx="20" cy="15.5" r="4.2" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <path d="M12 28C13.6 24.2 16.5 22.5 20 22.5C23.5 22.5 26.4 24.2 28 28" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
        </>
      )}
      {kind === 'organizations' && (
        <>
          <rect x="11" y="13" width="18" height="16" rx="3.5" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <path d="M16 18H18M22 18H24M16 23H18M22 23H24" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
        </>
      )}
      {kind === 'admins' && (
        <>
          <path d="M20 10L29 14V20.5C29 25.5 25.1 29.1 20 30.8C14.9 29.1 11 25.5 11 20.5V14L20 10Z" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinejoin="round" />
          <path d="M16.8 20.5L19 22.7L23.5 18" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === 'history' && (
        <>
          <circle cx="20" cy="20" r="8.2" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <path d="M20 15.5V20.2L23.2 22.2" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function AnalyticsAuditHeroArtwork({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const plateGrad = `aa-plate-${uid}`;
  const irisGrad = `aa-iris-${uid}`;
  const blueGrad = `aa-blue-${uid}`;
  const coralGrad = `aa-coral-${uid}`;
  const darkSurface = `aa-dark-${uid}`;

  return (
    <svg
      viewBox="0 0 360 184"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={plateGrad} x1="20" y1="12" x2="340" y2="176" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FAF8FF" />
          <stop offset="100%" stopColor="#EDE6FF" />
        </linearGradient>
        <linearGradient id={irisGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#643CFF" />
        </linearGradient>
        <linearGradient id={blueGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4F74FF" />
          <stop offset="100%" stopColor="#2E5BFF" />
        </linearGradient>
        <linearGradient id={coralGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
        <linearGradient id={darkSurface} x1="204" y1="22" x2="344" y2="162" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E173B" />
          <stop offset="100%" stopColor="#141029" />
        </linearGradient>
      </defs>

      {/* Ambient geometric aura */}
      <circle cx="88" cy="92" r="72" fill="#643CFF" fillOpacity="0.09" />
      <circle cx="282" cy="84" r="68" fill="#2E5BFF" fillOpacity="0.11" />

      {/* Left porcelain analytics plate */}
      <rect
        x="16"
        y="20"
        width="206"
        height="144"
        rx="18"
        fill={`url(#${plateGrad})`}
        stroke="#643CFF"
        strokeOpacity="0.22"
        strokeWidth="1.2"
      />

      {/* Subtle chart baseline grid */}
      <path d="M36 62H202M36 90H202M36 118H202M36 144H202" stroke="#643CFF" strokeOpacity="0.11" strokeDasharray="3 3" />

      {/* Header bar on analytics card */}
      <rect x="36" y="36" width="54" height="7" rx="3.5" fill="#141029" fillOpacity="0.72" />
      <rect x="98" y="36" width="32" height="7" rx="3.5" fill="#643CFF" fillOpacity="0.26" />
      <circle cx="196" cy="39.5" r="4" fill={`url(#${blueGrad})`} />

      {/* Dimensional metric bars */}
      <rect x="44" y="102" width="18" height="42" rx="6" fill={`url(#${irisGrad})`} fillOpacity="0.34" />
      <rect x="72" y="84" width="18" height="60" rx="6" fill={`url(#${irisGrad})`} fillOpacity="0.65" />
      <rect x="100" y="66" width="18" height="78" rx="6" fill={`url(#${irisGrad})`} />
      <rect x="128" y="76" width="18" height="68" rx="6" fill={`url(#${blueGrad})`} />
      <rect x="156" y="96" width="18" height="48" rx="6" fill={`url(#${coralGrad})`} />

      {/* Trend curve across bars */}
      <path
        d="M53 98L81 80L109 62L137 72L165 90"
        stroke="#141029"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="53" cy="98" r="3.5" fill="#FAF8FF" stroke="#643CFF" strokeWidth="2" />
      <circle cx="109" cy="62" r="4" fill="#FAF8FF" stroke="#643CFF" strokeWidth="2.2" />
      <circle cx="137" cy="72" r="3.5" fill="#FAF8FF" stroke="#2E5BFF" strokeWidth="2" />
      <circle cx="165" cy="90" r="3.5" fill="#FAF8FF" stroke="#E13E68" strokeWidth="2" />

      {/* Right midnight-ink append-only audit ledger slab */}
      <rect
        x="198"
        y="30"
        width="146"
        height="136"
        rx="18"
        fill={`url(#${darkSurface})`}
        stroke="#7C5CFF"
        strokeOpacity="0.34"
        strokeWidth="1.2"
      />

      {/* Shield / Seal badge */}
      <path
        d="M225 48L237 53V61.5C237 68 231.9 72.8 225 75C218.1 72.8 213 68 213 61.5V53L225 48Z"
        fill={`url(#${irisGrad})`}
        fillOpacity="0.22"
        stroke="#A48DFF"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M220.6 61.4L223.6 64.4L229.8 58.2"
        stroke="#FAF8FF"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Append-only ledger header lines */}
      <rect x="247" y="53" width="76" height="6.5" rx="3.25" fill="#FAF8FF" fillOpacity="0.88" />
      <rect x="247" y="65" width="48" height="5.5" rx="2.75" fill="#A48DFF" fillOpacity="0.52" />

      {/* Timeline spine & immutable entries */}
      <path d="M225 84V146" stroke="#643CFF" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="3 3" />

      <circle cx="225" cy="94" r="4" fill={`url(#${irisGrad})`} />
      <rect x="237" y="89" width="88" height="10" rx="4" fill="#FFFFFF" fillOpacity="0.1" />
      <rect x="243" y="92.5" width="46" height="3" rx="1.5" fill="#FAF8FF" fillOpacity="0.8" />

      <circle cx="225" cy="117" r="4" fill={`url(#${blueGrad})`} />
      <rect x="237" y="112" width="88" height="10" rx="4" fill="#FFFFFF" fillOpacity="0.1" />
      <rect x="243" y="115.5" width="58" height="3" rx="1.5" fill="#9BB5FF" fillOpacity="0.85" />

      <circle cx="225" cy="140" r="4" fill={`url(#${coralGrad})`} />
      <rect x="237" y="135" width="88" height="10" rx="4" fill="#FFFFFF" fillOpacity="0.1" />
      <rect x="243" y="138.5" width="38" height="3" rx="1.5" fill="#FF9BB4" fillOpacity="0.9" />
    </svg>
  );
}

export function AnalyticsDomainEmblem({
  kind,
  className,
}: {
  kind: 'catalogue' | 'discovery' | 'operations' | 'audit';
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `ade-bg-${kind}-${uid}`;
  const fgId = `ade-fg-${kind}-${uid}`;

  const palette =
    kind === 'catalogue'
      ? { bg1: '#F3EEFF', bg2: '#E5DCFF', fg1: '#7C5CFF', fg2: '#5630EB' }
      : kind === 'discovery'
        ? { bg1: '#EEF3FF', bg2: '#DCE7FF', fg1: '#4F74FF', fg2: '#2A4CE0' }
        : kind === 'operations'
          ? { bg1: '#FFF0F5', bg2: '#FFDCE7', fg1: '#FF7196', fg2: '#E13E68' }
          : { bg1: '#F1EEFF', bg2: '#E1E7FF', fg1: '#643CFF', fg2: '#141029' };

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bg1} />
          <stop offset="100%" stopColor={palette.bg2} />
        </linearGradient>
        <linearGradient id={fgId} x1="8" y1="8" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.fg1} />
          <stop offset="100%" stopColor={palette.fg2} />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="11"
        fill={`url(#${bgId})`}
        stroke={palette.fg1}
        strokeOpacity="0.24"
      />

      {kind === 'catalogue' && (
        <>
          <rect x="11" y="21" width="4.5" height="8" rx="1.8" fill={`url(#${fgId})`} fillOpacity="0.45" />
          <rect x="17.8" y="16" width="4.5" height="13" rx="1.8" fill={`url(#${fgId})`} fillOpacity="0.75" />
          <rect x="24.5" y="11" width="4.5" height="18" rx="1.8" fill={`url(#${fgId})`} />
        </>
      )}
      {kind === 'discovery' && (
        <>
          <circle cx="18.5" cy="18.5" r="6.5" stroke={`url(#${fgId})`} strokeWidth="2.1" />
          <path d="M23.5 23.5L28.5 28.5" stroke={`url(#${fgId})`} strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="18.5" cy="18.5" r="2.2" fill={`url(#${fgId})`} />
        </>
      )}
      {kind === 'operations' && (
        <>
          <path
            d="M10.5 21H15L17.8 14.5L22.2 26L25 21H29.5"
            stroke={`url(#${fgId})`}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {kind === 'audit' && (
        <>
          <path
            d="M20 10.5L28.5 14V20.4C28.5 25.1 24.8 28.5 20 30.2C15.2 28.5 11.5 25.1 11.5 20.4V14L20 10.5Z"
            stroke={`url(#${fgId})`}
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          <path d="M16.5 20.4L19 22.8L23.8 17.8" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

export function AdminSettingsHeroArtwork({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const plateGrad = `cfg-plate-${uid}`;
  const irisGrad = `cfg-iris-${uid}`;
  const blueGrad = `cfg-blue-${uid}`;
  const coralGrad = `cfg-coral-${uid}`;
  const darkSlate = `cfg-dark-${uid}`;

  return (
    <svg
      viewBox="0 0 360 184"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={plateGrad} x1="16" y1="12" x2="230" y2="170" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FAF8FF" />
          <stop offset="100%" stopColor="#EDE6FF" />
        </linearGradient>
        <linearGradient id={irisGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#643CFF" />
        </linearGradient>
        <linearGradient id={blueGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4F74FF" />
          <stop offset="100%" stopColor="#2E5BFF" />
        </linearGradient>
        <linearGradient id={coralGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7196" />
          <stop offset="100%" stopColor="#E13E68" />
        </linearGradient>
        <linearGradient id={darkSlate} x1="200" y1="20" x2="344" y2="168" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D163A" />
          <stop offset="100%" stopColor="#141029" />
        </linearGradient>
      </defs>

      <circle cx="96" cy="94" r="72" fill="#643CFF" fillOpacity="0.09" />
      <circle cx="282" cy="88" r="66" fill="#2E5BFF" fillOpacity="0.1" />

      {/* Left precision policy dial board */}
      <rect
        x="16"
        y="22"
        width="206"
        height="142"
        rx="18"
        fill={`url(#${plateGrad})`}
        stroke="#643CFF"
        strokeOpacity="0.22"
        strokeWidth="1.2"
      />

      {/* Top slider row (Freshness cadence) */}
      <rect x="34" y="42" width="170" height="28" rx="9" fill="#FFFFFF" stroke="#643CFF" strokeOpacity="0.14" />
      <rect x="46" y="53" width="96" height="6" rx="3" fill="#EAE4FF" />
      <rect x="46" y="53" width="58" height="6" rx="3" fill={`url(#${irisGrad})`} />
      <circle cx="104" cy="56" r="6.5" fill="#FAF8FF" stroke="#643CFF" strokeWidth="2.2" />
      <rect x="152" y="52.5" width="38" height="7" rx="3.5" fill="#141029" fillOpacity="0.14" />

      {/* Middle slider row (Worker throughput bounds) */}
      <rect x="34" y="80" width="170" height="28" rx="9" fill="#FFFFFF" stroke="#2E5BFF" strokeOpacity="0.16" />
      <rect x="46" y="91" width="96" height="6" rx="3" fill="#E3EBFF" />
      <rect x="46" y="91" width="74" height="6" rx="3" fill={`url(#${blueGrad})`} />
      <circle cx="120" cy="94" r="6.5" fill="#FAF8FF" stroke="#2E5BFF" strokeWidth="2.2" />
      <rect x="152" y="90.5" width="38" height="7" rx="3.5" fill="#2E5BFF" fillOpacity="0.2" />

      {/* Bottom locked safeguard rail (Monetization & Self-approval lock) */}
      <rect x="34" y="118" width="170" height="30" rx="9" fill="#FFF3F7" stroke="#E13E68" strokeOpacity="0.22" />
      <path
        d="M50 130.5V128.5C50 126.5 51.6 125 53.5 125C55.4 125 57 126.5 57 128.5V130.5M48 130.5H59V139.5H48V130.5Z"
        stroke="#E13E68"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <rect x="69" y="129.5" width="76" height="6" rx="3" fill="#E13E68" fillOpacity="0.72" />
      <rect x="156" y="127" width="36" height="12" rx="6" fill={`url(#${coralGrad})`} />
      <rect x="164" y="131.5" width="20" height="3" rx="1.5" fill="#FFFFFF" fillOpacity="0.92" />

      {/* Right midnight-ink versioning & safeguard vault slab */}
      <rect
        x="198"
        y="30"
        width="146"
        height="136"
        rx="18"
        fill={`url(#${darkSlate})`}
        stroke="#7C5CFF"
        strokeOpacity="0.34"
        strokeWidth="1.2"
      />

      {/* Shield vault lock emblem */}
      <path
        d="M271 48L291 56V69C291 79.5 282.8 87.2 271 91C259.2 87.2 251 79.5 251 69V56L271 48Z"
        fill={`url(#${irisGrad})`}
        fillOpacity="0.24"
        stroke="#A48DFF"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M264.5 69.5L269 74L278 64.5"
        stroke="#FAF8FF"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Version tag & revision ledger lines */}
      <rect x="220" y="106" width="102" height="12" rx="6" fill="#FFFFFF" fillOpacity="0.1" />
      <circle cx="231" cy="112" r="3" fill={`url(#${blueGrad})`} />
      <rect x="240" y="110" width="66" height="4" rx="2" fill="#FAF8FF" fillOpacity="0.82" />

      <rect x="220" y="126" width="102" height="12" rx="6" fill="#FFFFFF" fillOpacity="0.08" />
      <circle cx="231" cy="132" r="3" fill={`url(#${irisGrad})`} />
      <rect x="240" y="130" width="54" height="4" rx="2" fill="#B5A4FF" fillOpacity="0.82" />

      <rect x="220" y="145" width="76" height="6" rx="3" fill="#E13E68" fillOpacity="0.55" />
    </svg>
  );
}

export function SettingsDomainEmblem({
  kind,
  className,
}: {
  kind: 'catalogue' | 'ingestion' | 'communications' | 'infrastructure' | 'governance';
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `sde-bg-${kind}-${uid}`;
  const fgId = `sde-fg-${kind}-${uid}`;

  const palette =
    kind === 'catalogue'
      ? { bg1: '#F3EEFF', bg2: '#E4DAFF', fg1: '#7C5CFF', fg2: '#5630EB' }
      : kind === 'ingestion'
        ? { bg1: '#EEF3FF', bg2: '#DCE7FF', fg1: '#4F74FF', fg2: '#2A4CE0' }
        : kind === 'communications'
          ? { bg1: '#F4F0FF', bg2: '#E8EEFF', fg1: '#643CFF', fg2: '#2E5BFF' }
          : kind === 'infrastructure'
            ? { bg1: '#EEF2FF', bg2: '#E2E8FF', fg1: '#2E5BFF', fg2: '#141029' }
            : { bg1: '#FFF0F5', bg2: '#FFDCE7', fg1: '#FF7196', fg2: '#E13E68' };

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bg1} />
          <stop offset="100%" stopColor={palette.bg2} />
        </linearGradient>
        <linearGradient id={fgId} x1="8" y1="8" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.fg1} />
          <stop offset="100%" stopColor={palette.fg2} />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="11"
        fill={`url(#${bgId})`}
        stroke={palette.fg1}
        strokeOpacity="0.24"
      />

      {kind === 'catalogue' && (
        <>
          <rect x="12" y="12" width="16" height="16" rx="4" stroke={`url(#${fgId})`} strokeWidth="2" />
          <path d="M16 20L19 23L24.5 17" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === 'ingestion' && (
        <>
          <path d="M13 15H27M13 20H27M13 25H27" stroke={`url(#${fgId})`} strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="17" cy="15" r="2.2" fill="#FFFFFF" stroke={`url(#${fgId})`} strokeWidth="1.8" />
          <circle cx="24" cy="20" r="2.2" fill="#FFFFFF" stroke={`url(#${fgId})`} strokeWidth="1.8" />
          <circle cx="19" cy="25" r="2.2" fill="#FFFFFF" stroke={`url(#${fgId})`} strokeWidth="1.8" />
        </>
      )}
      {kind === 'communications' && (
        <>
          <path d="M20 11C16.7 11 14 13.7 14 17V22L11.8 25.2H28.2L26 22V17C26 13.7 23.3 11 20 11Z" stroke={`url(#${fgId})`} strokeWidth="2" strokeLinejoin="round" />
          <path d="M17.8 27.2C18.4 28.4 19.2 29 20 29C20.8 29 21.6 28.4 22.2 27.2" stroke={`url(#${fgId})`} strokeWidth="2" strokeLinecap="round" />
        </>
      )}
      {kind === 'infrastructure' && (
        <>
          <rect x="11" y="12" width="18" height="6.5" rx="2.5" stroke={`url(#${fgId})`} strokeWidth="1.9" />
          <rect x="11" y="21.5" width="18" height="6.5" rx="2.5" stroke={`url(#${fgId})`} strokeWidth="1.9" />
          <circle cx="25" cy="15.2" r="1.3" fill={`url(#${fgId})`} />
          <circle cx="25" cy="24.7" r="1.3" fill={`url(#${fgId})`} />
        </>
      )}
      {kind === 'governance' && (
        <>
          <path
            d="M20 10.5L28 13.8V20C28 24.8 24.6 28.2 20 30C15.4 28.2 12 24.8 12 20V13.8L20 10.5Z"
            stroke={`url(#${fgId})`}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="17" y="19" width="6" height="5.2" rx="1.4" stroke={`url(#${fgId})`} strokeWidth="1.8" />
          <path d="M18.2 19V17.4C18.2 16.4 19 15.6 20 15.6C21 15.6 21.8 16.4 21.8 17.4V19" stroke={`url(#${fgId})`} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
