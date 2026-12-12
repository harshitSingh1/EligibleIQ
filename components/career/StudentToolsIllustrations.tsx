'use client';

import React, { useId } from 'react';

/**
 * Bespoke dimensional vector scenes for D03.01 Career Pathways and
 * D03.02 Eligibility Explorer.
 * Zero decorative green; respects prefers-reduced-motion via CSS modules.
 */
export function CareerPathwaysHeroVector() {
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      viewBox="0 0 480 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-hidden="true"
      className="w-full h-auto max-w-[480px] select-none"
    >
      <defs>
        <radialGradient id={`${uid}-core`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#F5EEFF" />
          <stop offset="44%" stopColor="#6D4AFF" />
          <stop offset="100%" stopColor="#27146E" />
        </radialGradient>
        <radialGradient id={`${uid}-amber`} cx="32%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#FFF2D6" />
          <stop offset="48%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#9A3412" />
        </radialGradient>
        <radialGradient id={`${uid}-cobalt`} cx="32%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#E6F0FF" />
          <stop offset="48%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </radialGradient>
        <linearGradient id={`${uid}-beam-1`} x1="168" y1="184" x2="360" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
        <linearGradient id={`${uid}-beam-2`} x1="168" y1="184" x2="380" y2="184" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FB923C" />
        </linearGradient>
        <linearGradient id={`${uid}-beam-3`} x1="168" y1="184" x2="360" y2="280" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6D4AFF" />
          <stop offset="100%" stopColor="#3B82F6" />
        </linearGradient>
        <filter id={`${uid}-shadow`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="16" stdDeviation="14" floodColor="#1A1042" floodOpacity="0.22" />
        </filter>
      </defs>

      <ellipse
        cx="236"
        cy="184"
        rx="198"
        ry="116"
        transform="rotate(-12 236 184)"
        stroke="var(--tool-accent)"
        strokeWidth="1.6"
        strokeDasharray="6 8"
        opacity="0.34"
      />
      <ellipse
        cx="236"
        cy="184"
        rx="142"
        ry="78"
        transform="rotate(14 236 184)"
        stroke="var(--tool-accent)"
        strokeWidth="1.25"
        opacity="0.22"
      />

      <path
        d="M 152 184 C 228 184, 240 88, 332 88"
        stroke={`url(#${uid}-beam-1)`}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M 152 184 C 236 184, 256 184, 344 184"
        stroke={`url(#${uid}-beam-2)`}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M 152 184 C 228 184, 240 280, 332 280"
        stroke={`url(#${uid}-beam-3)`}
        strokeWidth="3.5"
        strokeLinecap="round"
      />

      <path
        d="M 152 184 C 228 184, 240 88, 332 88"
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeDasharray="4 10"
        opacity="0.6"
      />
      <path
        d="M 152 184 C 228 184, 240 280, 332 280"
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeDasharray="4 10"
        opacity="0.55"
      />

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="44"
          y="108"
          width="116"
          height="152"
          rx="28"
          transform="rotate(-6 102 184)"
          fill="var(--tool-card)"
          stroke="var(--tool-border)"
          strokeWidth="1.6"
        />
        <circle cx="104" cy="176" r="42" fill={`url(#${uid}-core)`} />
        <ellipse
          cx="90"
          cy="158"
          rx="15"
          ry="8"
          transform="rotate(-28 90 158)"
          fill="#FFFFFF"
          opacity="0.38"
        />
        <path d="M 78 172 L 104 160 L 130 172 L 104 184 Z" fill="#FFFFFF" opacity="0.95" />
        <path
          d="M 88 178 V 190 C 95 196 113 196 120 190 V 178"
          stroke="#FFFFFF"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="74" y="230" width="60" height="8" rx="4" fill="var(--tool-soft)" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="324"
          y="48"
          width="118"
          height="76"
          rx="22"
          fill="var(--tool-card)"
          stroke="var(--tool-border)"
          strokeWidth="1.5"
        />
        <circle cx="356" cy="86" r="18" fill={`url(#${uid}-core)`} />
        <circle cx="351" cy="80" r="5" fill="#FFFFFF" opacity="0.4" />
        <rect x="384" y="72" width="44" height="9" rx="4.5" fill="var(--tool-accent)" opacity="0.88" />
        <rect x="384" y="88" width="32" height="7" rx="3.5" fill="var(--tool-border)" />
        <circle cx="324" cy="88" r="6" fill="#7C5CFF" stroke="#FFFFFF" strokeWidth="2.5" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="338"
          y="146"
          width="118"
          height="76"
          rx="22"
          fill="var(--tool-card)"
          stroke="var(--tool-border)"
          strokeWidth="1.5"
        />
        <circle cx="370" cy="184" r="18" fill={`url(#${uid}-amber)`} />
        <circle cx="365" cy="178" r="5" fill="#FFFFFF" opacity="0.44" />
        <rect x="398" y="170" width="44" height="9" rx="4.5" fill="#D97706" opacity="0.88" />
        <rect x="398" y="186" width="34" height="7" rx="3.5" fill="var(--tool-border)" />
        <circle cx="338" cy="184" r="6" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="2.5" />
      </g>

      <g filter={`url(#${uid}-shadow)`}>
        <rect
          x="324"
          y="244"
          width="118"
          height="76"
          rx="22"
          fill="var(--tool-card)"
          stroke="var(--tool-border)"
          strokeWidth="1.5"
        />
        <circle cx="356" cy="282" r="18" fill={`url(#${uid}-cobalt)`} />
        <circle cx="351" cy="276" r="5" fill="#FFFFFF" opacity="0.42" />
        <rect x="384" y="268" width="44" height="9" rx="4.5" fill="#2563EB" opacity="0.88" />
        <rect x="384" y="284" width="36" height="7" rx="3.5" fill="var(--tool-border)" />
        <circle cx="324" cy="280" r="6" fill="#3B82F6" stroke="#FFFFFF" strokeWidth="2.5" />
      </g>

      <circle cx="242" cy="126" r="7" fill="#A78BFA" opacity="0.85" />
      <circle cx="268" cy="184" r="6" fill="#F59E0B" opacity="0.9" />
      <circle cx="242" cy="242" r="7" fill="#60A5FA" opacity="0.85" />
    </svg>
  );
}

export function EligibilityExplorerHeroVector() {
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      viewBox="0 0 480 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-hidden="true"
      className="w-full h-auto max-w-[480px] select-none"
    >
      <defs>
        <radialGradient id={`${uid}-lens`} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#EEF5FF" />
          <stop offset="46%" stopColor="#2E5BFF" />
          <stop offset="100%" stopColor="#16236A" />
        </radialGradient>
        <linearGradient id={`${uid}-prism`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6D4AFF" />
          <stop offset="55%" stopColor="#2E5BFF" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <radialGradient id={`${uid}-gold`} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FFF5DB" />
          <stop offset="52%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#9A3412" />
        </radialGradient>
        <filter id={`${uid}-drop`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#101B47" floodOpacity="0.24" />
        </filter>
      </defs>

      <circle
        cx="244"
        cy="180"
        r="138"
        stroke={`url(#${uid}-prism)`}
        strokeWidth="2.2"
        strokeDasharray="7 9"
        opacity="0.48"
      />
      <circle
        cx="244"
        cy="180"
        r="98"
        stroke="var(--tool-accent)"
        strokeWidth="1.4"
        opacity="0.24"
      />

      <g filter={`url(#${uid}-drop)`}>
        <rect
          x="104"
          y="58"
          width="244"
          height="232"
          rx="30"
          transform="rotate(-6 226 174)"
          fill="var(--tool-soft)"
          stroke="var(--tool-border)"
          strokeWidth="1.5"
        />

        <rect
          x="124"
          y="68"
          width="244"
          height="226"
          rx="28"
          fill="var(--tool-card)"
          stroke="var(--tool-border)"
          strokeWidth="1.6"
        />

        <rect x="152" y="96" width="96" height="11" rx="5.5" fill="var(--tool-accent)" opacity="0.88" />
        <rect x="152" y="116" width="136" height="7" rx="3.5" fill="var(--tool-border)" />

        <rect x="152" y="142" width="188" height="36" rx="14" fill="var(--tool-soft)" />
        <circle cx="172" cy="160" r="10" fill="#2E5BFF" />
        <path
          d="M 167.5 160 L 171 163.5 L 177 156.5"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="192" y="153" width="84" height="7" rx="3.5" fill="var(--tool-accent)" opacity="0.8" />
        <rect x="192" y="164" width="56" height="5" rx="2.5" fill="var(--tool-border)" />

        <rect x="152" y="188" width="188" height="36" rx="14" fill="var(--tool-soft)" />
        <circle cx="172" cy="206" r="10" fill="#D97706" />
        <path d="M 172 201 V 207" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="172" cy="211" r="1.4" fill="#FFFFFF" />
        <rect x="192" y="199" width="98" height="7" rx="3.5" fill="#B45309" opacity="0.72" />
        <rect x="192" y="210" width="68" height="5" rx="2.5" fill="var(--tool-border)" />

        <rect x="152" y="234" width="188" height="36" rx="14" fill="var(--tool-soft)" />
        <circle cx="172" cy="252" r="10" fill="#6D4AFF" />
        <path
          d="M 167.5 252 L 171 255.5 L 177 248.5"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="192" y="245" width="76" height="7" rx="3.5" fill="#6D4AFF" opacity="0.8" />
        <rect x="192" y="256" width="52" height="5" rx="2.5" fill="var(--tool-border)" />
      </g>

      <g filter={`url(#${uid}-drop)`}>
        <circle cx="372" cy="112" r="44" fill={`url(#${uid}-lens)`} />
        <ellipse
          cx="358"
          cy="94"
          rx="16"
          ry="9"
          transform="rotate(-28 358 94)"
          fill="#FFFFFF"
          opacity="0.38"
        />
        <path
          d="M 354 113 L 367 126 L 392 98"
          stroke="#FFFFFF"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      <circle cx="96" cy="254" r="22" fill={`url(#${uid}-gold)`} />
      <ellipse
        cx="89"
        cy="245"
        rx="7"
        ry="4"
        transform="rotate(-26 89 245)"
        fill="#FFFFFF"
        opacity="0.45"
      />
    </svg>
  );
}
