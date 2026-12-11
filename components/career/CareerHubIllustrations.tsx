'use client';

import React, { useId } from 'react';
import type { CareerHubId } from '@/lib/discovery/career-hubs';

/**
 * Bespoke dimensional vector scenes for D02.01–D02.09.
 * Uses pure geometric vector lighting, orbital planes, and theme-aware surfaces.
 * Zero decorative green; respects prefers-reduced-motion via CSS module classes.
 */
export function CareerHubHeroVector({ hub }: { hub: CareerHubId }) {
  const uid = useId().replace(/:/g, '');

  if (hub === 'scholarships' || hub === 'apprenticeships') {
    const funding = hub === 'scholarships';
    const color = funding ? '#B42B66' : '#4263FF';
    return <svg viewBox="0 0 460 360" aria-hidden="true" className="w-full h-auto max-w-[460px] select-none">
      <defs><linearGradient id={uid+'-award'} x2="100%" y2="100%"><stop stopColor="#fff"/><stop offset="1" stopColor={color}/></linearGradient></defs>
      <ellipse cx="230" cy="290" rx="145" ry="24" fill={color} opacity=".18"/>
      <ellipse cx="230" cy="180" rx="180" ry="88" transform="rotate(-20 230 180)" stroke={color} strokeDasharray="6 8" fill="none"/>
      {funding ? <g><path d="M80 125L230 65L380 125L230 190Z" fill={'url(#'+uid+'-award)'}/><path d="M145 155V225Q230 285 315 225V155L230 190Z" fill="#A72F67"/><path d="M380 125V218" stroke="#FFC857" strokeWidth="8"/><circle cx="380" cy="226" r="12" fill="#FFC857"/><circle cx="230" cy="232" r="32" fill="#FFC857"/><path d="M215 232L226 243L245 219" stroke="#18152C" strokeWidth="5" fill="none"/></g> : <g><rect x="116" y="99" width="228" height="172" rx="25" fill="#294AC6"/><rect x="100" y="83" width="228" height="172" rx="25" fill={'url(#'+uid+'-award)'}/><path d="M162 83V59H266V83" stroke="#4263FF" strokeWidth="14" fill="none"/><path d="M100 150H328" stroke="#294AC6" strokeWidth="5"/><rect x="190" y="136" width="48" height="34" rx="8" fill="#FFC857"/><path d="M153 201H274" stroke="#fff" strokeWidth="9" strokeLinecap="round"/></g>}
      <circle cx="77" cy="75" r="10" fill="#FFC857"/><circle cx="383" cy="275" r="8" fill="#80B7FF"/>
    </svg>;
  }
  if (hub === 'developer-programs') {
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
          <radialGradient id={`${uid}-dp-orb`} cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#DDE4FF" />
            <stop offset="48%" stopColor="#4F46E5" />
            <stop offset="100%" stopColor="#1E1B5E" />
          </radialGradient>
          <linearGradient id={`${uid}-dp-arc`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFC857" />
            <stop offset="50%" stopColor="#6366F1" />
            <stop offset="100%" stopColor="#FF527D" />
          </linearGradient>
          <linearGradient id={`${uid}-dp-step`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#818CF8" />
            <stop offset="100%" stopColor="#4338CA" />
          </linearGradient>
          <filter id={`${uid}-dp-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.24" />
          </filter>
        </defs>

        <ellipse
          cx="230"
          cy="182"
          rx="186"
          ry="80"
          transform="rotate(-18 230 182)"
          stroke={`url(#${uid}-dp-arc)`}
          strokeWidth="2.5"
          strokeDasharray="6 8"
          opacity="0.72"
        />
        <ellipse
          cx="230"
          cy="182"
          rx="132"
          ry="56"
          transform="rotate(20 230 182)"
          stroke="var(--hub-accent)"
          strokeWidth="1.6"
          opacity="0.38"
        />

        <path
          d="M84 246 C144 228, 186 196, 230 176 C278 154, 322 122, 376 102"
          stroke={`url(#${uid}-dp-arc)`}
          strokeWidth="4.5"
          strokeLinecap="round"
        />

        <g filter={`url(#${uid}-dp-shadow)`}>
          <rect
            x="166"
            y="88"
            width="138"
            height="176"
            rx="28"
            transform="rotate(8 235 176)"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
            opacity="0.92"
          />
          <circle cx="230" cy="176" r="68" fill={`url(#${uid}-dp-orb)`} />
          <ellipse
            cx="206"
            cy="146"
            rx="24"
            ry="13"
            transform="rotate(-28 206 146)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M230 144 L256 158 V186 L230 200 L204 186 V158 Z"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinejoin="round"
            opacity="0.95"
          />
          <path
            d="M219 172 L227 180 L242 164"
            stroke="#FFC857"
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        <g filter={`url(#${uid}-dp-shadow)`}>
          <rect
            x="52"
            y="88"
            width="104"
            height="54"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <rect x="66" y="102" width="26" height="26" rx="8" fill="#FFC857" />
          <path
            d="M79 108 L82 114 L88 115 L83 119 L84 125 L79 122 L74 125 L75 119 L70 115 L76 114 Z"
            fill="#18152C"
          />
          <rect x="100" y="107" width="42" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="100" y="119" width="28" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <g filter={`url(#${uid}-dp-shadow)`}>
          <rect
            x="300"
            y="222"
            width="108"
            height="54"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="322" cy="244" r="7" fill={`url(#${uid}-dp-step)`} />
          <circle cx="334" cy="252" r="7" fill="#FF527D" />
          <rect x="348" y="241" width="46" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="348" y="253" width="32" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <circle cx="368" cy="94" r="11" fill="#FFC857" />
        <circle cx="96" cy="250" r="9" fill="#6366F1" opacity="0.82" />
      </svg>
    );
  }

  if (hub === 'virtual-experience') {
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
          <radialGradient id={`${uid}-vx-orb`} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#BAE6FD" />
            <stop offset="48%" stopColor="#0E6BA8" />
            <stop offset="100%" stopColor="#0A2B4A" />
          </radialGradient>
          <linearGradient id={`${uid}-vx-arc`} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#7DD3FC" />
            <stop offset="55%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#FFC857" />
          </linearGradient>
          <filter id={`${uid}-vx-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.22" />
          </filter>
        </defs>

        <circle
          cx="230"
          cy="182"
          r="134"
          stroke={`url(#${uid}-vx-arc)`}
          strokeWidth="2.4"
          strokeDasharray="6 7"
          opacity="0.62"
        />
        <ellipse
          cx="230"
          cy="182"
          rx="186"
          ry="74"
          transform="rotate(14 230 182)"
          stroke="var(--hub-accent)"
          strokeWidth="1.6"
          opacity="0.36"
        />

        <g filter={`url(#${uid}-vx-shadow)`}>
          <rect
            x="114"
            y="86"
            width="232"
            height="168"
            rx="26"
            transform="rotate(-4 230 170)"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.75"
          />
          <rect
            x="132"
            y="104"
            width="92"
            height="128"
            rx="16"
            fill="var(--hub-soft)"
            stroke="var(--hub-border)"
            strokeWidth="1.25"
          />
          <rect x="146" y="122" width="60" height="8" rx="4" fill="var(--hub-accent)" opacity="0.86" />
          <circle cx="152" cy="150" r="5" fill="#FFC857" />
          <rect x="164" y="147" width="46" height="5.5" rx="2.75" fill="var(--eiq-ink)" opacity="0.72" />
          <circle cx="152" cy="172" r="5" fill="#38BDF8" />
          <rect x="164" y="169" width="40" height="5.5" rx="2.75" fill="var(--eiq-ink)" opacity="0.72" />
          <circle cx="152" cy="194" r="5" fill="#6366F1" />
          <rect x="164" y="191" width="48" height="5.5" rx="2.75" fill="var(--eiq-ink)" opacity="0.72" />

          <circle cx="282" cy="168" r="46" fill={`url(#${uid}-vx-orb)`} />
          <ellipse
            cx="266"
            cy="148"
            rx="16"
            ry="9"
            transform="rotate(-26 266 148)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M270 156 L258 168 L270 180 M294 156 L306 168 L294 180 M285 152 L279 184"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        <g filter={`url(#${uid}-vx-shadow)`}>
          <rect
            x="52"
            y="222"
            width="102"
            height="50"
            rx="15"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="74" cy="247" r="9" fill="#FFC857" />
          <rect x="91" y="239" width="46" height="5.5" rx="2.75" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="91" y="250" width="32" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <g filter={`url(#${uid}-vx-shadow)`}>
          <rect
            x="312"
            y="76"
            width="98"
            height="50"
            rx="15"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="334" cy="101" r="9" fill="#38BDF8" />
          <rect x="351" y="93" width="42" height="5.5" rx="2.75" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="351" y="104" width="28" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <circle cx="96" cy="92" r="10" fill="#7DD3FC" />
        <circle cx="366" cy="252" r="11" fill="#FFC857" />
      </svg>
    );
  }

  if (hub === 'research-fellowships') {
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
          <radialGradient id={`${uid}-rf-orb`} cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#F5D0FE" />
            <stop offset="48%" stopColor="#9D246E" />
            <stop offset="100%" stopColor="#460C32" />
          </radialGradient>
          <linearGradient id={`${uid}-rf-arc`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFC857" />
            <stop offset="50%" stopColor="#C0267D" />
            <stop offset="100%" stopColor="#818CF8" />
          </linearGradient>
          <filter id={`${uid}-rf-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.24" />
          </filter>
        </defs>

        <ellipse
          cx="230"
          cy="180"
          rx="182"
          ry="74"
          transform="rotate(-24 230 180)"
          stroke={`url(#${uid}-rf-arc)`}
          strokeWidth="2.4"
          opacity="0.72"
        />
        <ellipse
          cx="230"
          cy="180"
          rx="182"
          ry="74"
          transform="rotate(26 230 180)"
          stroke="var(--hub-accent)"
          strokeWidth="1.75"
          strokeDasharray="6 7"
          opacity="0.48"
        />

        <g filter={`url(#${uid}-rf-shadow)`}>
          <circle cx="230" cy="178" r="70" fill={`url(#${uid}-rf-orb)`} />
          <ellipse
            cx="206"
            cy="146"
            rx="24"
            ry="13"
            transform="rotate(-28 206 146)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M216 146 H244 M222 146 V168 L202 200 Q198 208 208 208 H252 Q262 208 258 200 L238 168 V146"
            stroke="#FFFFFF"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.95"
          />
          <circle cx="222" cy="192" r="5" fill="#FFC857" />
          <circle cx="239" cy="186" r="4" fill="#F5D0FE" />
        </g>

        <g filter={`url(#${uid}-rf-shadow)`}>
          <rect
            x="54"
            y="88"
            width="104"
            height="54"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="76" cy="115" r="9" fill="#C0267D" />
          <rect x="93" y="106" width="46" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="93" y="118" width="32" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <g filter={`url(#${uid}-rf-shadow)`}>
          <rect
            x="300"
            y="222"
            width="108"
            height="54"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <rect x="316" y="236" width="26" height="26" rx="8" fill="#FFC857" />
          <circle cx="329" cy="249" r="6" stroke="#18152C" strokeWidth="2.4" />
          <rect x="350" y="241" width="42" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="350" y="253" width="28" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <circle cx="366" cy="96" r="11" fill="#FFC857" />
        <circle cx="96" cy="252" r="9" fill="#818CF8" opacity="0.82" />
      </svg>
    );
  }
  if (hub === 'open-source') {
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
          <radialGradient id={`${uid}-os-orb`} cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#F0D9FF" />
            <stop offset="50%" stopColor="#8836E8" />
            <stop offset="100%" stopColor="#3B1178" />
          </radialGradient>
          <linearGradient id={`${uid}-os-arc`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF527D" />
            <stop offset="52%" stopColor="#8836E8" />
            <stop offset="100%" stopColor="#FFC857" />
          </linearGradient>
          <filter id={`${uid}-os-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.24" />
          </filter>
        </defs>

        <ellipse
          cx="230"
          cy="182"
          rx="184"
          ry="78"
          transform="rotate(-18 230 182)"
          stroke={`url(#${uid}-os-arc)`}
          strokeWidth="2.5"
          strokeDasharray="6 8"
          opacity="0.72"
        />
        <path
          d="M112 248 C158 214, 186 196, 230 178 C276 160, 316 118, 360 102"
          stroke={`url(#${uid}-os-arc)`}
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <path
          d="M126 124 C172 152, 200 164, 230 178"
          stroke="#FFC857"
          strokeWidth="3.5"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />

        <g filter={`url(#${uid}-os-shadow)`}>
          <circle cx="230" cy="176" r="70" fill={`url(#${uid}-os-orb)`} />
          <ellipse
            cx="206"
            cy="144"
            rx="24"
            ry="13"
            transform="rotate(-28 206 144)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M204 162 L182 178 L204 194 M256 162 L278 178 L256 194 M239 154 L221 202"
            stroke="#FFFFFF"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.94"
          />
        </g>

        <g filter={`url(#${uid}-os-shadow)`}>
          <rect
            x="56"
            y="84"
            width="104"
            height="54"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="78" cy="111" r="9" fill="#FF527D" />
          <rect x="95" y="102" width="48" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="95" y="114" width="32" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <g filter={`url(#${uid}-os-shadow)`}>
          <rect
            x="298"
            y="222"
            width="108"
            height="54"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <rect x="314" y="236" width="26" height="26" rx="8" fill="#FFC857" />
          <path
            d="M322 249 L327 254 L335 244"
            stroke="#18152C"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="348" y="241" width="42" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="348" y="253" width="28" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <circle cx="366" cy="96" r="11" fill="#FFC857" />
        <circle cx="96" cy="252" r="9" fill="#8C3FFF" opacity="0.8" />
      </svg>
    );
  }

  if (hub === 'internships') {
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
          <radialGradient id={`${uid}-int-orb`} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#BAE6FD" />
            <stop offset="50%" stopColor="#1D6ED8" />
            <stop offset="100%" stopColor="#0C2F6B" />
          </radialGradient>
          <linearGradient id={`${uid}-int-season`} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#FFC857" />
            <stop offset="55%" stopColor="#4299FF" />
            <stop offset="100%" stopColor="#7C5CFF" />
          </linearGradient>
          <filter id={`${uid}-int-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.22" />
          </filter>
        </defs>

        <circle
          cx="230"
          cy="182"
          r="134"
          stroke={`url(#${uid}-int-season)`}
          strokeWidth="2.5"
          strokeDasharray="6 7"
          opacity="0.65"
        />
        <ellipse
          cx="230"
          cy="182"
          rx="184"
          ry="74"
          transform="rotate(14 230 182)"
          stroke="var(--hub-accent)"
          strokeWidth="1.75"
          opacity="0.38"
        />

        <g filter={`url(#${uid}-int-shadow)`}>
          <rect
            x="162"
            y="84"
            width="174"
            height="208"
            rx="26"
            transform="rotate(9 248 188)"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
            opacity="0.92"
          />
          <rect
            x="126"
            y="72"
            width="174"
            height="208"
            rx="26"
            transform="rotate(-7 212 176)"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.75"
          />
          <circle cx="212" cy="152" r="46" fill={`url(#${uid}-int-orb)`} />
          <ellipse
            cx="196"
            cy="132"
            rx="16"
            ry="9"
            transform="rotate(-24 196 132)"
            fill="#FFFFFF"
            opacity="0.35"
          />
          <path
            d="M192 144 H232 M198 134 V142 M226 134 V142 M194 140 H230 V168 H194 Z"
            stroke="#FFFFFF"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="156" y="218" width="112" height="8" rx="4" fill="var(--hub-accent)" opacity="0.82" />
          <rect x="172" y="236" width="80" height="6" rx="3" fill="var(--eiq-muted)" opacity="0.45" />
        </g>

        <g filter={`url(#${uid}-int-shadow)`}>
          <rect
            x="52"
            y="108"
            width="92"
            height="48"
            rx="15"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="74" cy="132" r="9" fill="#FFC857" />
          <rect x="90" y="125" width="40" height="5.5" rx="2.75" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="90" y="135" width="28" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <g filter={`url(#${uid}-int-shadow)`}>
          <rect
            x="316"
            y="214"
            width="94"
            height="48"
            rx="15"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="338" cy="238" r="9" fill="#4299FF" />
          <rect x="354" y="231" width="42" height="5.5" rx="2.75" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="354" y="241" width="28" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <circle cx="356" cy="84" r="11" fill="#FFC857" />
        <circle cx="98" cy="256" r="9" fill="#4299FF" opacity="0.82" />
      </svg>
    );
  }

  if (hub === 'hackathons') {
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
          <radialGradient id={`${uid}-hk-orb`} cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFD2E4" />
            <stop offset="48%" stopColor="#D6326E" />
            <stop offset="100%" stopColor="#6D1235" />
          </radialGradient>
          <linearGradient id={`${uid}-hk-arc`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFC857" />
            <stop offset="55%" stopColor="#FF527D" />
            <stop offset="100%" stopColor="#8C3FFF" />
          </linearGradient>
          <filter id={`${uid}-hk-shadow`} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#18152C" floodOpacity="0.24" />
          </filter>
        </defs>

        <ellipse
          cx="230"
          cy="182"
          rx="184"
          ry="78"
          transform="rotate(-16 230 182)"
          stroke={`url(#${uid}-hk-arc)`}
          strokeWidth="2.5"
          strokeDasharray="6 8"
          opacity="0.72"
        />
        <ellipse
          cx="230"
          cy="182"
          rx="132"
          ry="58"
          transform="rotate(24 230 182)"
          stroke="#FFC857"
          strokeWidth="1.75"
          opacity="0.45"
        />

        <g filter={`url(#${uid}-hk-shadow)`}>
          <circle cx="230" cy="176" r="70" fill={`url(#${uid}-hk-orb)`} />
          <ellipse
            cx="206"
            cy="144"
            rx="24"
            ry="13"
            transform="rotate(-28 206 144)"
            fill="#FFFFFF"
            opacity="0.34"
          />
          <path
            d="M204 148 H256 V170 C256 186 244 196 230 198 C216 196 204 186 204 170 Z M230 198 V212 M214 214 H246"
            stroke="#FFFFFF"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="230" cy="168" r="7" fill="#FFC857" />
        </g>

        <g filter={`url(#${uid}-hk-shadow)`}>
          <rect
            x="54"
            y="92"
            width="100"
            height="52"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="76" cy="118" r="9" fill="#FFC857" />
          <rect x="93" y="110" width="46" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="93" y="121" width="30" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <g filter={`url(#${uid}-hk-shadow)`}>
          <rect
            x="304"
            y="220"
            width="102"
            height="52"
            rx="16"
            fill="var(--hub-card)"
            stroke="var(--hub-border)"
            strokeWidth="1.5"
          />
          <circle cx="326" cy="246" r="9" fill="#FF527D" />
          <rect x="343" y="238" width="48" height="6" rx="3" fill="var(--eiq-ink)" opacity="0.82" />
          <rect x="343" y="249" width="32" height="4" rx="2" fill="var(--eiq-muted)" opacity="0.5" />
        </g>

        <circle cx="370" cy="96" r="11" fill="#FFC857" />
        <circle cx="96" cy="246" r="9" fill="#FF527D" opacity="0.82" />
      </svg>
    );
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
