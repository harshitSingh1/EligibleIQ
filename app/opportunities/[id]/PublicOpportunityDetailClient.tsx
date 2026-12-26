'use client';

import brief from '@/components/OpportunityBrief.module.css';
import { OpportunityFacts } from '@/components/OpportunityFacts';
import { Identity, Tags } from '@/components/ListingIdentity';
import React, { useState } from 'react';
import Link from 'next/link';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import {
  OpportunityRecord,
} from '@/lib/opportunities-data';
import { PublicOrganizationProfileView } from '@/lib/organizations/organization-engine';
import type { CanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';
import {
  Building2,
  ExternalLink,
  ArrowLeft,
  PanelsTopLeft as GuideSymbol,
  Share2,
  ChevronRight,
  Columns3,
} from 'lucide-react';
interface PublicOpportunityDetailClientProps {
  opportunity: OpportunityRecord;
  deadlineIntelligence: CanonicalDeadlineIntelligence;
  relatedOpportunities: OpportunityRecord[];
  organizationProfile: PublicOrganizationProfileView | null;
}

export function PublicOpportunityDetailClient({
  opportunity,
  deadlineIntelligence,
  relatedOpportunities,
  organizationProfile,
}: PublicOpportunityDetailClientProps) {
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(false);
    }
  };

  const dl = deadlineIntelligence;
  const applyLabel =
    dl.isApplicationsOpen && !dl.hasUncertainty
      ? 'Apply on official portal'
      : 'Check official source';
  const sourceLabel =
    opportunity.verificationStatus === 'officially_verified'
      ? 'Officially verified'
      : opportunity.verificationStatus === 'verified_third_party'
        ? 'Third-party verified'
        : 'Check source details';

return <>
<a href="#main-content" className="eiq-skip-link">Skip to details</a>
<main id="main-content" className="mx-auto max-w-6xl px-4 py-6">
<div className={brief.stack}>
<nav className={brief.tools}>
<Link href="/?tab=dashboard"><ArrowLeft/>Dashboard</Link>
<Link               href={`/opportunity-comparison?compare=${encodeURIComponent(opportunity.id)}`}
><Columns3/>Compare</Link>
<button onClick={handleCopyLink}><Share2/>{copiedLink?'Copied':'Share'}</button>
</nav>

<header className={brief.heading}>
  <Identity record={opportunity} logo={organizationProfile?.logoUrl}/>
  <h1>{opportunity.title}</h1>
</header>
<div className={brief.layout}>
<section className={brief.hero}>
{!dl.isApplicationsOpen && !dl.hasUncertainty && <strong>Applications closed</strong>}
{dl.hasUncertainty && <strong>Confirm dates with the organizer</strong>}
{dl.state==='closing_soon' && <strong>{dl.countdownLabel}</strong>}
<OpportunityFacts opportunity={opportunity} deadline={dl.istDisplayLabel}/>
<div className={brief.actions}>
{(opportunity.applicationUrl || opportunity.officialUrl) && <a href={opportunity.applicationUrl || opportunity.officialUrl} target="_blank" rel="noopener noreferrer">{applyLabel}<ExternalLink/></a>}
<Link                 href={`/?tab=discover&opp=${encodeURIComponent(opportunity.id)}`}
>Check my Passport &amp; track<ChevronRight/></Link>
</div>
</section>

<div className={brief.story}>
<section className={brief.chapter}>
  <h2><GuideSymbol/>Overview</h2>
  <p>{opportunity.summary}</p>
  <Tags record={opportunity}/>
  {opportunity.selectionProcess && <p><strong>Selection</strong> · {opportunity.selectionProcess}</p>}
</section>
<details open className={brief.fold}><summary><Building2/>Who can apply?</summary><div>
{[['Stage',opportunity.eligibleStages.join(', ')],['Degree',opportunity.eligibleDegrees?.join(', ')],['Batch',opportunity.eligibleBatches?.join(', ')],['Exam',opportunity.requiredExam]].map(([label,value])=>value && value!=='None' && <p key={label}><strong>{label}</strong> · {value}</p>)}
<p>Confirm all requirements in the official notice.</p></div></details>

{(opportunity.applicationInstructions || opportunity.requiredDocuments?.length) ?
<section className={brief.chapter}>
  <h2>How to apply</h2>
  <p>{opportunity.applicationInstructions}</p>
  {opportunity.requiredDocuments?.length ? <ul>{opportunity.requiredDocuments.map(doc=><li key={doc}>{doc}</li>)}</ul> : null}
</section> : null}
<section className={brief.chapter}>
  <h2><ExternalLink/>{sourceLabel}</h2>
  <p>{opportunity.sourceName} · Last checked {opportunity.lastChecked?.split('T')[0] || 'date unknown'}</p>
  {organizationProfile && <Link href={'/organizations/'+organizationProfile.slug}>About {opportunity.organization} ↗</Link>}
</section>
{relatedOpportunities.length>0 && <details open className={brief.fold}><summary><GuideSymbol/>Similar opportunities</summary>
<div>{relatedOpportunities.map(rel=><Link key={rel.id} href={'/opportunities/'+encodeURIComponent(rel.slug||rel.id)} className={brief.related}>{rel.title} · {rel.organization}<ChevronRight/></Link>)}</div></details>}
</div></div>
</div></main>
<PublicSiteFooter/>
</>
}
