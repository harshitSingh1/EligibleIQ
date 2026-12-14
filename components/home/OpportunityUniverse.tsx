'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';

export default function OpportunityUniverse() {
  const stageRef = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof window === 'undefined') return;
    let inView = true;
    let docVisible = document.visibilityState !== 'hidden';
    const syncPaused = () => setIsPaused(!inView || !docVisible);

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              inView = entries.some((entry) => entry.isIntersecting);
              syncPaused();
            },
            { threshold: 0.05 }
          )
        : null;
    observer?.observe(el);

    const handleVisibility = () => {
      docVisible = document.visibilityState !== 'hidden';
      syncPaused();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  function move(event: PointerEvent<HTMLDivElement>) {
    if (
      isPaused ||
      event.pointerType !== 'mouse' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    scene.current?.style.setProperty('--rx', `${(0.5 - (event.clientY - rect.top) / rect.height) * 10}deg`);
    scene.current?.style.setProperty('--ry', `${((event.clientX - rect.left) / rect.width - 0.5) * 12}deg`);
  }
  return (
    <div
      ref={stageRef}
      data-offscreen={isPaused ? 'true' : 'false'}
      className="universe-stage"
      onPointerMove={move}
      onPointerLeave={() => {
        scene.current?.style.setProperty('--rx', '0deg');
        scene.current?.style.setProperty('--ry', '0deg');
      }}
      aria-hidden="true"
    >
      <div className="universe-scene" ref={scene}>
        <svg viewBox="0 0 640 560" className="universe-art" focusable="false">
          <defs>
            <radialGradient id="core-glass" cx="30%" cy="22%" r="79%"><stop stopColor="#fff"/><stop offset=".19" stopColor="#ddd0ff"/><stop offset=".48" stopColor="#a78bff"/><stop offset=".78" stopColor="#7148ff"/><stop offset="1" stopColor="#322078"/></radialGradient>
            <linearGradient id="ring-metal" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset=".3" stopColor="#a78bff"/><stop offset=".66" stopColor="#68c7ff"/><stop offset="1" stopColor="#7148ff"/></linearGradient>
            <radialGradient id="floor-glow"><stop stopColor="#7148ff" stopOpacity=".36"/><stop offset="1" stopColor="#7148ff" stopOpacity="0"/></radialGradient>
            <linearGradient id="ribbon"><stop stopColor="#ff6686"/><stop offset=".5" stopColor="#ffd5e4"/><stop offset="1" stopColor="#a78bff"/></linearGradient>
          </defs>
          <ellipse cx="320" cy="468" rx="245" ry="65" fill="url(#floor-glow)"/>
          <g fill="none" stroke="#a78bff" strokeOpacity=".55"><ellipse cx="320" cy="280" rx="285" ry="118" transform="rotate(-25 320 280)" strokeDasharray="3 9"/><ellipse cx="320" cy="280" rx="250" ry="102" transform="rotate(32 320 280)"/><ellipse cx="320" cy="280" rx="184" ry="240" transform="rotate(30 320 280)" strokeDasharray="2 10"/></g>
          <path d="M92 350 C205 455 478 104 549 205" fill="none" stroke="url(#ribbon)" strokeWidth="13" strokeLinecap="round" opacity=".85"/>
          <g className="universe-core"><circle cx="320" cy="270" r="146" fill="url(#core-glass)" stroke="#e8ddff" strokeWidth="2"/><ellipse cx="320" cy="270" rx="107" ry="146" fill="none" stroke="#fff" strokeOpacity=".28" transform="rotate(-30 320 270)"/><ellipse cx="320" cy="270" rx="146" ry="57" fill="none" stroke="#fff" strokeOpacity=".35" transform="rotate(-30 320 270)"/><path d="M264 267l39 39 78-90" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" opacity=".9"/><path d="M224 204 Q249 149 304 141" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" opacity=".7"/></g>
          <path d="M61 304 C109 456 514 317 575 155" fill="none" stroke="url(#ring-metal)" strokeWidth="15" strokeLinecap="round"/><path d="M61 300 C109 452 514 313 575 151" fill="none" stroke="#fff" strokeOpacity=".65" strokeWidth="2"/>
          <g fill="#ff6686"><circle cx="111" cy="148" r="8"/><circle cx="525" cy="390" r="6"/></g><g fill="#68c7ff"><circle cx="485" cy="87" r="9"/><circle cx="155" cy="437" r="5"/></g>
        </svg>
        <div className="universe-ticket ticket-one"><span>01 / Discover</span><b>Find your opening.</b><i/></div>
        <div className="universe-ticket ticket-two"><span>02 / Match</span><b>Check your fit.</b><i/></div>
        <div className="universe-ticket ticket-three"><span>03 / Act</span><b>Beat the deadline.</b><i/></div>
      </div>
    </div>
  );
}
