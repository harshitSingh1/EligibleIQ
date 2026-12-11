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

  if (hub === 'developer-programs' || hub === 'virtual-experience' || hub === 'research-fellowships') {
    const color = hub === 'developer-programs' ? '#643CFF' : hub === 'virtual-experience' ? '#4263FF' : '#B42B66';
    return <svg viewBox="0 0 460 360" aria-hidden="true" className="w-full h-auto max-w-[460px] select-none">
      <defs><linearGradient id={uid+'-learning'} x1="0%" y1="0%" x2="100%" y2="100%"><stop stopColor="#fff"/><stop offset="1" stopColor={color}/></linearGradient><filter id={uid+'-learning-shadow'} x="-30%" y="-30%" width="170%" height="180%"><feDropShadow dx="0" dy="16" stdDeviation="12" floodColor="#18152C" floodOpacity=".22"/></filter></defs>
      <ellipse cx="230" cy="280" rx="145" ry="28" fill={color} opacity=".15"/>
      <ellipse cx="230" cy="180" rx="190" ry="90" transform="rotate(-22 230 180)" stroke={color} strokeDasharray="6 8" strokeWidth="2" fill="none"/>
      <g filter={'url(#'+uid+'-learning-shadow)'}>
      {hub==='developer-programs' ? <g>
        <path d="M110 220L210 170L310 220L210 275Z" fill="#5030D5"/><path d="M110 220V242L210 296L310 242V220L210 275Z" fill="#321B9A"/>
        <path d="M165 155L255 112L345 155L255 205Z" fill={'url(#'+uid+'-learning)'}/><path d="M165 155V175L255 225L345 175V155L255 205Z" fill="#643CFF"/>
        <path d="M220 85L270 56L320 85L270 114Z" fill="#FFC857"/><path d="M220 85V103L270 132L320 103V85L270 114Z" fill="#E09A34"/>
        <path d="M248 82L263 94L289 74" fill="none" stroke="#18152C" strokeWidth="5" strokeLinecap="round"/>
      </g> : hub==='virtual-experience' ? <g>
        <rect x="105" y="75" width="250" height="166" rx="20" fill="#294AC6"/><rect x="116" y="85" width="228" height="142" rx="12" fill={'url(#'+uid+'-learning)'}/>
        <rect x="132" y="103" width="94" height="104" rx="10" fill="#FFF"/><rect x="145" y="120" width="65" height="10" rx="4" fill="#4263FF"/>
        {[148,167,186].map(y=><g key={y}><circle cx="148" cy={y} r="5" fill="#FFC857"/><rect x="161" y={y-3} width="48" height="6" rx="3" fill="#4263FF"/></g>)}
        <rect x="241" y="103" width="88" height="104" rx="10" fill="#18152C"/><path d="M266 139L255 154L266 169M301 139L312 154L301 169" stroke="#FFC857" strokeWidth="5" fill="none" strokeLinecap="round"/>
        <path d="M105 241H355L399 275Q403 286 380 286H80Q57 286 61 275Z" fill="#80B7FF"/>
      </g> : <g>
        <path d="M160 75H300V95H278V158L334 252Q342 276 313 282H147Q118 276 126 252L182 158V95H160Z" fill={'url(#'+uid+'-learning)'} stroke="#A72F67" strokeWidth="4"/>
        <path d="M155 213Q205 195 240 218T306 216L326 255Q331 269 309 271H151Q129 269 134 255Z" fill="#B42B66" opacity=".8"/>
        <circle cx="207" cy="235" r="9" fill="#FFC857"/><circle cx="268" cy="247" r="6" fill="#FFF"/><circle cx="237" cy="183" r="10" fill="#FFC857"/>
        <path d="M187 101V155L169 189" stroke="#FFF" strokeWidth="7" fill="none" strokeLinecap="round" opacity=".8"/>
      </g>}
      </g><circle cx="74" cy="82" r="10" fill="#FFC857"/><circle cx="386" cy="250" r="9" fill="#80B7FF"/><path d="M375 52V82M360 67H390" stroke={color} strokeWidth="5" strokeLinecap="round"/>
    </svg>;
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
