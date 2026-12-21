'use client';

import Link from 'next/link';
import { BriefcaseBusiness, GraduationCap, CodeXml } from 'lucide-react';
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
      role="group" aria-label="Explore career paths"
    >
      <div className="universe-scene" ref={scene}>
        <svg aria-hidden="true" viewBox="0 0 640 560" className="universe-art" focusable="false">
          <defs>
            <radialGradient id="core-glass" cx="30%" cy="22%" r="79%"><stop stopColor="#fff"/><stop offset=".19" stopColor="#ddd0ff"/><stop offset=".48" stopColor="#a78bff"/><stop offset=".78" stopColor="#7148ff"/><stop offset="1" stopColor="#322078"/></radialGradient>
            <linearGradient id="ring-metal" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset=".3" stopColor="#a78bff"/><stop offset=".66" stopColor="#68c7ff"/><stop offset="1" stopColor="#7148ff"/></linearGradient>
            <radialGradient id="floor-glow"><stop stopColor="#7148ff" stopOpacity=".36"/><stop offset="1" stopColor="#7148ff" stopOpacity="0"/></radialGradient>
            <linearGradient id="ribbon"><stop stopColor="#ff6686"/><stop offset=".5" stopColor="#ffd5e4"/><stop offset="1" stopColor="#a78bff"/></linearGradient>
            <linearGradient id="fold" x2="0.3" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#c6eaff"/></linearGradient>
            <linearGradient id="wing" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#b49aff"/></linearGradient>
            <path id="glint" d="M0 -20 Q2 -2 16 0 Q2 2 0 20 Q-2 2 -16 0 Q-2 -2 0 -20"/>
          </defs>
          <g className="eq-glints">
            <use href="#glint" transform="translate(214 100)" fill="#ff9270"/>
            <use href="#glint" transform="translate(491 152) scale(1.4)" fill="#8966ff"/>
            <use href="#glint" transform="translate(104 283) scale(.72)" fill="#6da9ff"/>
            <use href="#glint" transform="translate(456 425)" fill="#ff709c"/>
          </g>
          <ellipse cx="320" cy="468" rx="245" ry="65" fill="url(#floor-glow)"/>
          <g fill="none" stroke="#a78bff" strokeOpacity=".55"><ellipse cx="320" cy="280" rx="285" ry="118" transform="rotate(-25 320 280)" strokeDasharray="3 9"/><ellipse cx="320" cy="280" rx="250" ry="102" transform="rotate(32 320 280)"/><ellipse cx="320" cy="280" rx="184" ry="240" transform="rotate(30 320 280)" strokeDasharray="2 10"/></g>
          <path d="M92 350 C205 455 478 104 549 205" fill="none" stroke="url(#ribbon)" strokeWidth="13" strokeLinecap="round" opacity=".85"/>
          <g className="universe-core"><circle cx="320" cy="270" r="146" fill="url(#core-glass)" stroke="#e8ddff" strokeWidth="2"/><ellipse cx="320" cy="270" rx="107" ry="146" fill="none" stroke="#fff" strokeOpacity=".28" transform="rotate(-30 320 270)"/><ellipse cx="320" cy="270" rx="146" ry="57" fill="none" stroke="#fff" strokeOpacity=".35" transform="rotate(-30 320 270)"/><g className="eq-plane">
            <path d="M213 261L413 183L357 343L307 305L275 332L272 282Z" fill="#4420ab" opacity=".45" transform="translate(0 10)"/>
            <path d="M210 258L417 177L275 284Z" fill="url(#fold)"/>
            <path d="M275 284L417 177L295 295L277 334Z" fill="#8589ef"/>
            <path d="M277 334L295 295L323 304Z" fill="#bed6ff"/>
            <path d="M295 295L417 177L358 339Z" fill="url(#wing)"/>
            <path d="M210 258L417 177L358 339" stroke="white" strokeWidth="3" strokeLinejoin="round" fill="none"/>
          </g><path d="M224 204 Q249 149 304 141" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" opacity=".7"/></g>
          <path d="M61 304 C109 456 514 317 575 155" fill="none" stroke="url(#ring-metal)" strokeWidth="15" strokeLinecap="round"/><path d="M61 300 C109 452 514 313 575 151" fill="none" stroke="#fff" strokeOpacity=".65" strokeWidth="2"/>
          <g fill="#ff6686"><circle cx="111" cy="148" r="8"/><circle cx="525" cy="390" r="6"/></g><g fill="#68c7ff"><circle cx="485" cy="87" r="9"/><circle cx="155" cy="437" r="5"/></g>
        </svg>
        {([
          ['internships', 'Internships', BriefcaseBusiness, 'one'],
          ['scholarships', 'Scholarships', GraduationCap, 'two'],
          ['hackathons', 'Hackathons', CodeXml, 'three'],
        ] as const).map(([slug, label, Icon, position]) => (
          <Link key={slug} prefetch={false} href={'/careers/' + slug} className={'eq-satellite ticket-' + position}>
            <span><Icon size={22} aria-hidden="true" /></span>{label}
          </Link>
        ))}
      </div>
    </div>
  );
}
