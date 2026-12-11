'use client';

import React, { useId } from 'react';
import type { CareerHubId } from '@/lib/discovery/career-hubs';

/**
 * Bespoke dimensional vector scenes for D02.01, D02.02, and D02.03.
 * Uses pure geometric vector lighting, orbital planes, and theme-aware surfaces.
 * Zero decorative green; respects prefers-reduced-motion via CSS module classes.
 */
export function CareerHubHeroVector({ hub }: { hub: CareerHubId }) {
  const uid = useId().replace(/:/g, '');

  if (hub === 'open-source' || hub === 'internships' || hub === 'hackathons') {
    const color = hub === 'open-source' ? '#643CFF' : hub === 'internships' ? '#4263FF' : '#E34B83';
    return <svg viewBox="0 0 460 360" aria-hidden="true" className="w-full h-auto max-w-[460px] select-none">
      <defs><linearGradient id={uid+'-new'} x2="1" y2="1"><stop stopColor="#FFFFFF"/><stop offset="1" stopColor={color}/></linearGradient><filter id={uid+'-depth'}><feDropShadow dx="0" dy="14" stdDeviation="10" floodColor="#18152C" floodOpacity=".25"/></filter></defs>
      <ellipse cx="230" cy="275" rx="140" ry="34" fill={color} opacity=".14"/>
      <ellipse cx="230" cy="180" rx="190" ry="100" fill="none" stroke={color} strokeWidth="2" strokeDasharray="6 9" transform="rotate(-20 230 180)"/>
      <g filter={'url(#'+uid+'-depth)'}>
      {hub === 'open-source' ? <g><path d="M100 105L230 45L360 105L230 170Z" fill={'url(#'+uid+'-new)'}/><path d="M100 105V215L230 280V170Z" fill="#4A2DC4"/><path d="M230 170L360 105V215L230 280Z" fill="#8468FF"/><path d="M185 124L163 137L185 150M275 124L297 137L275 150M244 114L216 159" fill="none" stroke="white" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/></g> : hub === 'internships' ? <g><rect x="140" y="67" width="184" height="230" rx="24" fill="#294AC6" transform="rotate(9 230 180)"/><rect x="119" y="52" width="184" height="230" rx="24" fill={'url(#'+uid+'-new)'} transform="rotate(-9 230 180)"/><rect x="146" y="93" width="116" height="20" rx="8" fill="#294AC6"/>{[143,176,209].map(y=><g key={y}><rect x="149" y={y} width="17" height="17" rx="5" fill="#FFC857"/><rect x="180" y={y+4} width="79" height="9" rx="4" fill="#294AC6"/></g>)}</g> : <g><path d="M145 80H315V144Q315 222 230 236Q145 222 145 144Z" fill={'url(#'+uid+'-new)'}/><path d="M145 99H99V139Q99 181 156 181M315 99H361V139Q361 181 304 181" fill="none" stroke="#E34B83" strokeWidth="15"/><path d="M230 235V275M176 280H284" stroke="#A72F67" strokeWidth="20" strokeLinecap="round"/><path d="M230 103L244 137L282 140L253 166L262 204L230 184L198 204L207 166L178 140L216 137Z" fill="#FFC857"/></g>}
      </g><circle cx="76" cy="90" r="12" fill="#FFC857"/><circle cx="383" cy="245" r="9" fill="#80B7FF"/><path d="M378 52V84M362 68H394" stroke={color} strokeWidth="5" strokeLinecap="round"/>
    </svg>;
  }
  if (hub === 'freshers') {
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
          <radialGradient id={`${uid}-f-orb`} cx="36%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#D7C8FF" />
            <stop offset="48%" stopColor="#643CFF" />
            <stop offset="100%" stopColor="#2A1680" />
          </radialGradient>
          <linearGradient id={`${uid}-f-prism`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#8DA8FF" />
            <stop offset="100%" stopColor="#4263FF" />
          </linearGradient>
          <linearGradient id={`${uid}-f-arc`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF527D" />
            <stop offset="52%" stopColor="#643CFF" />
            <stop offset="100%" stopColor="#4263FF" />
          </linearGradient>
          <filter id={`${uid}-f-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.22" />
          </filter>
        </defs>

        <ellipse
          cx="232"
          cy="188"
          rx="184"
          ry="82"
          transform="rotate(-22 232 188)"
          stroke={`url(#${uid}-f-arc)`}
          strokeWidth="2.5"
          strokeDasharray="6 8"
          opacity="0.72"
        />
        <ellipse
          cx="232"
          cy="188"
          rx="132"
          ry="58"
          transform="rotate(-22 232 188)"
          stroke="var(--hub-accent)"
          strokeWidth="1.5"
          opacity="0.35"
        />

        <path
          d="M66 266 C140 248, 198 188, 250 144 C296 105, 344 88, 392 84"
          stroke={`url(#${uid}-f-arc)`}
          strokeWidth="5"
          strokeLinecap="round"
        />

        <g filter={`url(#${uid}-f-shadow)`}>
          <circle cx="242" cy="176" r="68" fill={`url(#${uid}-f-orb)`} />
          <ellipse
            cx="220"
            cy="148"
            rx="24"
            ry="13"
            transform="rotate(-28 220 148)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M226 156 L252 176 L226 196 M246 156 L272 176 L246 196"
            stroke="#FFFFFF"
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.92"
          />
        </g>

        <g filter={`url(#${uid}-f-shadow)`}>
          <rect x="60" y="218" width="76" height="44" rx="14" fill="var(--hub-card)" stroke="var(--hub-border)" strokeWidth="1.5" />
          <circle cx="82" cy="240" r="8" fill="#FF527D" />
          <rect x="98" y="233" width="26" height="5" rx="2.5" fill="var(--hub-accent)" opacity="0.8" />
          <rect x="98" y="242" width="18" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.45" />
        </g>

        <g filter={`url(#${uid}-f-shadow)`}>
          <rect x="316" y="72" width="96" height="54" rx="16" fill="var(--hub-card)" stroke="var(--hub-border)" strokeWidth="1.5" />
          <rect x="330" y="87" width="32" height="24" rx="8" fill={`url(#${uid}-f-prism)`} />
          <path d="M340 103 L346 95 L352 100" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="370" y="90" width="28" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="370" y="101" width="22" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <circle cx="144" cy="112" r="10" fill="#FFC857" />
        <circle cx="358" cy="250" r="14" fill="#4263FF" opacity="0.85" />
        <circle cx="94" cy="144" r="5" fill="#643CFF" opacity="0.7" />
      </svg>
    );
  }

  if (hub === 'exam-to-career') {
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
          <radialGradient id={`${uid}-e-orb`} cx="35%" cy="28%" r="70%">
            <stop offset="0%" stopColor="#FFE7A6" />
            <stop offset="46%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#9A3412" />
          </radialGradient>
          <linearGradient id={`${uid}-e-beam`} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#FFC857" />
            <stop offset="55%" stopColor="#FF527D" />
            <stop offset="100%" stopColor="#643CFF" />
          </linearGradient>
          <filter id={`${uid}-e-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.22" />
          </filter>
        </defs>

        <circle
          cx="188"
          cy="182"
          r="128"
          stroke={`url(#${uid}-e-beam)`}
          strokeWidth="2"
          strokeDasharray="5 8"
          opacity="0.58"
        />

        <path
          d="M196 182 C254 182, 268 96, 324 96"
          stroke="#FFC857"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <path
          d="M196 182 L324 182"
          stroke="#FF527D"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <path
          d="M196 182 C254 182, 268 268, 324 268"
          stroke="#643CFF"
          strokeWidth="4.5"
          strokeLinecap="round"
        />

        <g filter={`url(#${uid}-e-shadow)`}>
          <rect
            x="56"
            y="108"
            width="148"
            height="148"
            rx="32"
            transform="rotate(-8 130 182)"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.75"
          />
          <circle cx="130" cy="176" r="46" fill={`url(#${uid}-e-orb)`} />
          <ellipse
            cx="114"
            cy="158"
            rx="16"
            ry="9"
            transform="rotate(-25 114 158)"
            fill="#FFFFFF"
            opacity="0.38"
          />
          <path
            d="M130 152 L137 169 L154 176 L137 183 L130 200 L123 183 L106 176 L123 169 Z"
            fill="#FFFFFF"
            opacity="0.95"
          />
        </g>

        {[
          { y: 68, color: '#FFC857', w1: 56, w2: 38 },
          { y: 154, color: '#FF527D', w1: 64, w2: 42 },
          { y: 240, color: '#643CFF', w1: 50, w2: 34 },
        ].map((node, idx) => (
          <g key={idx} filter={`url(#${uid}-e-shadow)`}>
            <rect
              x="318"
              y={node.y}
              width="98"
              height="56"
              rx="16"
              fill="var(--hub-card)"
              stroke="var(--hub-border)"
              strokeWidth="1.5"
            />
            <circle cx="338" cy={node.y + 28} r="9" fill={node.color} />
            <rect x="355" y={node.y + 18} width={node.w1 * 0.72} height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
            <rect x="355" y={node.y + 30} width={node.w2 * 0.8} height="4.5" rx="2.25" fill="var(--eiq-muted)" opacity="0.5" />
          </g>
        ))}

        <circle cx="242" cy="72" r="7" fill="#FF527D" opacity="0.8" />
        <circle cx="256" cy="292" r="9" fill="#643CFF" opacity="0.72" />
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
        <radialGradient id={`${uid}-g-orb`} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#BAE6FD" />
          <stop offset="48%" stopColor="#4263FF" />
          <stop offset="100%" stopColor="#1B2A7A" />
        </radialGradient>
        <linearGradient id={`${uid}-g-ring`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#80B7FF" />
          <stop offset="50%" stopColor="#643CFF" />
          <stop offset="100%" stopColor="#FFC857" />
        </linearGradient>
        <filter id={`${uid}-g-shadow`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.24" />
        </filter>
      </defs>

      <ellipse
        cx="230"
        cy="180"
        rx="176"
        ry="74"
        transform="rotate(18 230 180)"
        stroke={`url(#${uid}-g-ring)`}
        strokeWidth="2.5"
        opacity="0.75"
      />
      <ellipse
        cx="230"
        cy="180"
        rx="176"
        ry="74"
        transform="rotate(-28 230 180)"
        stroke="#4263FF"
        strokeWidth="1.75"
        strokeDasharray="6 7"
        opacity="0.52"
      />

      <g filter={`url(#${uid}-g-shadow)`}>
        <circle cx="230" cy="176" r="70" fill={`url(#${uid}-g-orb)`} />
        <ellipse
          cx="206"
          cy="144"
          rx="25"
          ry="13"
          transform="rotate(-30 206 144)"
          fill="#FFFFFF"
          opacity="0.34"
        />
        <path
          d="M196 200 H264 M204 200 V172 M221 200 V172 M239 200 V172 M256 200 V172 M198 172 L230 148 L262 172 Z"
          stroke="#FFFFFF"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.95"
        />
      </g>

      <g filter={`url(#${uid}-g-shadow)`}>
        <rect x="52" y="92" width="102" height="52" rx="16" fill="var(--hub-card)" stroke="var(--hub-border)" strokeWidth="1.5" />
        <circle cx="74" cy="118" r="9" fill="#4263FF" />
        <rect x="91" y="110" width="46" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
        <rect x="91" y="121" width="32" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
      </g>

      <g filter={`url(#${uid}-g-shadow)`}>
        <rect x="306" y="224" width="104" height="52" rx="16" fill="var(--hub-card)" stroke="var(--hub-border)" strokeWidth="1.5" />
        <circle cx="328" cy="250" r="9" fill="#643CFF" />
        <rect x="345" y="242" width="48" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
        <rect x="345" y="253" width="34" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
      </g>

      <circle cx="362" cy="96" r="12" fill="#FFC857" />
      <circle cx="102" cy="254" r="10" fill="#80B7FF" />
    </svg>
  );
}
