'use client';

import React from 'react';

/**
 * Dimensional architectural illustration for D05.01 `/organizations` hero.
 * Palette: violet (#643CFF / #5030D5), ivory (#FAF8FF), cobalt blue (#4263FF), coral (#FF527D).
 * Zero decorative green.
 */
export function OrgHeroNetworkArtwork({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 460 340"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="d05-hero-stage" x1="80" y1="20" x2="390" y2="310" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="60%" stopColor="#EFE9FF" />
          <stop offset="100%" stopColor="#DCEBFF" />
        </linearGradient>
        <linearGradient id="d05-hero-vault" x1="158" y1="86" x2="306" y2="232" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5030D5" />
        </linearGradient>
        <linearGradient id="d05-hero-blue" x1="28" y1="44" x2="144" y2="148" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5C7BFF" />
          <stop offset="100%" stopColor="#4263FF" />
        </linearGradient>
        <linearGradient id="d05-hero-coral" x1="316" y1="36" x2="430" y2="132" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A9C" />
          <stop offset="100%" stopColor="#FF527D" />
        </linearGradient>
      </defs>

      {/* Soft grounded shadow */}
      <ellipse cx="230" cy="306" rx="168" ry="20" fill="#5030D5" opacity="0.14" />

      {/* Isometric ivory platform */}
      <path d="M56 238L230 156L404 238L230 300Z" fill="#B9A4FF" opacity="0.45" />
      <path d="M56 226L230 144L404 226L230 288Z" fill="url(#d05-hero-stage)" stroke="#643CFF" strokeWidth="2" strokeOpacity="0.28" />

      {/* Signal routing arcs */}
      <path
        d="M114 114C152 138 176 146 212 152"
        stroke="#4263FF"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray="6 7"
      />
      <path
        d="M346 102C312 130 286 142 254 150"
        stroke="#FF527D"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray="6 7"
      />
      <path
        d="M230 226C262 246 294 252 330 242"
        stroke="#643CFF"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray="6 7"
      />

      {/* Node 1: Employer & Engineering Teams (Blue dimensional block) */}
      <rect x="34" y="54" width="114" height="86" rx="22" fill="#2A43C4" />
      <rect x="28" y="46" width="114" height="86" rx="22" fill="url(#d05-hero-blue)" />
      <rect x="52" y="72" width="66" height="40" rx="8" fill="#FFFFFF" fillOpacity="0.18" stroke="#FFFFFF" strokeWidth="3" />
      <path d="M72 72V62C72 59.8 73.8 58 76 58H94C96.2 58 98 59.8 98 62V72" stroke="#FFFFFF" strokeWidth="3" />
      <path d="M64 91H106" stroke="#DCEBFF" strokeWidth="3.2" strokeLinecap="round" />

      {/* Node 2: Universities & Research Labs (Coral dimensional block) */}
      <rect x="318" y="44" width="112" height="84" rx="22" fill="#D92652" />
      <rect x="312" y="36" width="112" height="84" rx="22" fill="url(#d05-hero-coral)" />
      {/* Classical institution pediment */}
      <path d="M336 68L368 50L400 68H336Z" fill="#FFFFFF" fillOpacity="0.92" />
      <path d="M346 74V96M361 74V96M375 74V96M390 74V96" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" />
      <path d="M338 100H398" stroke="#FFE2EC" strokeWidth="3.5" strokeLinecap="round" />

      {/* Center Hub: Moderator Verification Shield (Elevated Violet Slab) */}
      <rect x="164" y="100" width="144" height="132" rx="30" fill="#3B1FA8" />
      <rect x="154" y="88" width="144" height="132" rx="30" fill="url(#d05-hero-vault)" />
      <rect x="166" y="100" width="120" height="108" rx="22" fill="#FFFFFF" fillOpacity="0.12" />
      <path
        d="M226 112L260 124V151C260 173 245 188 226 196C207 188 192 173 192 151V124L226 112Z"
        fill="#FFFFFF"
      />
      <path
        d="M212 153L222 163L242 141"
        stroke="#5030D5"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Node 3: Eligibility-Matched Student Card (Ivory + Violet accent) */}
      <rect x="306" y="206" width="124" height="72" rx="18" fill="#5030D5" opacity="0.22" />
      <rect x="300" y="198" width="124" height="72" rx="18" fill="#FFFFFF" stroke="#643CFF" strokeWidth="2.4" />
      <circle cx="326" cy="234" r="14" fill="#E8DFFF" />
      <path d="M320 234L324.5 238.5L333 229.5" stroke="#5030D5" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="350" y="220" width="56" height="7" rx="3.5" fill="#18152C" opacity="0.82" />
      <rect x="350" y="234" width="44" height="6" rx="3" fill="#643CFF" opacity="0.58" />
      <rect x="350" y="246" width="34" height="5" rx="2.5" fill="#4263FF" opacity="0.45" />

      {/* Node 4: Structured Criteria Card (Bottom Left) */}
      <rect x="34" y="210" width="108" height="64" rx="16" fill="#FFFFFF" stroke="#4263FF" strokeWidth="2.2" />
      <rect x="50" y="227" width="48" height="6.5" rx="3.25" fill="#4263FF" />
      <rect x="50" y="241" width="74" height="5.5" rx="2.75" fill="#A78BFF" />
      <rect x="50" y="253" width="56" height="5" rx="2.5" fill="#DCEBFF" />

      {/* Geometric floating accents */}
      <circle cx="226" cy="48" r="9" fill="#FFC857" />
      <circle cx="94" cy="176" r="6.5" fill="#FF527D" />
      <path d="M396 154V170M388 162H404" stroke="#643CFF" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Compact dimensional emblem for each of the 4 B2B partner audiences.
 */
export function OrgAudienceArtwork({
  variant,
  className = '',
}: {
  variant: 'employers' | 'universities' | 'research' | 'communities';
  className?: string;
}) {
  if (variant === 'employers') {
    return (
      <svg viewBox="0 0 88 68" fill="none" className={className} aria-hidden="true">
        <ellipse cx="44" cy="60" rx="30" ry="5" fill="#4263FF" opacity="0.16" />
        <rect x="18" y="18" width="54" height="38" rx="12" fill="#2A43C4" />
        <rect x="14" y="14" width="54" height="38" rx="12" fill="#4263FF" />
        <path d="M31 14V10C31 8.3 32.3 7 34 7H48C49.7 7 51 8.3 51 10V14" stroke="#5030D5" strokeWidth="3" />
        <rect x="26" y="26" width="30" height="5" rx="2.5" fill="#FFFFFF" />
        <rect x="26" y="36" width="20" height="4.5" rx="2.25" fill="#DCEBFF" />
        <circle cx="72" cy="14" r="5" fill="#FFC857" />
      </svg>
    );
  }

  if (variant === 'universities') {
    return (
      <svg viewBox="0 0 88 68" fill="none" className={className} aria-hidden="true">
        <ellipse cx="44" cy="60" rx="30" ry="5" fill="#643CFF" opacity="0.16" />
        <rect x="18" y="24" width="54" height="30" rx="10" fill="#5030D5" />
        <rect x="14" y="20" width="54" height="30" rx="10" fill="#E8DFFF" stroke="#643CFF" strokeWidth="2.2" />
        <path d="M12 22L41 8L70 22H12Z" fill="#643CFF" />
        <path d="M25 28V42M35 28V42M47 28V42M57 28V42" stroke="#5030D5" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="73" cy="14" r="4.5" fill="#FF527D" />
      </svg>
    );
  }

  if (variant === 'research') {
    return (
      <svg viewBox="0 0 88 68" fill="none" className={className} aria-hidden="true">
        <ellipse cx="44" cy="60" rx="30" ry="5" fill="#FF527D" opacity="0.16" />
        <rect x="16" y="14" width="56" height="40" rx="13" fill="#D92652" />
        <rect x="12" y="10" width="56" height="40" rx="13" fill="#FFE2EC" stroke="#FF527D" strokeWidth="2.2" />
        <circle cx="40" cy="30" r="11" stroke="#FF527D" strokeWidth="2.6" />
        <ellipse cx="40" cy="30" rx="19" ry="7" transform="rotate(-24 40 30)" stroke="#5030D5" strokeWidth="2.2" />
        <circle cx="40" cy="30" r="4" fill="#5030D5" />
        <circle cx="72" cy="48" r="4.5" fill="#4263FF" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 88 68" fill="none" className={className} aria-hidden="true">
      <ellipse cx="44" cy="60" rx="30" ry="5" fill="#643CFF" opacity="0.16" />
      <rect x="28" y="18" width="44" height="32" rx="11" fill="#DCEBFF" stroke="#4263FF" strokeWidth="2.2" />
      <rect x="14" y="12" width="46" height="34" rx="12" fill="#643CFF" />
      <circle cx="30" cy="28" r="5" fill="#FFFFFF" />
      <circle cx="44" cy="24" r="5" fill="#FFC857" />
      <path d="M23 39C25.5 34.5 34.5 34.5 37 39" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M38 36C40.5 32 48.5 32 51 36" stroke="#FFE2EC" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Dimensional moderation seal artwork for the verification standard & registration header.
 */
export function OrgVerificationSealArtwork({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 260 164" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="d05-seal-plate" x1="56" y1="22" x2="204" y2="140" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#EAE2FF" />
        </linearGradient>
      </defs>
      <ellipse cx="130" cy="148" rx="92" ry="10" fill="#5030D5" opacity="0.16" />
      {/* Background document sheet */}
      <rect x="44" y="34" width="112" height="96" rx="18" transform="rotate(-6 44 34)" fill="#DCEBFF" stroke="#4263FF" strokeWidth="2.2" />
      {/* Main credential card */}
      <rect x="78" y="26" width="136" height="106" rx="22" fill="#5030D5" />
      <rect x="72" y="20" width="136" height="106" rx="22" fill="url(#d05-seal-plate)" stroke="#643CFF" strokeWidth="2.4" />
      {/* Shield emblem */}
      <path
        d="M140 36L164 45V64C164 79 154 90 140 96C126 90 116 79 116 64V45L140 36Z"
        fill="#643CFF"
      />
      <path
        d="M130 65L137 72L151 57"
        stroke="#FFFFFF"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="104" y="106" width="72" height="6" rx="3" fill="#5030D5" opacity="0.52" />
      {/* Accents */}
      <circle cx="222" cy="40" r="8" fill="#FF527D" />
      <circle cx="38" cy="108" r="7" fill="#FFC857" />
      <path d="M52 24V38M45 31H59" stroke="#4263FF" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
