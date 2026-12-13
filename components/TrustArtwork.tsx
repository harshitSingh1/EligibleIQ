'use client';

import { useRef, type PointerEvent } from 'react';
import styles from './TrustTransparencyCenter.module.css';

export function TrustHeroArtwork() {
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
    stageRef.current?.style.setProperty('--trust-rx', `${(yRatio * 8).toFixed(2)}deg`);
    stageRef.current?.style.setProperty('--trust-ry', `${(xRatio * 10).toFixed(2)}deg`);
  }

  function handlePointerLeave() {
    stageRef.current?.style.setProperty('--trust-rx', '0deg');
    stageRef.current?.style.setProperty('--trust-ry', '0deg');
  }

  return (
    <div
      className={styles.heroArtworkStage}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-hidden="true"
    >
      <div ref={stageRef} className={styles.heroArtworkScene}>
        <svg viewBox="0 0 560 440" className={styles.heroArtworkSvg} focusable="false">
          <defs>
            <radialGradient id="trust-stage-glow" cx="50%" cy="62%" r="54%">
              <stop offset="0%" stopColor="#643CFF" stopOpacity="0.25" />
              <stop offset="65%" stopColor="#4263FF" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#643CFF" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="trust-flow-line" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#4263FF" />
              <stop offset="52%" stopColor="#643CFF" />
              <stop offset="100%" stopColor="#FFC857" />
            </linearGradient>
            <linearGradient id="trust-shield-face" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#9D85FF" />
              <stop offset="100%" stopColor="#5030D5" />
            </linearGradient>
            <linearGradient id="trust-slab-top" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#E8DFFF" />
            </linearGradient>
          </defs>

          <ellipse cx="280" cy="364" rx="224" ry="50" fill="url(#trust-stage-glow)" />

          <g fill="none" stroke="#9D85FF" strokeOpacity="0.3" strokeWidth="1.5">
            <ellipse cx="280" cy="222" rx="224" ry="88" transform="rotate(-14 280 222)" strokeDasharray="4 8" />
            <ellipse cx="280" cy="222" rx="168" ry="64" transform="rotate(14 280 222)" />
          </g>

          {/* Pipeline conduit from private intake to verified gate */}
          <path
            d="M66 286 C140 286, 178 240, 250 220 C322 200, 384 166, 488 156"
            fill="none"
            stroke="url(#trust-flow-line)"
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.9"
          />

          {/* Gate 01: Source Intake & URL Safety Slab */}
          <g>
            <polygon points="54,282 104,256 154,282 104,308" fill="url(#trust-slab-top)" stroke="#4263FF" strokeWidth="1.8" />
            <polygon points="54,282 104,308 104,344 54,318" fill="#DCEBFF" stroke="#4263FF" strokeWidth="1.8" />
            <polygon points="104,308 154,282 154,318 104,344" fill="#4263FF" stroke="#4263FF" strokeWidth="1.8" />
          </g>

          {/* Gate 02: Normalization & Deduplication Prism */}
          <g>
            <polygon points="164,234 216,208 268,234 216,260" fill="url(#trust-slab-top)" stroke="#5030D5" strokeWidth="1.8" />
            <polygon points="164,234 216,260 216,312 164,286" fill="#D5C6FF" stroke="#5030D5" strokeWidth="1.8" />
            <polygon points="216,260 268,234 268,286 216,312" fill="#8C6EFF" stroke="#5030D5" strokeWidth="1.8" />
          </g>

          {/* Gate 03: Central Evidence & Moderation Gate */}
          <g>
            <polygon points="282,114 352,146 352,248 282,292 212,248 212,146" fill="#FAF8FF" stroke="#5030D5" strokeWidth="2.2" />
            <polygon points="282,114 352,146 282,182 212,146" fill="#E8DFFF" stroke="#5030D5" strokeWidth="2" />
            <polygon points="282,182 352,146 352,248 282,292" fill="url(#trust-shield-face)" stroke="#5030D5" strokeWidth="2" />
            <polygon points="212,146 282,182 282,292 212,248" fill="#C4B0FF" stroke="#5030D5" strokeWidth="2" />
            <path
              d="M256 206 L276 225 L312 184"
              fill="none"
              stroke="#FFC857"
              strokeWidth="6.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Gate 04: Freshness & Public Allowlisted Projection */}
          <g>
            <polygon points="392,158 450,128 508,158 450,188" fill="#FFC857" stroke="#5030D5" strokeWidth="2" />
            <polygon points="392,158 450,188 450,248 392,218" fill="#B299FF" stroke="#5030D5" strokeWidth="2" />
            <polygon points="450,188 508,158 508,218 450,248" fill="#5030D5" stroke="#5030D5" strokeWidth="2" />
          </g>

          <circle cx="104" cy="242" r="9" fill="#4263FF" stroke="#FFFFFF" strokeWidth="2.5" />
          <circle cx="216" cy="192" r="9" fill="#FF527D" stroke="#FFFFFF" strokeWidth="2.5" />
          <circle cx="450" cy="112" r="11" fill="#FFC857" stroke="#18152C" strokeWidth="2.5" />
        </svg>

        <div className={`${styles.heroFloatingTag} ${styles.heroFloatingTagLeft}`}>
          <span>Private staging</span>
          <strong>Auto-discovery</strong>
        </div>
        <div className={`${styles.heroFloatingTag} ${styles.heroFloatingTagCenter}`}>
          <span>Evidence gate</span>
          <strong>Human review</strong>
        </div>
        <div className={`${styles.heroFloatingTag} ${styles.heroFloatingTagRight}`}>
          <span>Allowlisted</span>
          <strong>Public catalogue</strong>
        </div>
      </div>
    </div>
  );
}
