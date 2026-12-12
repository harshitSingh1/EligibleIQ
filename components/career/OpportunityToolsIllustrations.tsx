'use client';

import React, { useId } from 'react';
import type { CollectionArtworkKind } from '@/lib/discovery/opportunity-tools';

/**
 * Bespoke dimensional vector scenes for D03.04 Opportunity Calendar,
 * D03.05 Opportunity Collections, and D03.06 Opportunity Comparison.
 * Zero decorative green; adapts smoothly across Light and Dark surfaces.
 */
export function CalendarHeroVector() {
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      viewBox="0 0 480 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-hidden="true"
      className="w-full h-auto max-w-[460px] select-none"
    >
      <defs>
        <radialGradient id={`${uid}-indigo`} cx="35%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#F3EEFF" />
          <stop offset="46%" stopColor="#5D3CEB" />
          <stop offset="100%" stopColor="#26136B" />
        </radialGradient>
        <radialGradient id={`${uid}-coral`} cx="32%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#FFE9F0" />
          <stop offset="48%" stopColor="#E11D48" />
          <stop offset="100%" stopColor="#881337" />
        </radialGradient>
        <radialGradient id={`${uid}-amber`} cx="32%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#FFF4D8" />
          <stop offset="48%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#9A3412" />
        </radialGradient>
        <linearGradient id={`${uid}-cobalt`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1E40AF" />
        </linearGradient>
        <filter id={`${uid}-shadow`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="18" stdDeviation="15" floodColor="#180F44" floodOpacity="0.22" />
        </filter>
      </defs>

      <ellipse
        cx="242"
        cy="182"
        rx="186"
        ry="112"
        transform="rotate(-11 242 182)"
        stroke="var(--opp-accent)"
        strokeWidth="1.6"
        strokeDasharray="6 8"
        opacity="0.34"
      />
      <ellipse
        cx="242"
        cy="182"
        rx="132"
        ry="76"
        transform="rotate(13 242 182)"
        stroke="var(--opp-accent)"
        strokeWidth="1.2"
        opacity="0.22"
      />

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="84"
          y="78"
          width="268"
          height="218"
          rx="30"
          transform="rotate(-4 218 187)"
          fill="var(--opp-soft)"
          stroke="var(--opp-border)"
          strokeWidth="1.5"
        />
        <rect
          x="104"
          y="64"
          width="268"
          height="220"
          rx="28"
          fill="var(--opp-card)"
          stroke="var(--opp-border)"
          strokeWidth="1.6"
        />

        <path
          d="M 104 92 C 104 76.5 116.5 64 132 64 H 344 C 359.5 64 372 76.5 372 92 V 116 H 104 V 92 Z"
          fill={`url(#${uid}-indigo)`}
        />
        <rect x="156" y="48" width="16" height="32" rx="8" fill="#FFFFFF" stroke="#4328BD" strokeWidth="2.5" />
        <rect x="304" y="48" width="16" height="32" rx="8" fill="#FFFFFF" stroke="#4328BD" strokeWidth="2.5" />
        <rect x="134" y="84" width="108" height="12" rx="6" fill="#FFFFFF" opacity="0.92" />

        <rect x="130" y="138" width="44" height="36" rx="10" fill="var(--opp-soft)" />
        <rect x="186" y="138" width="44" height="36" rx="10" fill={`url(#${uid}-cobalt)`} />
        <circle cx="208" cy="156" r="6" fill="#FFFFFF" />
        <rect x="242" y="138" width="44" height="36" rx="10" fill="var(--opp-soft)" />
        <rect x="298" y="138" width="44" height="36" rx="10" fill="var(--opp-soft)" />

        <rect x="130" y="186" width="44" height="36" rx="10" fill="var(--opp-soft)" />
        <rect x="186" y="186" width="44" height="36" rx="10" fill="var(--opp-soft)" />
        <rect x="242" y="186" width="44" height="36" rx="10" fill={`url(#${uid}-coral)`} />
        <path d="M 256 204 L 262 210 L 273 198" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="298" y="186" width="44" height="36" rx="10" fill="var(--opp-soft)" />

        <rect x="130" y="234" width="100" height="24" rx="10" fill="var(--opp-soft)" />
        <rect x="242" y="234" width="100" height="24" rx="10" fill="var(--opp-soft)" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <circle cx="386" cy="112" r="36" fill={`url(#${uid}-coral)`} />
        <ellipse cx="375" cy="97" rx="13" ry="7" transform="rotate(-25 375 97)" fill="#FFFFFF" opacity="0.36" />
        <path d="M 386 98 V 113 L 397 120" stroke="#FFFFFF" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <circle cx="88" cy="238" r="28" fill={`url(#${uid}-amber)`} />
        <ellipse cx="80" cy="227" rx="10" ry="5" transform="rotate(-26 80 227)" fill="#FFFFFF" opacity="0.42" />
        <path d="M 88 227 L 91.5 234 L 99 235 L 93.5 240.5 L 95 248 L 88 244 L 81 248 L 82.5 240.5 L 77 235 L 84.5 234 Z" fill="#FFFFFF" />
      </g>
    </svg>
  );
}

export function CollectionsHeroVector() {
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      viewBox="0 0 480 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-hidden="true"
      className="w-full h-auto max-w-[460px] select-none"
    >
      <defs>
        <linearGradient id={`${uid}-card-a`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6D4AFF" />
          <stop offset="100%" stopColor="#321899" />
        </linearGradient>
        <linearGradient id={`${uid}-card-b`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <radialGradient id={`${uid}-rose`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFE6F0" />
          <stop offset="50%" stopColor="#F43F5E" />
          <stop offset="100%" stopColor="#881337" />
        </radialGradient>
        <radialGradient id={`${uid}-amber`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFF5DB" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#9A3412" />
        </radialGradient>
        <filter id={`${uid}-shadow`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="18" stdDeviation="14" floodColor="#15103B" floodOpacity="0.22" />
        </filter>
      </defs>

      <circle
        cx="244"
        cy="182"
        r="142"
        stroke="var(--opp-accent)"
        strokeWidth="1.6"
        strokeDasharray="7 9"
        opacity="0.34"
      />
      <circle
        cx="244"
        cy="182"
        r="102"
        stroke="var(--opp-accent)"
        strokeWidth="1.2"
        opacity="0.2"
      />

      <g filter={`url(#${uid}-shadow)`} transform="rotate(-11 196 188)">
        <rect x="116" y="74" width="184" height="218" rx="28" fill={`url(#${uid}-card-b)`} />
        <rect x="142" y="104" width="76" height="10" rx="5" fill="#FFFFFF" opacity="0.85" />
        <rect x="142" y="124" width="112" height="7" rx="3.5" fill="#FFFFFF" opacity="0.45" />
      </g>

      <g filter={`url(#${uid}-shadow)`} transform="rotate(8 272 184)">
        <rect x="184" y="70" width="184" height="218" rx="28" fill={`url(#${uid}-card-a)`} />
        <rect x="210" y="100" width="84" height="10" rx="5" fill="#FFFFFF" opacity="0.88" />
        <rect x="210" y="120" width="118" height="7" rx="3.5" fill="#FFFFFF" opacity="0.45" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="138"
          y="78"
          width="208"
          height="220"
          rx="30"
          fill="var(--opp-card)"
          stroke="var(--opp-border)"
          strokeWidth="1.8"
        />
        <rect x="164" y="104" width="96" height="10" rx="5" fill="var(--opp-accent)" opacity="0.9" />
        <rect x="164" y="122" width="144" height="7" rx="3.5" fill="var(--opp-border)" />

        <rect x="164" y="148" width="156" height="52" rx="16" fill="var(--opp-soft)" />
        <circle cx="192" cy="174" r="14" fill={`url(#${uid}-rose)`} />
        <rect x="216" y="165" width="78" height="8" rx="4" fill="var(--opp-accent)" opacity="0.78" />
        <rect x="216" y="179" width="52" height="6" rx="3" fill="var(--opp-border)" />

        <rect x="164" y="212" width="156" height="52" rx="16" fill="var(--opp-soft)" />
        <circle cx="192" cy="238" r="14" fill={`url(#${uid}-amber)`} />
        <rect x="216" y="229" width="86" height="8" rx="4" fill="#D97706" opacity="0.82" />
        <rect x="216" y="243" width="60" height="6" rx="3" fill="var(--opp-border)" />
      </g>

      <circle cx="384" cy="112" r="24" fill={`url(#${uid}-rose)`} />
      <ellipse cx="377" cy="103" rx="8" ry="4.5" transform="rotate(-24 377 103)" fill="#FFFFFF" opacity="0.42" />
      <circle cx="96" cy="244" r="20" fill={`url(#${uid}-amber)`} />
      <ellipse cx="90" cy="236" rx="7" ry="4" transform="rotate(-24 90 236)" fill="#FFFFFF" opacity="0.42" />
    </svg>
  );
}

export function ComparisonHeroVector() {
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      viewBox="0 0 480 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-hidden="true"
      className="w-full h-auto max-w-[460px] select-none"
    >
      <defs>
        <radialGradient id={`${uid}-prism`} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#EEF4FF" />
          <stop offset="48%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </radialGradient>
        <radialGradient id={`${uid}-violet`} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#F4EEFF" />
          <stop offset="48%" stopColor="#6D4AFF" />
          <stop offset="100%" stopColor="#2E1065" />
        </radialGradient>
        <radialGradient id={`${uid}-amber`} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFF5D6" />
          <stop offset="48%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#9A3412" />
        </radialGradient>
        <filter id={`${uid}-shadow`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="18" stdDeviation="14" floodColor="#0F1C47" floodOpacity="0.22" />
        </filter>
      </defs>

      <line x1="68" y1="184" x2="412" y2="184" stroke="var(--opp-accent)" strokeWidth="2" strokeDasharray="6 8" opacity="0.35" />

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="64"
          y="78"
          width="154"
          height="214"
          rx="26"
          fill="var(--opp-card)"
          stroke="var(--opp-border)"
          strokeWidth="1.6"
        />
        <rect x="86" y="102" width="110" height="36" rx="12" fill={`url(#${uid}-violet)`} />
        <rect x="98" y="116" width="66" height="8" rx="4" fill="#FFFFFF" opacity="0.92" />

        <rect x="86" y="154" width="110" height="28" rx="10" fill="var(--opp-soft)" />
        <circle cx="102" cy="168" r="6" fill="#6D4AFF" />
        <rect x="116" y="164" width="64" height="8" rx="4" fill="var(--opp-accent)" opacity="0.72" />

        <rect x="86" y="194" width="110" height="28" rx="10" fill="var(--opp-soft)" />
        <circle cx="102" cy="208" r="6" fill="#D97706" />
        <rect x="116" y="204" width="52" height="8" rx="4" fill="#D97706" opacity="0.72" />

        <rect x="86" y="234" width="110" height="28" rx="10" fill="var(--opp-soft)" />
        <circle cx="102" cy="248" r="6" fill="#2563EB" />
        <rect x="116" y="244" width="68" height="8" rx="4" fill="#2563EB" opacity="0.72" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="262"
          y="68"
          width="154"
          height="224"
          rx="26"
          fill="var(--opp-card)"
          stroke="var(--opp-border)"
          strokeWidth="1.6"
        />
        <rect x="284" y="92" width="110" height="36" rx="12" fill={`url(#${uid}-prism)`} />
        <rect x="296" y="106" width="74" height="8" rx="4" fill="#FFFFFF" opacity="0.92" />

        <rect x="284" y="144" width="110" height="28" rx="10" fill="var(--opp-soft)" />
        <circle cx="300" cy="158" r="6" fill="#2563EB" />
        <rect x="314" y="154" width="68" height="8" rx="4" fill="#2563EB" opacity="0.76" />

        <rect x="284" y="184" width="110" height="28" rx="10" fill="var(--opp-soft)" />
        <circle cx="300" cy="198" r="6" fill="#E11D48" />
        <rect x="314" y="194" width="56" height="8" rx="4" fill="#E11D48" opacity="0.72" />

        <rect x="284" y="224" width="110" height="28" rx="10" fill="var(--opp-soft)" />
        <circle cx="300" cy="238" r="6" fill="#6D4AFF" />
        <rect x="314" y="234" width="62" height="8" rx="4" fill="#6D4AFF" opacity="0.74" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <circle cx="240" cy="184" r="34" fill={`url(#${uid}-amber)`} stroke="#FFFFFF" strokeWidth="3.5" />
        <ellipse cx="229" cy="171" rx="11" ry="6" transform="rotate(-24 229 171)" fill="#FFFFFF" opacity="0.4" />
        <path
          d="M 227 178 H 253 M 246 171 L 253 178 L 246 185 M 253 190 H 227 M 234 183 L 227 190 L 234 197"
          stroke="#FFFFFF"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

/**
 * Bespoke dimensional miniature artwork for each Editorial Collection card.
 */
export function CollectionArtwork({ kind }: { kind: CollectionArtworkKind }) {
  const uid = useId().replace(/:/g, '');

  if (kind === 'launchpad') {
    return (
      <svg viewBox="0 0 140 96" fill="none" aria-hidden="true" className="w-[120px] h-[82px] shrink-0">
        <defs>
          <linearGradient id={`${uid}-lp`} x1="0" y1="0" x2="140" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FB7185" />
            <stop offset="100%" stopColor="#BE123C" />
          </linearGradient>
        </defs>
        <rect x="14" y="58" width="32" height="26" rx="8" fill="currentColor" opacity="0.16" />
        <rect x="52" y="42" width="32" height="42" rx="8" fill="currentColor" opacity="0.28" />
        <rect x="90" y="22" width="36" height="62" rx="10" fill={`url(#${uid}-lp)`} />
        <circle cx="108" cy="40" r="9" fill="#FFFFFF" opacity="0.92" />
        <path d="M 24 44 L 68 24 L 106 12" stroke={`url(#${uid}-lp)`} strokeWidth="3.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'gov-tech') {
    return (
      <svg viewBox="0 0 140 96" fill="none" aria-hidden="true" className="w-[120px] h-[82px] shrink-0">
        <defs>
          <linearGradient id={`${uid}-gt`} x1="0" y1="0" x2="140" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
        </defs>
        <path d="M 24 78 H 116" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.3" />
        <rect x="30" y="42" width="14" height="34" rx="4" fill="currentColor" opacity="0.2" />
        <rect x="63" y="42" width="14" height="34" rx="4" fill="currentColor" opacity="0.28" />
        <rect x="96" y="42" width="14" height="34" rx="4" fill="currentColor" opacity="0.2" />
        <path d="M 22 42 L 70 16 L 118 42 Z" fill={`url(#${uid}-gt)`} />
        <circle cx="104" cy="24" r="12" fill="#F59E0B" />
      </svg>
    );
  }

  if (kind === 'fresher') {
    return (
      <svg viewBox="0 0 140 96" fill="none" aria-hidden="true" className="w-[120px] h-[82px] shrink-0">
        <defs>
          <linearGradient id={`${uid}-fr`} x1="0" y1="0" x2="140" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7C5CFF" />
            <stop offset="100%" stopColor="#4324B8" />
          </linearGradient>
        </defs>
        <circle cx="70" cy="50" r="34" stroke="currentColor" strokeWidth="2" strokeDasharray="5 6" opacity="0.28" />
        <path d="M 26 70 C 48 68, 56 26, 98 24" stroke={`url(#${uid}-fr)`} strokeWidth="5" strokeLinecap="round" />
        <circle cx="102" cy="24" r="14" fill={`url(#${uid}-fr)`} />
        <circle cx="32" cy="68" r="9" fill="#F59E0B" />
      </svg>
    );
  }

  if (kind === 'open-source') {
    return (
      <svg viewBox="0 0 140 96" fill="none" aria-hidden="true" className="w-[120px] h-[82px] shrink-0">
        <defs>
          <linearGradient id={`${uid}-os`} x1="0" y1="0" x2="140" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#6D4AFF" />
          </linearGradient>
        </defs>
        <path d="M 38 24 V 72 M 38 48 C 68 48, 72 28, 102 28 M 38 48 C 68 48, 72 68, 102 68" stroke={`url(#${uid}-os)`} strokeWidth="4" strokeLinecap="round" />
        <circle cx="38" cy="24" r="11" fill="#2563EB" />
        <circle cx="38" cy="72" r="11" fill="#6D4AFF" />
        <circle cx="102" cy="28" r="11" fill="#F59E0B" />
        <circle cx="102" cy="68" r="11" fill="#E11D48" />
      </svg>
    );
  }

  if (kind === 'funding') {
    return (
      <svg viewBox="0 0 140 96" fill="none" aria-hidden="true" className="w-[120px] h-[82px] shrink-0">
        <defs>
          <linearGradient id={`${uid}-fn`} x1="0" y1="0" x2="140" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#C2410C" />
          </linearGradient>
        </defs>
        <rect x="26" y="34" width="62" height="44" rx="14" fill="currentColor" opacity="0.16" />
        <circle cx="84" cy="46" r="28" fill={`url(#${uid}-fn)`} />
        <circle cx="84" cy="46" r="17" stroke="#FFFFFF" strokeWidth="2.5" strokeDasharray="4 4" opacity="0.85" />
        <path d="M 78 40 H 90 M 78 46 H 89 M 82 40 C 87 40, 87 47, 81 47 L 89 54" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 140 96" fill="none" aria-hidden="true" className="w-[120px] h-[82px] shrink-0">
      <defs>
        <linearGradient id={`${uid}-rs`} x1="0" y1="0" x2="140" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6D4AFF" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="48" rx="44" ry="18" transform="rotate(-24 70 48)" stroke={`url(#${uid}-rs)`} strokeWidth="3" />
      <ellipse cx="70" cy="48" rx="44" ry="18" transform="rotate(24 70 48)" stroke="#3B82F6" strokeWidth="2.5" opacity="0.7" />
      <circle cx="70" cy="48" r="14" fill={`url(#${uid}-rs)`} />
      <circle cx="104" cy="30" r="6" fill="#F59E0B" />
      <circle cx="36" cy="64" r="6" fill="#F43F5E" />
    </svg>
  );
}
