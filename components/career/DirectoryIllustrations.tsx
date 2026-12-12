'use client';

import React, { useId } from 'react';

export type DirectoryIllustrationVariant = 'programs' | 'program-detail' | 'institutions';

/**
 * Bespoke dimensional vector scenes for D02.12 Program Library & Details
 * and D02.13 Companies & Institutions. Zero decorative green; dual-theme ready.
 */
export function DirectoryHeroVector({ variant }: { variant: DirectoryIllustrationVariant }) {
  const uid = useId().replace(/:/g, '');

  if (variant === 'programs') {
    return (
      <svg
        viewBox="0 0 460 360"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-hidden="true"
        className="w-full h-auto max-w-[460px] select-none"
      >
        <defs>
          <radialGradient id={`${uid}-pr-orb`} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#ECE6FF" />
            <stop offset="48%" stopColor="#643CFF" />
            <stop offset="100%" stopColor="#261466" />
          </radialGradient>
          <linearGradient id={`${uid}-pr-ring`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF9E66" />
            <stop offset="50%" stopColor="#7A4DFF" />
            <stop offset="100%" stopColor="#FF5A8A" />
          </linearGradient>
          <linearGradient id={`${uid}-pr-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFD27D" />
            <stop offset="100%" stopColor="#F58642" />
          </linearGradient>
          <filter id={`${uid}-pr-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#181236" floodOpacity="0.24" />
          </filter>
        </defs>

        <ellipse
          cx="230"
          cy="182"
          rx="186"
          ry="82"
          transform="rotate(-18 230 182)"
          stroke={`url(#${uid}-pr-ring)`}
          strokeWidth="2.6"
          strokeDasharray="6 8"
          opacity="0.76"
        />
        <ellipse
          cx="230"
          cy="182"
          rx="132"
          ry="58"
          transform="rotate(19 230 182)"
          stroke="var(--dir-accent)"
          strokeWidth="1.6"
          opacity="0.34"
        />

        <g filter={`url(#${uid}-pr-shadow)`}>
          <rect
            x="156"
            y="84"
            width="148"
            height="182"
            rx="30"
            transform="rotate(6 230 175)"
            fill="var(--dir-card)"
            stroke="var(--dir-border)"
            strokeWidth="1.5"
            opacity="0.94"
          />
          <circle cx="230" cy="176" r="69" fill={`url(#${uid}-pr-orb)`} />
          <ellipse
            cx="206"
            cy="145"
            rx="24"
            ry="13"
            transform="rotate(-28 206 145)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M198 176 A32 32 0 0 1 256 158"
            stroke="#FFFFFF"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <path
            d="M250 150 L260 159 L247 164"
            stroke="#FFFFFF"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M262 176 A32 32 0 0 1 204 194"
            stroke="#FFD27D"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <path
            d="M210 202 L200 193 L213 188"
            stroke="#FFD27D"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="230" cy="176" r="8" fill="#FFFFFF" />
        </g>

        <g filter={`url(#${uid}-pr-shadow)`}>
          <rect
            x="22"
            y="66"
            width="130"
            height="74"
            rx="18"
            fill="var(--dir-card)"
            stroke="var(--dir-border)"
            strokeWidth="1.5"
          />
          <circle cx="46" cy="90" r="10" fill={`url(#${uid}-pr-gold)`} />
          <rect x="64" y="84" width="70" height="8" rx="4" fill="var(--dir-accent)" opacity="0.86" />
          <rect x="64" y="98" width="48" height="6" rx="3" fill="var(--dir-border)" />
          <rect x="38" y="116" width="96" height="8" rx="4" fill="#FF9E66" opacity="0.46" />
        </g>

        <g filter={`url(#${uid}-pr-shadow)`}>
          <rect
            x="304"
            y="214"
            width="134"
            height="76"
            rx="18"
            fill="var(--dir-card)"
            stroke="var(--dir-border)"
            strokeWidth="1.5"
          />
          <rect x="320" y="230" width="48" height="10" rx="5" fill="#FF5A8A" opacity="0.88" />
          <rect x="374" y="230" width="46" height="10" rx="5" fill="var(--dir-border)" />
          <rect x="320" y="250" width="98" height="8" rx="4" fill="var(--dir-accent)" opacity="0.72" />
          <rect x="320" y="266" width="66" height="6" rx="3" fill="var(--dir-border)" />
        </g>

        <g filter={`url(#${uid}-pr-shadow)`}>
          <circle
            cx="94"
            cy="264"
            r="24"
            fill="var(--dir-card)"
            stroke="var(--dir-border)"
            strokeWidth="1.5"
          />
          <rect x="83" y="255" width="22" height="19" rx="5" stroke="var(--dir-accent)" strokeWidth="2.4" />
          <path d="M83 262 H105" stroke="#FF9E66" strokeWidth="2.4" />
        </g>

        <circle cx="384" cy="78" r="8" fill="#FFD27D" />
        <circle cx="362" cy="102" r="4.5" fill="#FF5A8A" />
        <circle cx="62" cy="202" r="5" fill="#7A4DFF" opacity="0.75" />
      </svg>
    );
  }

  if (variant === 'program-detail') {
    return (
      <svg
        viewBox="0 0 460 360"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-hidden="true"
        className="w-full h-auto max-w-[460px] select-none"
      >
        <defs>
          <radialGradient id={`${uid}-pd-orb`} cx="32%" cy="26%" r="72%">
            <stop offset="0%" stopColor="#FFE5D4" />
            <stop offset="48%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#261257" />
          </radialGradient>
          <linearGradient id={`${uid}-pd-path`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF9E66" />
            <stop offset="50%" stopColor="#643CFF" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
          <filter id={`${uid}-pd-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#181236" floodOpacity="0.24" />
          </filter>
        </defs>

        <ellipse
          cx="230"
          cy="182"
          rx="184"
          ry="78"
          transform="rotate(-14 230 182)"
          stroke={`url(#${uid}-pd-path)`}
          strokeWidth="2.4"
          strokeDasharray="6 8"
          opacity="0.72"
        />

        <path
          d="M72 252 C136 226, 174 186, 230 176 C284 166, 326 122, 386 98"
          stroke={`url(#${uid}-pd-path)`}
          strokeWidth="4.5"
          strokeLinecap="round"
        />

        <g filter={`url(#${uid}-pd-shadow)`}>
          <rect
            x="160"
            y="90"
            width="140"
            height="172"
            rx="28"
            transform="rotate(-6 230 176)"
            fill="var(--dir-card)"
            stroke="var(--dir-border)"
            strokeWidth="1.5"
            opacity="0.94"
          />
          <circle cx="230" cy="176" r="66" fill={`url(#${uid}-pd-orb)`} />
          <ellipse
            cx="206"
            cy="146"
            rx="22"
            ry="12"
            transform="rotate(-28 206 146)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M230 138 L241 165 L268 176 L241 187 L230 214 L219 187 L192 176 L219 165 Z"
            fill="#FFFFFF"
            opacity="0.95"
          />
          <circle cx="230" cy="176" r="8" fill="#FF9E66" />
        </g>

        {[
          { x: 74, y: 250, fill: '#FF9E66' },
          { x: 146, y: 212, fill: '#7C3AED' },
          { x: 314, y: 140, fill: '#3B82F6' },
          { x: 386, y: 98, fill: '#FF5A8A' },
        ].map((node, idx) => (
          <g key={idx} filter={`url(#${uid}-pd-shadow)`}>
            <circle
              cx={node.x}
              cy={node.y}
              r="18"
              fill="var(--dir-card)"
              stroke="var(--dir-border)"
              strokeWidth="1.5"
            />
            <circle cx={node.x} cy={node.y} r="9" fill={node.fill} />
          </g>
        ))}

        <g filter={`url(#${uid}-pd-shadow)`}>
          <rect
            x="32"
            y="64"
            width="126"
            height="68"
            rx="18"
            fill="var(--dir-card)"
            stroke="var(--dir-border)"
            strokeWidth="1.5"
          />
          <rect x="48" y="82" width="60" height="8" rx="4" fill="var(--dir-accent)" opacity="0.88" />
          <rect x="48" y="98" width="90" height="7" rx="3.5" fill="var(--dir-border)" />
          <rect x="48" y="112" width="44" height="6" rx="3" fill="#FF9E66" opacity="0.72" />
        </g>

        <g filter={`url(#${uid}-pd-shadow)`}>
          <rect
            x="300"
            y="220"
            width="132"
            height="72"
            rx="18"
            fill="var(--dir-card)"
            stroke="var(--dir-border)"
            strokeWidth="1.5"
          />
          <rect x="316" y="238" width="52" height="9" rx="4.5" fill="#FF9E66" />
          <rect x="316" y="256" width="96" height="7" rx="3.5" fill="var(--dir-accent)" opacity="0.7" />
          <rect x="316" y="270" width="72" height="6" rx="3" fill="var(--dir-border)" />
        </g>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 460 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-hidden="true"
      className="w-full h-auto max-w-[460px] select-none"
    >
      <defs>
        <radialGradient id={`${uid}-in-orb`} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#DCE8FF" />
          <stop offset="48%" stopColor="#2651BD" />
          <stop offset="100%" stopColor="#12214E" />
        </radialGradient>
        <linearGradient id={`${uid}-in-ring`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#E68A5C" />
          <stop offset="50%" stopColor="#3B6BE8" />
          <stop offset="100%" stopColor="#9353D3" />
        </linearGradient>
        <linearGradient id={`${uid}-in-rose`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F5B889" />
          <stop offset="100%" stopColor="#D4694A" />
        </linearGradient>
        <filter id={`${uid}-in-shadow`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#101B38" floodOpacity="0.24" />
        </filter>
      </defs>

      <ellipse
        cx="230"
        cy="182"
        rx="186"
        ry="80"
        transform="rotate(-16 230 182)"
        stroke={`url(#${uid}-in-ring)`}
        strokeWidth="2.5"
        strokeDasharray="6 8"
        opacity="0.72"
      />
      <ellipse
        cx="230"
        cy="182"
        rx="132"
        ry="58"
        transform="rotate(20 230 182)"
        stroke="var(--dir-accent)"
        strokeWidth="1.6"
        opacity="0.34"
      />

      <path
        d="M92 104 L230 176 L372 102 M100 258 L230 176 L366 254"
        stroke={`url(#${uid}-in-ring)`}
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.65"
      />

      <g filter={`url(#${uid}-in-shadow)`}>
        <rect
          x="156"
          y="86"
          width="148"
          height="180"
          rx="28"
          transform="rotate(5 230 176)"
          fill="var(--dir-card)"
          stroke="var(--dir-border)"
          strokeWidth="1.5"
          opacity="0.94"
        />
        <circle cx="230" cy="176" r="68" fill={`url(#${uid}-in-orb)`} />
        <ellipse
          cx="206"
          cy="146"
          rx="24"
          ry="13"
          transform="rotate(-28 206 146)"
          fill="#FFFFFF"
          opacity="0.32"
        />
        <path d="M192 162 L230 142 L268 162 Z" fill="#FFFFFF" opacity="0.96" />
        <rect x="200" y="168" width="9" height="30" rx="3" fill="#FFFFFF" opacity="0.92" />
        <rect x="217" y="168" width="9" height="30" rx="3" fill="#FFFFFF" opacity="0.92" />
        <rect x="234" y="168" width="9" height="30" rx="3" fill="#FFFFFF" opacity="0.92" />
        <rect x="251" y="168" width="9" height="30" rx="3" fill="#FFFFFF" opacity="0.92" />
        <rect x="192" y="201" width="76" height="8" rx="4" fill={`url(#${uid}-in-rose)`} />
      </g>

      <g filter={`url(#${uid}-in-shadow)`}>
        <rect
          x="22"
          y="66"
          width="132"
          height="74"
          rx="18"
          fill="var(--dir-card)"
          stroke="var(--dir-border)"
          strokeWidth="1.5"
        />
        <rect x="38" y="84" width="54" height="10" rx="5" fill="#9353D3" opacity="0.82" />
        <rect x="38" y="102" width="96" height="7" rx="3.5" fill="var(--dir-accent)" opacity="0.72" />
        <rect x="38" y="116" width="66" height="6" rx="3" fill="var(--dir-border)" />
      </g>

      <g filter={`url(#${uid}-in-shadow)`}>
        <rect
          x="304"
          y="214"
          width="134"
          height="76"
          rx="18"
          fill="var(--dir-card)"
          stroke="var(--dir-border)"
          strokeWidth="1.5"
        />
        <circle cx="328" cy="238" r="10" fill={`url(#${uid}-in-rose)`} />
        <path
          d="M324 238 L327 241 L332 235"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="346" y="232" width="74" height="8" rx="4" fill="var(--dir-accent)" opacity="0.88" />
        <rect x="346" y="246" width="52" height="6" rx="3" fill="var(--dir-border)" />
        <rect x="320" y="266" width="96" height="7" rx="3.5" fill="#3B6BE8" opacity="0.34" />
      </g>

      <circle cx="372" cy="102" r="9" fill={`url(#${uid}-in-rose)`} />
      <circle cx="100" cy="258" r="8" fill="#3B6BE8" />
      <circle cx="72" cy="240" r="4.5" fill="#9353D3" opacity="0.75" />
    </svg>
  );
}
