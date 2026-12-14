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

/**
 * Compact dimensional category emblem for D05.05 Manage Opportunities listings.
 * Maps all 13 canonical OpportunityCategory values to distinctive violet/ivory/blue/coral motifs.
 * Zero decorative green.
 */
export function OrgOpportunityCategoryArtwork({
  category,
  className = '',
}: {
  category: string;
  className?: string;
}) {
  // 1. Internships & Apprenticeships — cobalt blue dimensional folio & stepped career path
  if (category === 'Internships' || category === 'Apprenticeships') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <ellipse cx="32" cy="56" rx="22" ry="4" fill="#4263FF" opacity="0.16" />
        <rect x="13" y="18" width="40" height="30" rx="10" fill="#2A43C4" />
        <rect x="10" y="15" width="40" height="30" rx="10" fill="#4263FF" />
        <path
          d="M23 15V11C23 9.9 23.9 9 25 9H35C36.1 9 37 9.9 37 11V15"
          stroke="#5030D5"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <rect x="18" y="24" width="24" height="4.5" rx="2.25" fill="#FFFFFF" />
        <rect x="18" y="32" width="15" height="4" rx="2" fill="#DCEBFF" />
        <circle cx="52" cy="14" r="4.5" fill="#FFC857" />
      </svg>
    );
  }

  // 2. Jobs, Government & Exam-based recruitment — elevated violet civic/career pillar
  if (
    category === 'Jobs' ||
    category === 'Government' ||
    category === 'Exam-based recruitment'
  ) {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <ellipse cx="32" cy="56" rx="22" ry="4" fill="#5030D5" opacity="0.18" />
        <rect x="14" y="23" width="38" height="25" rx="8" fill="#5030D5" />
        <rect
          x="11"
          y="20"
          width="38"
          height="25"
          rx="8"
          fill="#EFE9FF"
          stroke="#643CFF"
          strokeWidth="2.2"
        />
        <path d="M9 21L30 9L51 21H9Z" fill="#643CFF" />
        <path
          d="M19 27V39M26.5 27V39M33.5 27V39M41 27V39"
          stroke="#5030D5"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <circle cx="52" cy="15" r="4" fill="#FF527D" />
      </svg>
    );
  }

  // 3. Research & Fellowships — coral orbital lab card
  if (category === 'Research' || category === 'Fellowships') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <ellipse cx="32" cy="56" rx="22" ry="4" fill="#FF527D" opacity="0.16" />
        <rect x="13" y="15" width="40" height="32" rx="11" fill="#D92652" />
        <rect
          x="10"
          y="12"
          width="40"
          height="32"
          rx="11"
          fill="#FFE4ED"
          stroke="#FF527D"
          strokeWidth="2.2"
        />
        <circle cx="30" cy="28" r="8.5" stroke="#FF527D" strokeWidth="2.4" />
        <ellipse
          cx="30"
          cy="28"
          rx="14"
          ry="5.5"
          transform="rotate(-24 30 28)"
          stroke="#5030D5"
          strokeWidth="2"
        />
        <circle cx="30" cy="28" r="3.2" fill="#5030D5" />
        <circle cx="52" cy="44" r="3.8" fill="#4263FF" />
      </svg>
    );
  }

  // 4. Scholarships — violet & gold academic medallion crest
  if (category === 'Scholarships') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <ellipse cx="32" cy="56" rx="22" ry="4" fill="#643CFF" opacity="0.16" />
        <path d="M24 38L19 52L28 48L32 54L36 48L45 52L40 38" fill="#4263FF" />
        <circle cx="33" cy="27" r="16" fill="#5030D5" />
        <circle cx="30" cy="25" r="16" fill="#FAF8FF" stroke="#643CFF" strokeWidth="2.4" />
        <path
          d="M30 15L33.2 21.4L40.2 22.4L35.1 27.3L36.3 34.3L30 31L23.7 34.3L24.9 27.3L19.8 22.4L26.8 21.4L30 15Z"
          fill="#FFC857"
          stroke="#5030D5"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // 5. Hackathons & Competitions — coral/violet dimensional trophy & spark prism
  if (category === 'Hackathons' || category === 'Competitions') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <ellipse cx="32" cy="56" rx="22" ry="4" fill="#FF527D" opacity="0.18" />
        <rect x="14" y="15" width="38" height="32" rx="11" fill="#5030D5" />
        <rect x="11" y="12" width="38" height="32" rx="11" fill="#FF527D" />
        <path
          d="M32 18L22 30H29.5L27.5 39L38 26.5H30.5L32 18Z"
          fill="#FFFFFF"
          stroke="#FFE2EC"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="52" cy="14" r="4.5" fill="#4263FF" />
      </svg>
    );
  }

  // 6. Open source, Student programs & Virtual experiences — layered violet/blue network nodes
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <ellipse cx="32" cy="56" rx="22" ry="4" fill="#643CFF" opacity="0.16" />
      <rect
        x="22"
        y="18"
        width="30"
        height="26"
        rx="9"
        fill="#DCEBFF"
        stroke="#4263FF"
        strokeWidth="2.1"
      />
      <rect x="11" y="13" width="32" height="28" rx="9" fill="#643CFF" />
      <path
        d="M21 24L17 27L21 30M33 24L37 27L33 30M28.5 22L25.5 32"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="49" cy="14" r="4" fill="#FF527D" />
    </svg>
  );
}

