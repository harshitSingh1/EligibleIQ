'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  Globe,
  PlusCircle,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  SourceAcquisitionMethod,
  SourcePermissionStatus,
  SourceRegistryRecord,
  SourceTaxonomyCategorySlug,
} from '@/lib/ingestion/source-registry';
import type { ConnectorType } from '@/lib/ingestion/connectors/connector-registry';
import type { OpportunityCategory } from '@/lib/opportunities-data';
import {
  ACQUISITION_METHOD_OPTIONS,
  PERMISSION_STATUS_OPTIONS,
  REGION_SCOPE_OPTIONS,
  ROBOTS_STATUS_OPTIONS,
  SOURCE_CATEGORY_OPTIONS,
  SUPPORTED_OPPORTUNITY_CATEGORIES,
  isMethodAutomated,
  parseListInput,
} from '@/lib/admin/source-studio';
import styles from './AdminD06SourceStudio.module.css';

export interface RegisterSourceFormPayload {
  name: string;
  sourceCategory: SourceTaxonomyCategorySlug;
  ingestionMethod: SourceAcquisitionMethod;
  officialWebsiteUrl: string;
  sourceEndpointUrl: string;
  allowedDomains: string[];
  allowedPaths: string[];
  countryOrRegionScope: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  opportunityCategoriesSupported: OpportunityCategory[];
  permissionStatus: SourcePermissionStatus;
  permissionBasis: string;
  robotsTxtStatus: SourceRegistryRecord['robotsTxtStatus'];
  termsNotes: string;
  attributionRequirement: string;
  evidenceUrls: string[];
  pollingIntervalMinutes: number;
  rateLimitPerMinute: number;
  timeoutMs: number;
  maxRecordsPerRun: number;
  submitForVerificationImmediately: boolean;
  connectorConfig: {
    connectorType: ConnectorType;
    endpointUrl: string;
    httpMethod: 'GET' | 'POST';
    authMode: 'none' | 'api_key_header' | 'bearer_token_env' | 'oauth_partner';
    secretEnvVarName?: string;
    paginationConfig: {
      type: 'none' | 'cursor' | 'page_number' | 'link_header';
      maxPagesPerRun: number;
      pageSize?: number;
    };
    crawlPolicy: {
      respectRobotsTxt: boolean;
      maxDepth: number;
      maxResponseBytes: number;
      staticHtmlOnly: boolean;
    };
    geminiExtractionEnabled: boolean;
    isEnabled: boolean;
  };
}

interface AdminSourceRegistrationFormProps {
  canManage: boolean;
  submitting: boolean;
  onRegister: (payload: RegisterSourceFormPayload) => Promise<boolean>;
}

function defaultConnectorType(method: SourceAcquisitionMethod): ConnectorType {
  return (
    ACQUISITION_METHOD_OPTIONS.find((item) => item.value === method)?.connectorType ||
    'manual_and_org_submission'
  );
}

