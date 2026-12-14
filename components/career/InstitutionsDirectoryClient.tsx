'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  ExternalLink,
  MapPin,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import ExperienceState from '@/components/ExperienceState';
import type { EditorialProviderGroup } from '@/lib/discovery/program-directory';
import type { PublicOrganizationProfileView } from '@/lib/organizations/organization-engine';
import styles from './Directory.module.css';

type DirectoryScope = 'all' | 'editorial' | 'verified';

interface InstitutionsDirectoryClientProps {
  providers: readonly EditorialProviderGroup[];
  organizations: readonly PublicOrganizationProfileView[];
  organizationsAvailable: boolean;
}

export default function InstitutionsDirectoryClient({
  providers,
  organizations,
  organizationsAvailable,
}: InstitutionsDirectoryClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<DirectoryScope>('all');

  const normalizedQuery = query.trim().toLowerCase();

  const filteredProviders = providers.filter((provider) => {
    if (!normalizedQuery) return true;
    return [
      provider.name,
      provider.focus,
      ...provider.programs.map((p) => `${p.name} ${p.categoryLabel} ${p.overview}`),
    ]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery);
  });

  const filteredOrganizations = organizations.filter((org) => {
    if (!normalizedQuery) return true;
    return [
      org.displayName,
      org.organizationType,
      org.industryDomain,
      org.publicLocation,
      org.description,
    ]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery);
  });

  const showEditorial = scope === 'all' || scope === 'editorial';
  const showVerified = scope === 'all' || scope === 'verified';
  const hasFilter = scope !== 'all' || query.trim() !== '';

  const resetFilters = () => {
    setQuery('');
    setScope('all');
  };

  return (
    <>
      <section className={styles.section} id="directory-search" aria-labelledby="directory-controls-title">
        <div className={styles.sectionHead}>
          <div>
            <h2 id="directory-controls-title">
              Search providers &amp; <em>organizations.</em>
            </h2>
          </div>
          <p>
            Filter established editorial program organizers separately from registered EligibleIQ
            verified organization profiles.
          </p>
        </div>

        <div className={styles.studioPanel}>
          <div className={styles.toolbar}>
            <div className={styles.toolbarTop}>
              <label className={styles.search}>
                <Search size={19} aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Search Google, Linux Foundation, AICTE, NATS, NAPS, or verified organizations..."
                  aria-label="Search providers and organizations"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && query) {
                      e.preventDefault();
                      setQuery('');
                    }
                  }}
                />
                {query.length > 0 && (
                  <button
                    type="button"
                    className={styles.searchClear}
                    aria-label="Clear directory search"
                    onClick={() => setQuery('')}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </label>
            </div>

            <div className={styles.filterGroup} role="group" aria-label="Filter directory type">
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={scope === 'all'}
                onClick={() => setScope('all')}
              >
                All directories
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={scope === 'editorial'}
                onClick={() => setScope((prev) => (prev === 'editorial' ? 'all' : 'editorial'))}
              >
                Editorial program providers ({providers.length})
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={scope === 'verified'}
                onClick={() => setScope((prev) => (prev === 'verified' ? 'all' : 'verified'))}
              >
                Verified organization profiles ({organizations.length})
              </button>
            </div>

            <div className={styles.activeRow}>
              <p className={styles.resultCount} role="status">
                {showEditorial
                  ? `${filteredProviders.length} editorial ${filteredProviders.length === 1 ? 'provider' : 'providers'}`
                  : ''}
                {showEditorial && showVerified ? ' · ' : ''}
                {showVerified
                  ? organizationsAvailable
                    ? `${filteredOrganizations.length} verified ${filteredOrganizations.length === 1 ? 'profile' : 'profiles'}`
                    : 'Verified directory unavailable'
                  : ''}
              </p>
              {hasFilter && (
                <button type="button" className={styles.clearBtn} onClick={resetFilters}>
                  <X size={14} aria-hidden="true" />
                  Reset filters
                </button>
              )}
            </div>
          </div>

          <div className={styles.noticeBox} role="note">
            <ShieldAlert size={20} aria-hidden="true" />
            <div>
              <strong>Clear editorial vs. partner boundary:</strong> Editorial program providers are
              listed purely as an informational reference directory. They are{' '}
              <strong>not</strong> registered or endorsed EligibleIQ partners. Verified organization
              profiles represent organizations registered and verified directly on EligibleIQ.
            </div>
          </div>
        </div>
      </section>

      {showEditorial && (
        <section className={styles.section} id="editorial-providers" aria-labelledby="providers-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="providers-title">
                Editorial <em>program providers.</em>
              </h2>
            </div>
            <p>
              Informational directory of organizations running recurring student programs, not
              registered EligibleIQ partners.
            </p>
          </div>

          {filteredProviders.length === 0 ? (
            <ExperienceState
              kind="no-search-results"
              variant="section"
              headingLevel="h3"
              title="No editorial program providers match your search"
              description="Clear your search query to view every established program organizer."
              onRetry={resetFilters}
              retryLabel="Reset filters"
            />
          ) : (
            <div className={styles.gridThree}>
              {filteredProviders.map((provider, index) => (
                <article className={styles.card} key={provider.name}>
                  <div>
                    <div className={styles.cardTop}>
                      <span className={styles.indexTag}>
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className={styles.cuePill}>Editorial directory</span>
                    </div>
                    <h3 className="mt-3">{provider.name}</h3>
                    <p>{provider.focus}</p>
                    <div className={styles.cardLinks}>
                      {provider.programs.map((program) => (
                        <Link
                          key={program.slug}
                          href={`/programs/${program.slug}`}
                          className={styles.inlineProgramLink}
                        >
                          <span>{program.name}</span>
                          <ArrowUpRight size={15} aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  </div>
                  <div className={styles.cardFoot}>
                    <a
                      href={provider.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5"
                    >
                      Official website
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                    <span className="text-xs opacity-75">Informational</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {showVerified && (
        <section className={styles.section} id="verified-organizations" aria-labelledby="verified-orgs-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="verified-orgs-title">
                Verified <em>organization profiles.</em>
              </h2>
            </div>
            <Link className={styles.sectionLink} href="/organizations">
              Organization portal
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>

          {!organizationsAvailable ? (
            <ExperienceState
              kind="unavailable"
              variant="section"
              headingLevel="h3"
              title="Organization directory temporarily unavailable"
              description="Registered organization profiles could not be loaded right now. You can retry or browse editorial program guides above."
              onRetry={() => router.refresh()}
              retryLabel="Retry directory"
              actionHref="/organizations"
              actionLabel="Open organization portal"
            />
          ) : organizations.length === 0 ? (
            <ExperienceState
              kind="empty"
              variant="section"
              headingLevel="h3"
              title="No verified organization profiles are available yet"
              description="Verified partner profiles appear here only once an organization completes registration and verification on EligibleIQ."
              actionHref="/organizations"
              actionLabel="Organization portal"
            />
          ) : filteredOrganizations.length === 0 ? (
            <ExperienceState
              kind="no-search-results"
              variant="section"
              headingLevel="h3"
              title="No verified organization profiles match your search"
              description="Clear your search query to view all registered EligibleIQ partners."
              onRetry={resetFilters}
              retryLabel="Reset filters"
            />
          ) : (
            <div className={styles.gridThree}>
              {filteredOrganizations.map((org) => (
                <Link
                  className={styles.card}
                  key={org.id}
                  href={`/organizations/${encodeURIComponent(org.slug)}`}
                >
                  <div>
                    <div className={styles.cardTop}>
                      <span className={styles.indexTag}>
                        <Building2 size={15} className="inline mr-1" aria-hidden="true" />
                        {org.organizationType}
                      </span>
                      <span className={styles.cuePill}>
                        <BadgeCheck size={14} aria-hidden="true" />
                        Registered partner
                      </span>
                    </div>
                    <h3 className="mt-3">{org.displayName}</h3>
                    <p>{org.industryDomain}</p>
                    {org.publicLocation && (
                      <div className={styles.metaRow}>
                        <span>
                          <MapPin size={14} aria-hidden="true" />
                          {org.publicLocation}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className={styles.cardFoot}>
                    <span>Explore verified profile</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