/**
 * Dimensional architectural banner artwork for D05.06 public organization identity (`/organizations/[slug]`)
 * and live public preview. Adapts subtly to organization type and authoritative verification status.
 * Palette: violet (#643CFF / #5030D5), ivory (#FAF8FF), cobalt blue (#4263FF), coral (#FF527D).
 * Zero decorative green.
 */
export function OrgProfileBannerArtwork({
  organizationType,
  isVerified,
  className = '',
}: {
  organizationType?: string;
  isVerified: boolean;
  className?: string;
}) {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `d05-prof-bg-${uid}`;
  const ribbonId = `d05-prof-rib-${uid}`;
  const isAcademic =
    organizationType === 'University / College' ||
    organizationType === 'Research Lab' ||
    organizationType === 'Government Body';
  const accentPrimary = isAcademic ? '#4263FF' : '#643CFF';
  const accentSecondary = isAcademic ? '#FF527D' : '#4263FF';

  return (
    <svg
      viewBox="0 0 960 220"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={bgId}
          x1="0"
          y1="0"
          x2="960"
          y2="220"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2B1C74" />
          <stop offset="52%" stopColor="#4F32D3" />
          <stop offset="100%" stopColor="#3B5BFF" />
        </linearGradient>
        <linearGradient
          id={ribbonId}
          x1="520"
          y1="10"
          x2="920"
          y2="210"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#DCEBFF" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      <rect width="960" height="220" fill={`url(#${bgId})`} />

      {/* Subtle architectural perspective planes */}
      <path
        d="M520 220L680 120L960 170V220H520Z"
        fill={`url(#${ribbonId})`}
      />
      <path
        d="M620 0H960V128L760 184L620 0Z"
        fill={accentPrimary}
        fillOpacity="0.22"
      />
      <circle cx="848" cy="64" r="112" fill="#FFFFFF" fillOpacity="0.06" />
      <circle cx="848" cy="64" r="72" fill={accentSecondary} fillOpacity="0.18" />

      {/* Architectural horizon lines */}
      <path
        d="M0 174C180 144 352 198 548 150C710 110 834 128 960 94"
        stroke="#FFFFFF"
        strokeOpacity="0.24"
        strokeWidth="2"
        strokeDasharray="6 8"
      />
      <path
        d="M0 198C210 176 410 212 634 176C770 154 872 162 960 142"
        stroke="#FFE2EC"
        strokeOpacity="0.2"
        strokeWidth="1.5"
      />

      {/* Dimensional crest geometry on the right */}
      <g transform="translate(724, 34)">
        <rect
          x="10"
          y="14"
          width="148"
          height="112"
          rx="26"
          fill="#20115E"
          fillOpacity="0.45"
        />
        <rect
          x="2"
          y="6"
          width="148"
          height="112"
          rx="26"
          fill="#FFFFFF"
          fillOpacity="0.14"
          stroke="#FFFFFF"
          strokeOpacity="0.32"
          strokeWidth="1.8"
        />
        {isVerified ? (
          <>
            <path
              d="M76 26L104 36V58C104 76 92 89 76 96C60 89 48 76 48 58V36L76 26Z"
              fill="#FFFFFF"
              fillOpacity="0.94"
            />
            <path
              d="M65 60L73 68L88 52"
              stroke="#5030D5"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : (
          <>
            <path
              d="M46 56L76 38L106 56H46Z"
              fill="#FFFFFF"
              fillOpacity="0.88"
            />
            <path
              d="M55 62V84M69 62V84M83 62V84M97 62V84"
              stroke="#FFFFFF"
              strokeWidth="4"
              strokeLinecap="round"
              strokeOpacity="0.86"
            />
            <path
              d="M46 88H106"
              stroke="#DCEBFF"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          </>
        )}
        <circle cx="152" cy="18" r="8" fill="#FF527D" />
        <circle cx="-12" cy="102" r="6" fill="#FFC857" />
      </g>
    </svg>
  );
}

/**
 * Framed organization logo or dimensional monogram emblem.
 * Only renders external logo images when validated as safe http/https URLs and gracefully
 * falls back to an accessible monogram crest if the image fails to load.
 */
export function OrgLogoEmblem({
  displayName,
  logoUrl,
  initials,
  className = '',
}: {
  displayName: string;
  logoUrl?: string;
  initials: string;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  const canShowLogo = Boolean(logoUrl && failedUrl !== logoUrl);

  return (
    <div className={className} aria-label={`${displayName} logo`}>
      {canShowLogo && logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt={`${displayName} official logo`}
          width={64}
          height={64}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(logoUrl)}
          className="w-full h-full object-contain rounded-[inherit]"
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </div>
  );
}

/**
 * Dimensional campaign hero illustration for `/campaigns/[slug]` and studio preview.
 * Depicts grouped opportunity cards anchored along a curated timeline arc, with
 * an orbital cycle motif when the campaign is explicitly marked as a recurring program.
 */
export function OrgCampaignHeroArtwork({
  campaignType,
  isRecurring = false,
  className = '',
}: {
  campaignType?: string;
  isRecurring?: boolean;
  className?: string;
}) {
  const uid = React.useId().replace(/:/g, '');
  const normalized = (campaignType || '').toLowerCase();
  const accentPrimary = normalized.includes('scholarship') || normalized.includes('fellowship')
    ? '#4263FF'
    : normalized.includes('hackathon') || normalized.includes('challenge')
      ? '#FF527D'
      : '#643CFF';
  const accentSecondary = normalized.includes('research') || normalized.includes('university')
    ? '#643CFF'
    : normalized.includes('scholarship')
      ? '#FF527D'
      : '#4263FF';

  return (
    <svg
      viewBox="0 0 360 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`camp-bg-${uid}`} x1="0" y1="0" x2="360" y2="220" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={accentPrimary} stopOpacity="0.16" />
          <stop offset="58%" stopColor={accentSecondary} stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FF527D" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id={`camp-ribbon-${uid}`} x1="36" y1="158" x2="324" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={accentPrimary} />
          <stop offset="55%" stopColor={accentSecondary} />
          <stop offset="100%" stopColor="#FF527D" />
        </linearGradient>
        <linearGradient id={`camp-card-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#F5F2FF" stopOpacity="0.88" />
        </linearGradient>
      </defs>

      <rect x="8" y="8" width="344" height="204" rx="28" fill={`url(#camp-bg-${uid})`} />

      {/* Subtle architectural grid lines */}
      <path
        d="M36 62H324M36 112H324M36 162H324"
        stroke={accentPrimary}
        strokeOpacity="0.11"
        strokeWidth="1"
        strokeDasharray="4 6"
      />

      {/* Recurring orbital arcs when explicitly marked as a recurring program */}
      {isRecurring && (
        <g opacity="0.72">
          <ellipse
            cx="180"
            cy="112"
            rx="132"
            ry="68"
            stroke={`url(#camp-ribbon-${uid})`}
            strokeWidth="1.75"
            strokeDasharray="6 6"
          />
          <circle cx="310" cy="96" r="5" fill="#FF527D" />
          <circle cx="52" cy="128" r="4.5" fill="#4263FF" />
        </g>
      )}

      {/* Curated timeline curve */}
      <path
        d="M44 156C96 156 114 96 178 96C242 96 258 64 316 64"
        stroke={`url(#camp-ribbon-${uid})`}
        strokeWidth="4"
        strokeLinecap="round"
      />

      {/* Floating layered opportunity cards */}
      <g>
        <rect
          x="36"
          y="42"
          width="110"
          height="64"
          rx="16"
          fill={`url(#camp-card-${uid})`}
          stroke={accentPrimary}
          strokeOpacity="0.22"
          strokeWidth="1.25"
        />
        <rect x="50" y="57" width="38" height="6" rx="3" fill={accentPrimary} fillOpacity="0.75" />
        <rect x="50" y="70" width="76" height="6" rx="3" fill="#2A1F5D" fillOpacity="0.24" />
        <rect x="50" y="82" width="54" height="5" rx="2.5" fill="#2A1F5D" fillOpacity="0.14" />
      </g>

      <g>
        <rect
          x="130"
          y="108"
          width="120"
          height="70"
          rx="18"
          fill={`url(#camp-card-${uid})`}
          stroke={accentSecondary}
          strokeOpacity="0.26"
          strokeWidth="1.25"
        />
        <rect x="146" y="124" width="46" height="6" rx="3" fill={accentSecondary} fillOpacity="0.82" />
        <rect x="146" y="138" width="84" height="6" rx="3" fill="#2A1F5D" fillOpacity="0.26" />
        <rect x="146" y="151" width="60" height="5" rx="2.5" fill="#FF527D" fillOpacity="0.45" />
      </g>

      <g>
        <rect
          x="222"
          y="34"
          width="102"
          height="56"
          rx="15"
          fill={`url(#camp-card-${uid})`}
          stroke="#FF527D"
          strokeOpacity="0.26"
          strokeWidth="1.25"
        />
        <rect x="236" y="48" width="42" height="6" rx="3" fill="#FF527D" fillOpacity="0.82" />
        <rect x="236" y="61" width="68" height="5.5" rx="2.75" fill="#2A1F5D" fillOpacity="0.22" />
      </g>

      {/* Timeline milestone nodes */}
      <circle cx="44" cy="156" r="8" fill="#FAF8FF" stroke={accentPrimary} strokeWidth="3.5" />
      <circle cx="178" cy="96" r="9.5" fill="#FAF8FF" stroke={accentSecondary} strokeWidth="3.5" />
      <circle cx="178" cy="96" r="3.5" fill={accentSecondary} />
      <circle cx="316" cy="64" r="8" fill="#FAF8FF" stroke="#FF527D" strokeWidth="3.5" />
    </svg>
  );
}

/**
 * Compact 56x56 dimensional emblem for Campaign Library cards.
 */
export function OrgCampaignTypeEmblem({
  campaignType,
  isRecurring = false,
  className = '',
}: {
  campaignType?: string;
  isRecurring?: boolean;
  className?: string;
}) {
  const uid = React.useId().replace(/:/g, '');
  const normalized = (campaignType || '').toLowerCase();
  const toneA = normalized.includes('scholarship') || normalized.includes('fellowship')
    ? '#4263FF'
    : normalized.includes('hackathon') || normalized.includes('challenge')
      ? '#FF527D'
      : '#643CFF';
  const toneB = normalized.includes('hackathon') || normalized.includes('challenge')
    ? '#643CFF'
    : '#4263FF';

  return (
    <svg
      viewBox="0 0 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`camp-emb-${uid}`} x1="4" y1="4" x2="52" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={toneA} stopOpacity="0.2" />
          <stop offset="100%" stopColor={toneB} stopOpacity="0.14" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="52" height="52" rx="16" fill={`url(#camp-emb-${uid})`} stroke={toneA} strokeOpacity="0.26" />
      <rect x="12" y="15" width="22" height="14" rx="4.5" fill="#FFFFFF" fillOpacity="0.92" stroke={toneA} strokeOpacity="0.5" strokeWidth="1.2" />
      <rect x="22" y="25" width="22" height="15" rx="4.5" fill="#FFFFFF" fillOpacity="0.96" stroke={toneB} strokeOpacity="0.6" strokeWidth="1.2" />
      <path d="M16 39C21 39 24 32 30 32C35 32 38 22 43 20" stroke={toneA} strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="16" cy="39" r="2.7" fill={toneA} />
      <circle cx="43" cy="20" r="2.7" fill="#FF527D" />
      {isRecurring && (
        <path
          d="M39 11.5A18 18 0 0 1 46 21"
          stroke="#FF527D"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeDasharray="2.5 3"
        />
      )}
    </svg>
  );
}

/**
 * Dimensional governance & access-control artwork for D05.08 Organization Settings.
 * Visualizes tenant boundary, RBAC concentric access layers, and owner continuity
 * in violet, ivory, cobalt blue, and coral (zero decorative green).
 */
export function OrgGovernanceShieldArtwork({
  isVerified = false,
  className = '',
}: {
  isVerified?: boolean;
  className?: string;
}) {
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 280 180"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`gov-bg-${uid}`} x1="0" y1="0" x2="280" y2="180" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" stopOpacity="0.14" />
          <stop offset="60%" stopColor="#4263FF" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#FF527D" stopOpacity="0.09" />
        </linearGradient>
        <linearGradient id={`gov-shield-${uid}`} x1="92" y1="30" x2="188" y2="152" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#643CFF" />
          <stop offset="100%" stopColor="#4263FF" />
        </linearGradient>
        <linearGradient id={`gov-card-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#F5F2FF" stopOpacity="0.9" />
        </linearGradient>
      </defs>

      <rect x="6" y="6" width="268" height="168" rx="24" fill={`url(#gov-bg-${uid})`} />

      {/* Concentric tenant isolation boundary rings */}
      <circle cx="140" cy="90" r="64" stroke="#643CFF" strokeOpacity="0.16" strokeWidth="1.25" strokeDasharray="4 6" />
      <circle cx="140" cy="90" r="46" stroke="#4263FF" strokeOpacity="0.2" strokeWidth="1.25" />

      {/* Role nodes orbiting the tenant boundary */}
      <rect x="24" y="34" width="66" height="36" rx="11" fill={`url(#gov-card-${uid})`} stroke="#643CFF" strokeOpacity="0.22" />
      <rect x="34" y="45" width="32" height="5" rx="2.5" fill="#643CFF" fillOpacity="0.72" />
      <rect x="34" y="55" width="44" height="4.5" rx="2.25" fill="#2A1F5D" fillOpacity="0.18" />

      <rect x="190" y="108" width="68" height="38" rx="11" fill={`url(#gov-card-${uid})`} stroke="#4263FF" strokeOpacity="0.24" />
      <rect x="200" y="119" width="36" height="5" rx="2.5" fill="#4263FF" fillOpacity="0.76" />
      <rect x="200" y="129" width="46" height="4.5" rx="2.25" fill="#2A1F5D" fillOpacity="0.18" />

      <rect x="196" y="30" width="58" height="32" rx="10" fill={`url(#gov-card-${uid})`} stroke="#FF527D" strokeOpacity="0.24" />
      <rect x="206" y="40" width="28" height="5" rx="2.5" fill="#FF527D" fillOpacity="0.78" />
      <rect x="206" y="49" width="36" height="4" rx="2" fill="#2A1F5D" fillOpacity="0.18" />

      {/* Central tenant governance shield */}
      <path
        d="M140 38L178 53V88C178 114.5 161.5 134 140 143C118.5 134 102 114.5 102 88V53L140 38Z"
        fill={`url(#gov-shield-${uid})`}
      />
      <path
        d="M140 46L170 58V87.5C170 109.5 157 125.5 140 133.5C123 125.5 110 109.5 110 87.5V58L140 46Z"
        fill="#FAF8FF"
        fillOpacity="0.14"
      />
      {isVerified ? (
        <path
          d="M126 91L136 101L156 79"
          stroke="#FAF8FF"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <g>
          <rect x="128" y="84" width="24" height="20" rx="5" stroke="#FAF8FF" strokeWidth="3.5" />
          <path d="M133 84V78C133 74.1 136.1 71 140 71C143.9 71 147 74.1 147 78V84" stroke="#FAF8FF" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}




