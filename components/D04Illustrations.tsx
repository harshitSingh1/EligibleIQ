'use client';

import React from 'react';

export function AuthPortalArtwork({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 340 124" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="d04-auth-portal-top" x1="90" y1="12" x2="250" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#D8CBFF" />
          <stop offset="100%" stopColor="#9C7EFF" />
        </linearGradient>
        <linearGradient id="d04-auth-shield" x1="145" y1="22" x2="195" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" />
          <stop offset="100%" stopColor="#4263FF" />
        </linearGradient>
      </defs>
      <ellipse cx="170" cy="102" rx="94" ry="12" fill="#5030D5" opacity="0.16" />
      <path d="M92 76L170 28L248 76L170 112Z" fill="#A78BFF" opacity="0.9" />
      <path d="M92 76L170 112V97L92 61Z" fill="#5030D5" />
      <path d="M170 112L248 76V61L170 97Z" fill="#7955FF" />
      <path d="M92 61L170 15L248 61L170 97Z" fill="url(#d04-auth-portal-top)" />
      <rect x="144" y="26" width="52" height="44" rx="13" fill="url(#d04-auth-shield)" />
      <path
        d="M158 49L167 58L184 39"
        stroke="#FFFFFF"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="64" cy="30" r="9" fill="#FFC857" />
      <circle cx="277" cy="86" r="6.5" fill="#FF527D" />
      <path d="M276 20V36M268 28H284" stroke="#4263FF" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function AuthInboxArtwork({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 340 124" fill="none" className={className} aria-hidden="true">
      <ellipse cx="170" cy="105" rx="90" ry="11" fill="#4263FF" opacity="0.14" />
      {/* Envelope body */}
      <rect x="92" y="40" width="156" height="62" rx="16" fill="#5030D5" />
      <rect x="92" y="34" width="156" height="62" rx="16" fill="#DCEBFF" stroke="#643CFF" strokeWidth="2.5" />
      {/* Pop-up verification card */}
      <rect x="122" y="16" width="96" height="52" rx="12" fill="#FFFFFF" stroke="#5030D5" strokeWidth="2.5" />
      <rect x="138" y="30" width="44" height="6" rx="3" fill="#643CFF" />
      <rect x="138" y="42" width="64" height="5" rx="2.5" fill="#A78BFF" />
      {/* Envelope flap */}
      <path
        d="M94 40L170 78L246 40"
        stroke="#5030D5"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="238" cy="24" r="11" fill="#FFC857" />
      <path d="M233 24L237 28L244 20" stroke="#18152C" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="72" cy="72" r="7" fill="#FF527D" />
    </svg>
  );
}

export function AuthExpiredArtwork({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 340 124" fill="none" className={className} aria-hidden="true">
      <ellipse cx="170" cy="104" rx="84" ry="11" fill="#FF527D" opacity="0.14" />
      <circle cx="170" cy="60" r="38" fill="#FFE2EC" stroke="#FF527D" strokeWidth="3" />
      <circle cx="170" cy="60" r="27" fill="#FFFFFF" stroke="#5030D5" strokeWidth="2.5" />
      <path d="M170 43V61L183 68" stroke="#5030D5" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {/* Refresh arc */}
      <path
        d="M214 38A48 48 0 0 1 215 84"
        stroke="#4263FF"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="M207 82L216 86L220 76" stroke="#4263FF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="96" cy="36" r="8" fill="#FFC857" />
      <circle cx="246" cy="40" r="6" fill="#643CFF" />
    </svg>
  );
}

export function AuthVerifiedArtwork({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 340 124" fill="none" className={className} aria-hidden="true">
      <ellipse cx="170" cy="104" rx="86" ry="11" fill="#5030D5" opacity="0.14" />
      <polygon points="170,12 222,38 206,92 134,92 118,38" fill="#E8DFFF" stroke="#643CFF" strokeWidth="2.5" />
      <polygon points="170,22 208,42 196,82 144,82 132,42" fill="#643CFF" />
      <path
        d="M153 56L165 68L189 42"
        stroke="#FFFFFF"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="88" cy="42" r="9" fill="#FFC857" />
      <circle cx="252" cy="46" r="7" fill="#4263FF" />
      <path d="M248 80L256 88M256 80L248 88" stroke="#FF527D" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function OnboardingCompleteArtwork({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 260 160" fill="none" className={className} aria-hidden="true">
      <ellipse cx="130" cy="142" rx="88" ry="11" fill="#643CFF" opacity="0.16" />
      <rect x="44" y="34" width="106" height="96" rx="18" transform="rotate(-7 44 34)" fill="#DCEBFF" stroke="#4263FF" strokeWidth="2.5" />
      <rect x="94" y="24" width="114" height="102" rx="20" fill="#643CFF" />
      <rect x="88" y="18" width="114" height="102" rx="20" fill="#FFFFFF" stroke="#5030D5" strokeWidth="2.5" />
      <circle cx="145" cy="56" r="22" fill="#E8DFFF" />
      <path d="M134 56L142 64L157 48" stroke="#5030D5" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="112" y="88" width="66" height="7" rx="3.5" fill="#643CFF" />
      <rect x="124" y="101" width="42" height="6" rx="3" fill="#A78BFF" />
      <circle cx="216" cy="30" r="10" fill="#FFC857" />
      <circle cx="44" cy="96" r="7" fill="#FF527D" />
    </svg>
  );
}

export function EmptyStateHorizonArtwork({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 130" fill="none" className={className} aria-hidden="true">
      <ellipse cx="120" cy="112" rx="84" ry="10" fill="#643CFF" opacity="0.12" />
      <path d="M36 96C68 58 100 50 124 72C146 92 174 44 206 34" stroke="#643CFF" strokeWidth="4" strokeLinecap="round" strokeDasharray="7 7" />
      <rect x="30" y="72" width="44" height="32" rx="10" fill="#E8DFFF" stroke="#643CFF" strokeWidth="2" />
      <rect x="98" y="54" width="44" height="32" rx="10" fill="#DCEBFF" stroke="#4263FF" strokeWidth="2" />
      <rect x="166" y="22" width="44" height="32" rx="10" fill="#FFE2EC" stroke="#FF527D" strokeWidth="2" />
      <circle cx="188" cy="38" r="7" fill="#FF527D" />
      <circle cx="120" cy="70" r="6" fill="#4263FF" />
      <circle cx="52" cy="88" r="6" fill="#643CFF" />
      <circle cx="72" cy="28" r="8" fill="#FFC857" />
    </svg>
  );
}