export default function AdminSourceRegistrationForm({
  canManage,
  submitting,
  onRegister,
}: AdminSourceRegistrationFormProps) {
  const [name, setName] = useState('');
  const [sourceCategory, setSourceCategory] = useState<SourceTaxonomyCategorySlug>(
    'official_government_ministry'
  );
  const [ingestionMethod, setIngestionMethod] =
    useState<SourceAcquisitionMethod>('official_api');
  const [officialWebsiteUrl, setOfficialWebsiteUrl] = useState('');
  const [sourceEndpointUrl, setSourceEndpointUrl] = useState('');
  const [allowedDomainsText, setAllowedDomainsText] = useState('');
  const [allowedPathsText, setAllowedPathsText] = useState('');
  const [regionScope, setRegionScope] = useState<
    'Pan-India' | 'Regional (India)' | 'Global (Open to India)'
  >('Pan-India');
  const [categories, setCategories] = useState<OpportunityCategory[]>(['Internships']);

  const [permissionStatus, setPermissionStatus] =
    useState<SourcePermissionStatus>('documented_public_api');
  const [permissionBasis, setPermissionBasis] = useState('');
  const [robotsTxtStatus, setRobotsTxtStatus] =
    useState<SourceRegistryRecord['robotsTxtStatus']>('not_applicable_api_or_feed');
  const [evidenceUrlsText, setEvidenceUrlsText] = useState('');
  const [termsNotes, setTermsNotes] = useState('');
  const [attributionRequirement, setAttributionRequirement] = useState('');

  const [pollingIntervalMinutes, setPollingIntervalMinutes] = useState(720);
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState(10);
  const [timeoutMs, setTimeoutMs] = useState(8000);
  const [maxRecordsPerRun, setMaxRecordsPerRun] = useState(50);

  const [authMode, setAuthMode] = useState<
    'none' | 'api_key_header' | 'bearer_token_env' | 'oauth_partner'
  >('none');
  const [secretEnvVarName, setSecretEnvVarName] = useState('');
  const [paginationType, setPaginationType] = useState<
    'none' | 'cursor' | 'page_number' | 'link_header'
  >('cursor');
  const [maxPagesPerRun, setMaxPagesPerRun] = useState(2);
  const [maxResponseBytesKb, setMaxResponseBytesKb] = useState(512);
  const [geminiExtractionEnabled, setGeminiExtractionEnabled] = useState(false);

  const [validationError, setValidationError] = useState<string | null>(null);

  const handleMethodChange = (nextMethod: SourceAcquisitionMethod) => {
    setIngestionMethod(nextMethod);
    if (nextMethod === 'official_api' || nextMethod === 'authorized_partner_feed') {
      setPermissionStatus(
        nextMethod === 'authorized_partner_feed'
          ? 'explicit_written_permission'
          : 'documented_public_api'
      );
      setRobotsTxtStatus('not_applicable_api_or_feed');
      setPaginationType('cursor');
    } else if (nextMethod === 'rss_atom_feed') {
      setPermissionStatus('public_feed_permitted');
      setRobotsTxtStatus('not_applicable_api_or_feed');
      setPaginationType('none');
    } else if (nextMethod === 'permitted_public_web_crawler') {
      setPermissionStatus('robots_txt_permitted');
      setRobotsTxtStatus('unverified');
      setPaginationType('none');
    } else {
      setPermissionStatus('explicit_written_permission');
      setRobotsTxtStatus('not_applicable_api_or_feed');
      setPaginationType('none');
    }
  };

  const handleCategoryToggle = (cat: OpportunityCategory) => {
    setCategories((prev) => {
      if (prev.includes(cat)) {
        return prev.length > 1 ? prev.filter((item) => item !== cat) : prev;
      }
      return [...prev, cat];
    });
  };

  const submitForm = async (submitForVerificationImmediately: boolean) => {
    setValidationError(null);
    if (name.trim().length < 3) {
      setValidationError('Enter an official source name of at least 3 characters.');
      return;
    }
    if (!officialWebsiteUrl.trim().startsWith('http') || !sourceEndpointUrl.trim().startsWith('http')) {
      setValidationError('Enter valid https:// official website and source endpoint URLs.');
      return;
    }
    if (permissionBasis.trim().length < 8) {
      setValidationError(
        'Document the permission basis (at least 8 characters), such as API documentation terms, public feed policy, or written partner approval.'
      );
      return;
    }
    if (authMode !== 'none' && !secretEnvVarName.trim()) {
      setValidationError(
        'Provide the server environment variable name holding the credential when auth mode is enabled.'
      );
      return;
    }

    const ok = await onRegister({
      name: name.trim(),
      sourceCategory,
      ingestionMethod,
      officialWebsiteUrl: officialWebsiteUrl.trim(),
      sourceEndpointUrl: sourceEndpointUrl.trim(),
      allowedDomains: parseListInput(allowedDomainsText),
      allowedPaths: parseListInput(allowedPathsText),
      countryOrRegionScope: regionScope,
      opportunityCategoriesSupported: categories,
      permissionStatus,
      permissionBasis: permissionBasis.trim(),
      robotsTxtStatus,
      termsNotes: termsNotes.trim(),
      attributionRequirement: attributionRequirement.trim(),
      evidenceUrls: parseListInput(evidenceUrlsText),
      pollingIntervalMinutes,
      rateLimitPerMinute,
      timeoutMs,
      maxRecordsPerRun,
      submitForVerificationImmediately,
      connectorConfig: {
        connectorType: defaultConnectorType(ingestionMethod),
        endpointUrl: sourceEndpointUrl.trim(),
        httpMethod: 'GET',
        authMode,
        ...(authMode !== 'none' && secretEnvVarName.trim()
          ? { secretEnvVarName: secretEnvVarName.trim() }
          : {}),
        paginationConfig: {
          type: paginationType,
          maxPagesPerRun: Math.max(1, Math.min(10, maxPagesPerRun)),
          pageSize: Math.min(100, maxRecordsPerRun),
        },
        crawlPolicy: {
          respectRobotsTxt: true,
          maxDepth: 1,
          maxResponseBytes: Math.max(64, Math.min(4096, maxResponseBytesKb)) * 1024,
          staticHtmlOnly: true,
        },
        geminiExtractionEnabled,
        isEnabled: true,
      },
    });

    if (ok) {
      setName('');
      setOfficialWebsiteUrl('');
      setSourceEndpointUrl('');
      setAllowedDomainsText('');
      setAllowedPathsText('');
      setPermissionBasis('');
      setEvidenceUrlsText('');
      setTermsNotes('');
      setAttributionRequirement('');
      setSecretEnvVarName('');
    }
  };

  if (!canManage) {
    return (
      <div className={styles.emptyState}>
        <ShieldCheck className="w-7 h-7 opacity-70" />
        <h3 className={styles.emptyTitle}>Source registration requires manage_sources permission</h3>
        <p className={styles.emptyBody}>
          Your current role can inspect source health, staging queues, and run logs, while source
          registration and governance updates are restricted to Admins and Super Admins.
        </p>
      </div>
    );
  }

  return (
    <div className={styles.registerLayout}>
      <div className={styles.formCard}>
        {validationError && (
          <div className={`${styles.noticeBanner} ${styles.noticeError}`} role="alert">
            <span>{validationError}</span>
          </div>
        )}

        {/* Section 1: Official Source Identity & Category */}
        <div className={styles.fieldGroup}>
          <div className={styles.formStepHeader}>
            <span className={styles.stepIndex}>1</span>
            <div>
              <h3 className={styles.sectionHeading}>Official Identity &amp; Source Category</h3>
              <p className={styles.sectionSubtext}>
                Register an authoritative domain and map it to its institutional trust category.
              </p>
            </div>
          </div>
        </div>

        <div className={styles.formGridTwo}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Source display name *</span>
            <input
              type="text"
              className={styles.inputField}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. ISRO Careers & Research Portal"
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Source taxonomy category *</span>
            <select
              className={styles.selectField}
              value={sourceCategory}
              onChange={(e) =>
                setSourceCategory(e.target.value as SourceTaxonomyCategorySlug)
              }
            >
              {SOURCE_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.slug} value={opt.slug}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Official website URL *</span>
            <input
              type="url"
              className={styles.inputField}
              value={officialWebsiteUrl}
              onChange={(e) => setOfficialWebsiteUrl(e.target.value)}
              placeholder="https://www.organization.gov.in"
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Source endpoint / feed / listing URL *</span>
            <input
              type="url"
              className={styles.inputField}
              value={sourceEndpointUrl}
              onChange={(e) => setSourceEndpointUrl(e.target.value)}
              placeholder="https://www.organization.gov.in/opportunities/feed.xml"
            />
          </label>
        </div>

        <div className={styles.formGridTwo}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Geographic scope</span>
            <select
              className={styles.selectField}
              value={regionScope}
              onChange={(e) =>
                setRegionScope(
                  e.target.value as 'Pan-India' | 'Regional (India)' | 'Global (Open to India)'
                )
              }
            >
              {REGION_SCOPE_OPTIONS.map((scope) => (
                <option key={scope} value={scope}>
                  {scope}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Supported opportunity categories *</span>
            <div className={styles.checkboxGrid}>
              {SUPPORTED_OPPORTUNITY_CATEGORIES.map((cat) => {
                const checked = categories.includes(cat);
                return (
                  <label
                    key={cat}
                    className={`${styles.checkboxItem} ${checked ? styles.checkboxItemActive : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleCategoryToggle(cat)}
                    />
                    <span>{cat}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Section 2: Acquisition Method & Connector */}
        <div className={styles.fieldGroup}>
          <div className={styles.formStepHeader}>
            <span className={styles.stepIndex}>2</span>
            <div>
              <h3 className={styles.sectionHeading}>Acquisition Method &amp; Connector</h3>
              <p className={styles.sectionSubtext}>
                Choose how records enter the private staging queue. Credentials are referenced by
                server environment variable name only.
              </p>
            </div>
          </div>
        </div>

        <div className={styles.formGridTwo}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Acquisition method *</span>
            <select
              className={styles.selectField}
              value={ingestionMethod}
              onChange={(e) =>
                handleMethodChange(e.target.value as SourceAcquisitionMethod)
              }
            >
              {ACQUISITION_METHOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className={styles.fieldHint}>
              {ACQUISITION_METHOD_OPTIONS.find((item) => item.value === ingestionMethod)?.summary}
            </span>
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Connector authentication mode</span>
            <select
              className={styles.selectField}
              value={authMode}
              onChange={(e) =>
                setAuthMode(
                  e.target.value as
                    | 'none'
                    | 'api_key_header'
                    | 'bearer_token_env'
                    | 'oauth_partner'
                )
              }
            >
              <option value="none">None (public endpoint)</option>
              <option value="api_key_header">API key header (server env var)</option>
              <option value="bearer_token_env">Bearer token (server env var)</option>
              <option value="oauth_partner">OAuth partner credential (server env var)</option>
            </select>
          </label>
        </div>

        {authMode !== 'none' && (
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Server secret environment variable name *</span>
            <input
              type="text"
              className={styles.inputField}
              value={secretEnvVarName}
              onChange={(e) => setSecretEnvVarName(e.target.value)}
              placeholder="e.g. PARTNER_PORTAL_API_KEY (never paste raw secrets here)"
            />
          </label>
        )}

        {isMethodAutomated(ingestionMethod) && (
          <div className={styles.formGridFour}>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Pagination mode</span>
              <select
                className={styles.selectField}
                value={paginationType}
                onChange={(e) =>
                  setPaginationType(
                    e.target.value as 'none' | 'cursor' | 'page_number' | 'link_header'
                  )
                }
              >
                <option value="none">Single page</option>
                <option value="cursor">Cursor</option>
                <option value="page_number">Page number</option>
                <option value="link_header">Link header</option>
              </select>
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Max pages / run</span>
              <input
                type="number"
                min={1}
                max={10}
                className={styles.inputField}
                value={maxPagesPerRun}
                onChange={(e) => setMaxPagesPerRun(Number(e.target.value) || 1)}
              />
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Max payload (KB)</span>
              <input
                type="number"
                min={64}
                max={4096}
                className={styles.inputField}
                value={maxResponseBytesKb}
                onChange={(e) => setMaxResponseBytesKb(Number(e.target.value) || 512)}
              />
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Structured assist</span>
              <label className={styles.checkboxItem}>
                <input
                  type="checkbox"
                  checked={geminiExtractionEnabled}
                  onChange={(e) => setGeminiExtractionEnabled(e.target.checked)}
                />
                <span>Enable AI parser</span>
              </label>
            </label>
          </div>
        )}

        {/* Section 3: Permission Evidence, Domains, Paths & robots.txt */}
        <div className={styles.fieldGroup}>
          <div className={styles.formStepHeader}>
            <span className={styles.stepIndex}>3</span>
            <div>
              <h3 className={styles.sectionHeading}>
                Permission Evidence, Allowlists &amp; robots.txt
              </h3>
              <p className={styles.sectionSubtext}>
                Restrict outbound fetches strictly to verified hostnames and path prefixes. Never
                invent permission claims.
              </p>
            </div>
          </div>
        </div>

        <div className={styles.formGridTwo}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Permission status *</span>
            <select
              className={styles.selectField}
              value={permissionStatus}
              onChange={(e) => setPermissionStatus(e.target.value as SourcePermissionStatus)}
            >
              {PERMISSION_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>robots.txt status *</span>
            <select
              className={styles.selectField}
              value={robotsTxtStatus}
              onChange={(e) =>
                setRobotsTxtStatus(
                  e.target.value as SourceRegistryRecord['robotsTxtStatus']
                )
              }
            >
              {ROBOTS_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Permission basis &amp; review evidence *</span>
          <textarea
            className={styles.textareaField}
            value={permissionBasis}
            onChange={(e) => setPermissionBasis(e.target.value)}
            placeholder="Describe the verified legal or technical authorization (e.g. Official public RSS feed published on careers portal; robots.txt verified to permit /notices)."
          />
        </label>

        <div className={styles.formGridTwo}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Permitted domains (comma or line separated)</span>
            <textarea
              className={styles.textareaField}
              value={allowedDomainsText}
              onChange={(e) => setAllowedDomainsText(e.target.value)}
              placeholder="careers.organization.gov.in&#10;notices.organization.gov.in"
            />
            <span className={styles.fieldHint}>
              Canonical website and endpoint domains are automatically included.
            </span>
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Permitted URL path prefixes (optional)</span>
            <textarea
              className={styles.textareaField}
              value={allowedPathsText}
              onChange={(e) => setAllowedPathsText(e.target.value)}
              placeholder="/opportunities/&#10;/feeds/fellowships"
            />
            <span className={styles.fieldHint}>
              When set, redirects or fetches outside these paths are rejected by the SSRF guard.
            </span>
          </label>
        </div>

        <div className={styles.formGridTwo}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Permission / terms evidence URLs</span>
            <textarea
              className={styles.textareaField}
              value={evidenceUrlsText}
              onChange={(e) => setEvidenceUrlsText(e.target.value)}
              placeholder="https://www.organization.gov.in/robots.txt&#10;https://www.organization.gov.in/api-terms"
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Terms notes &amp; attribution requirement</span>
            <textarea
              className={styles.textareaField}
              value={termsNotes}
              onChange={(e) => setTermsNotes(e.target.value)}
              placeholder="Record rate expectations, attribution requirements, or crawl-delay policies."
            />
          </label>
        </div>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Attribution statement (optional)</span>
          <input
            type="text"
            className={styles.inputField}
            value={attributionRequirement}
            onChange={(e) => setAttributionRequirement(e.target.value)}
            placeholder="Cite official portal name and link directly to the canonical notice URL."
          />
        </label>

        {/* Section 4: Operational Bounds */}
        <div className={styles.fieldGroup}>
          <div className={styles.formStepHeader}>
            <span className={styles.stepIndex}>4</span>
            <div>
              <h3 className={styles.sectionHeading}>
                Operational Polling, Rate Limits &amp; Safety Caps
              </h3>
              <p className={styles.sectionSubtext}>
                Bounded server limits prevent upstream overload and isolate slow endpoints.
              </p>
            </div>
          </div>
        </div>

        <div className={styles.formGridFour}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Polling interval (min)</span>
            <input
              type="number"
              min={5}
              max={43200}
              className={styles.inputField}
              value={pollingIntervalMinutes}
              onChange={(e) => setPollingIntervalMinutes(Number(e.target.value) || 720)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Rate limit (req/min)</span>
            <input
              type="number"
              min={1}
              max={120}
              className={styles.inputField}
              value={rateLimitPerMinute}
              onChange={(e) => setRateLimitPerMinute(Number(e.target.value) || 10)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Timeout (ms)</span>
            <input
              type="number"
              min={500}
              max={30000}
              className={styles.inputField}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value) || 8000)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Max records / run</span>
            <input
              type="number"
              min={1}
              max={500}
              className={styles.inputField}
              value={maxRecordsPerRun}
              onChange={(e) => setMaxRecordsPerRun(Number(e.target.value) || 50)}
            />
          </label>
        </div>

        <div className={styles.actionRow}>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={submitting}
            onClick={() => void submitForm(true)}
          >
            <PlusCircle className="w-4 h-4" />
            {submitting ? 'Saving...' : 'Register & Submit for Verification'}
          </button>
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={submitting}
            onClick={() => void submitForm(false)}
          >
            Save as Draft
          </button>
        </div>
      </div>

      <aside className={styles.guidanceAside}>
        <h3 className={styles.sectionHeading}>
          <ShieldCheck className="w-4 h-4" />
          Governed Registration Rules
        </h3>
        <ul className={styles.checklistList}>
          <li className={styles.checklistItem}>
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              New sources always start in <strong>Draft</strong> or{' '}
              <strong>Pending Verification</strong>. No external source is ever auto-activated.
            </span>
          </li>
          <li className={styles.checklistItem}>
            <Globe className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Private IP ranges, loopback hosts, cloud metadata endpoints, and unallowlisted
              redirects are rejected server-side by the DNS-pinned SSRF guard.
            </span>
          </li>
          <li className={styles.checklistItem}>
            <SlidersHorizontal className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Automated public crawling requires <code>robotsTxtStatus = allowed</code> and
              static HTML only. Login-gated or paywalled sites are always refused.
            </span>
          </li>
          <li className={styles.checklistItem}>
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              All extracted records land in private Firestore staging and require explicit
              moderator review before publishing to students.
            </span>
          </li>
        </ul>
      </aside>
    </div>
  );
}
