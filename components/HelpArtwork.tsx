'use client';

import { useRef, type PointerEvent } from 'react';
import styles from './HelpCenterExperience.module.css';

export function HelpHeroArtwork() {
  const stageRef = useRef<HTMLDivElement>(null);

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (
      event.pointerType !== 'mouse' ||
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const xRatio = (event.clientX - rect.left) / rect.width - 0.5;
    const yRatio = 0.5 - (event.clientY - rect.top) / rect.height;
    stageRef.current?.style.setProperty('--help-rx', `${(yRatio * 8).toFixed(2)}deg`);
    stageRef.current?.style.setProperty('--help-ry', `${(xRatio * 10).toFixed(2)}deg`);
  }

  function handlePointerLeave() {
    stageRef.current?.style.setProperty('--help-rx', '0deg');
    stageRef.current?.style.setProperty('--help-ry', '0deg');
  }

  return (
    <div
      className={styles.heroArtworkStage}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-hidden="true"
    >
      <div ref={stageRef} className={styles.heroArtworkScene}>
        <svg viewBox="0 0 540 420" className={styles.heroArtworkSvg} focusable="false">
          <defs>
            <radialGradient id="help-glow" cx="50%" cy="62%" r="54%">
              <stop offset="0%" stopColor="#643CFF" stopOpacity="0.24" />
              <stop offset="65%" stopColor="#4263FF" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#643CFF" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="help-beacon-face" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#9D85FF" />
              <stop offset="100%" stopColor="#5030D5" />
            </linearGradient>
            <linearGradient id="help-bridge" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#4263FF" />
              <stop offset="55%" stopColor="#643CFF" />
              <stop offset="100%" stopColor="#FFC857" />
            </linearGradient>
          </defs>

          <ellipse cx="270" cy="348" rx="210" ry="44" fill="url(#help-glow)" />

          {/* Orbital guidance rings */}
          <g fill="none" stroke="#9D85FF" strokeOpacity="0.32" strokeWidth="1.5">
            <ellipse cx="270" cy="212" rx="206" ry="82" transform="rotate(-12 270 212)" strokeDasharray="5 8" />
            <ellipse cx="270" cy="212" rx="154" ry="60" transform="rotate(14 270 212)" />
          </g>

          {/* Wayfinding conduit */}
          <path
            d="M74 268 C136 268, 178 228, 268 206 C352 186, 404 156, 468 148"
            fill="none"
            stroke="url(#help-bridge)"
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.92"
          />

          {/* Left Slab: Self-Service Answers */}
          <g>
            <polygon points="56,262 108,236 160,262 108,288" fill="#FAF8FF" stroke="#4263FF" strokeWidth="1.8" />
            <polygon points="56,262 108,288 108,326 56,300" fill="#DCEBFF" stroke="#4263FF" strokeWidth="1.8" />
            <polygon points="108,288 160,262 160,300 108,326" fill="#4263FF" stroke="#4263FF" strokeWidth="1.8" />
          </g>

          {/* Center Wayfinding Beacon / Envelope Monolith */}
          <g>
            <polygon points="270,96 346,134 270,172 194,134" fill="#E8DFFF" stroke="#5030D5" strokeWidth="2.2" />
            <polygon points="194,134 270,172 270,286 194,248" fill="#C4B0FF" stroke="#5030D5" strokeWidth="2.2" />
            <polygon points="270,172 346,134 346,248 270,286" fill="url(#help-beacon-face)" stroke="#5030D5" strokeWidth="2.2" />
            {/* Stylized envelope / guidance chevron */}
            <path
              d="M220 176 L270 206 L320 176"
              fill="none"
              stroke="#FFC857"
              strokeWidth="6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x="242" y="122" width="56" height="12" rx="6" fill="#FFC857" />
          </g>

          {/* Right Slab: Direct Ticket Tracking */}
          <g>
            <polygon points="384,152 440,124 496,152 440,180" fill="#FFC857" stroke="#5030D5" strokeWidth="2" />
            <polygon points="384,152 440,180 440,238 384,210" fill="#FFDCE6" stroke="#FF527D" strokeWidth="2" />
            <polygon points="440,180 496,152 496,210 440,238" fill="#FF527D" stroke="#5030D5" strokeWidth="2" />
          </g>

          <circle cx="108" cy="220" r="8.5" fill="#4263FF" stroke="#FFFFFF" strokeWidth="2.5" />
          <circle cx="270" cy="76" r="10.5" fill="#643CFF" stroke="#FFFFFF" strokeWidth="2.5" />
          <circle cx="440" cy="108" r="9.5" fill="#FFC857" stroke="#18152C" strokeWidth="2.5" />
        </svg>

        <div className={`${styles.heroTag} ${styles.heroTagLeft}`}>
          <span>Self-service</span>
          <strong>Searchable guide</strong>
        </div>
        <div className={`${styles.heroTag} ${styles.heroTagRight}`}>
          <span>Tracked requests</span>
          <strong>Durable support ID</strong>
        </div>
      </div>
    </div>
  );
}
