# EligibleIQ — World Beyond Placements
D01.01 shared design foundation. No changes to authentication, persistence, catalogue or permissions.

## Design rules
- Primary #643CFF, ink #18152C, canvas #FAF8FF; accents #4263FF, #FF527D, #FFC857; soft #E8DFFF, #DCEBFF, #FFE2EC. Dark canvas #100D20, surface #1B1630, ink #F9F6FF. Green only for semantic success.
- Space Grotesk display, DM Sans body, Instrument Serif italic for short editorial accents. Main text 16–18px; supporting 14–15px; avoid tiny body text. Existing operational tables are migrated individually.
- One primary action per section. Use diagrams and visual groupings instead of walls of copy. No invented counts, vacancies, dates or verification claims.
- Shared CSS tokens --eiq-*, opt-in .eiq-display, .eiq-editorial, .eiq-section, .eiq-surface, .eiq-action, .eiq-motion-reveal. Maintain legacy compatibility until each page is migrated.
- Use dimensional SVG and restrained CSS motion; no mandatory WebGL or scroll hijacking. Reduced motion and unsupported scroll timelines must show content immediately.
- Preserve existing routes, theme persistence, keyboard access and backend contracts.

## Acceptance gate
Before merge: Foundation PR checks (boundaries, strict TS, ESLint, isolated tests, actual production build and smoke) must pass. Capture real browser screenshots at 1440x900, 768x1024 and 390x844, light/dark, homepage and student discovery, with reduced motion. Inspect visual hierarchy, clipping, contrast, focus, text wrapping and controls. Do not substitute generated mockups for browser evidence. Fix defects on this branch. No live cloud writes. No claim that individual page redesign or catalogue population is complete.
