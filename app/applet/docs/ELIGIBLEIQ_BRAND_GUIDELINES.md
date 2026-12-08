# EligibleIQ — Official Brand Guidelines & Logo Integration Manual

> **Authoritative Brand Identity Specification**  
> **Version:** 2.0.0 — Rebrand Release  
> **Platform Name:** EligibleIQ  
> **Official Asset:** `/public/assets/aistudio/EligibleIQ_7578752d.png` (Public reference: `/eligibleiq-logo.png`)

---

## 1. Brand Mission & Core Identity

**EligibleIQ** represents intelligence, clarity, and empowerment for Indian higher-education students, freshers, researchers, and early-career talent. The name combines:
- **Eligible:** Hard, deterministic eligibility verification for scholarships, fellowships, hackathons, research grants, and off-campus opportunities.
- **IQ:** Data-driven career intelligence, deadline foresight, and analytical recommendation ranking.

---

## 2. Official Logo Emblem Analysis

The official **EligibleIQ** logo icon emblem (`/public/assets/aistudio/EligibleIQ_7578752d.png`) consists of 5 core visual metaphors:

1. **Graduation Cap (Scholarship & Academic Pursuit):** Deep royal blue mortarboard with a golden tassel, anchoring the platform in higher education.
2. **Rising 'e' Swoosh (Eligible Ribbon):** Electric cyan/sky-blue ribbon forming a stylized lowercase "e" representing progress, mobility, and continuous opportunity discovery.
3. **Bar Chart Columns (Intelligence & Analytics):** 3 ascending cyan data bars behind the ribbon, signifying performance growth, tracking, and match scoring.
4. **Shooting Gold Star (Success & Distinction):** Radiant golden star sweeping to the top-right corner, symbolizing high achievement and career success.
5. **Open Book Foundation (Knowledge Base):** Tiered open book in cyan, purple/violet, and deep navy blue, representing verified documentation and eligibility criteria.

---

## 3. Official Palette & Color Matrix

The palette is extracted directly from the official **EligibleIQ** emblem:

| Color Token | Hex Code | Visual Element in Logo | Usage in Web UI |
| :--- | :--- | :--- | :--- |
| **Primary Royal Blue** | `#1d4ed8` / `#1e40af` | Graduation Cap & Base | Primary CTA buttons, key headings, active navigation tabs. |
| **Electric Cyan** | `#0284c7` / `#38bdf8` | 'e' Ribbon & Open Book | Brand accents, "IQ" wordmark badge, match tags, active focus rings. |
| **Gold / Amber** | `#f59e0b` / `#fbbf24` | Tassel & Shooting Star | Deadline urgency badges, star features, Scholar Pro highlights. |
| **Open Book Violet** | `#7e22ce` / `#a855f7` | Book Page Layers | Category badges (Fellowships/Research), tier indicators. |
| **Deep Navy Base** | `#0f172a` / `#0b1329` | Cap Shadow & Outline | Light mode text, dark mode background foundation. |

---

## 4. Logo + Wordmark Typography Rules

Whenever the logo emblem appears with text, it must follow the official **EligibleIQ** wordmark structure:

```
[ EMBLEM ICON ]   Eligible [ IQ ]
```

### Typographic Specifications
- **Font Family:** Plus Jakarta Sans for headings & wordmark, Inter for general UI text.
- **Wordmark - "Eligible":** `font-extrabold tracking-tight text-[#0f172a]` (Light mode) / `text-white` (Dark mode).
- **Wordmark - "IQ":** Styled as a distinct brand badge or gradient text (`bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 bg-clip-text text-transparent font-black ml-0.5 px-1 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200/60 dark:border-cyan-800/60`).
- **Proportions:** The wordmark height is vertically centered with the emblem icon (1:1 baseline alignment).

### Prohibited Usage Rules
1. **Never Distort:** Do NOT stretch, crop, skew, or alter the aspect ratio of `EligibleIQ_7578752d.png`.
2. **Never Recolor:** Do NOT apply CSS filters or recolor the emblem icon.
3. **No Redundant Text:** Do NOT append "EligibleIQ" text if using an asset that already contains the complete wordmark string.
4. **No Legacy Names:** Never display "MaukaLoop", "Mauka Loop", or "Mauka" in any user-facing UI touchpoint.

---

## 5. Responsive Sizing & Theme Compatibility

| Size Context | Icon Dimensions | Wordmark Text Size | Target Touchpoints |
| :--- | :--- | :--- | :--- |
| **Compact (xs / sm)** | 24px – 28px height | 14px – 16px font | Mobile header, table row headers, breadcrumbs. |
| **Standard (md)** | 32px (h-8) | 18px (text-lg) | Desktop navbar, footer brand block, drawer headers. |
| **Prominent (lg)** | 40px (h-10) | 20px (text-xl) | Auth modal headers, onboarding headers. |
| **Hero (xl)** | 48px – 64px | 24px – 32px | Landing page hero, login splash page, 404 error page. |

---

## 6. Favicon, Web Manifest & PWA Assets

- **Favicon Path:** `/eligibleiq-logo.png` (and `/icon.png` / `/apple-icon.png`)
- **PWA Manifest App Name:** `EligibleIQ`
- **Short Name:** `EligibleIQ`
- **Theme Color:** `#0f172a` (Dark) / `#ffffff` (Light)
- **Background Color:** `#0f172a`

---
*EligibleIQ Design & Brand Governance Team — Official Guidelines*
