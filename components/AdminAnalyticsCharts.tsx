'use client';

import React, { useState } from 'react';
import styles from './AdminD06AnalyticsAudit.module.css';
import {
  formatMetricNumber,
  formatMetricPercent,
  formatShortDate,
  NOT_AVAILABLE_LABEL,
} from '@/lib/admin/analytics-audit';

export interface CoverageBarDatum {
  key: string;
  label: string;
  value: number;
  secondaryValue?: number;
  sharePercent?: number | null;
  secondaryLabel?: string;
}

export function CoverageBarChart({
  title,
  items,
  accent = 'iris',
  primarySeriesLabel = 'Total',
  secondarySeriesLabel = 'Published',
  emptyMessage = 'No recorded items available for this dimension.',
}: {
  title: string;
  items: CoverageBarDatum[];
  accent?: 'iris' | 'blue' | 'coral';
  primarySeriesLabel?: string;
  secondarySeriesLabel?: string;
  emptyMessage?: string;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  if (items.length === 0) {
    return (
      <div className={styles.emptyStateBox}>
        <p className={styles.noticeTitle}>{title}</p>
        <p className={styles.noticeBody}>{emptyMessage}</p>
      </div>
    );
  }

  const maxValue = Math.max(1, ...items.map((item) => item.value));
  const rowHeight = 32;
  const chartWidth = 640;
  const labelWidth = 178;
  const valueColWidth = 96;
  const barAreaWidth = chartWidth - labelWidth - valueColWidth;
  const svgHeight = items.length * rowHeight + 12;

  const activeItem = items.find((item) => item.key === activeKey) || items[0];
  const hasSecondary = items.some((item) => typeof item.secondaryValue === 'number');

  const barClass =
    accent === 'blue'
      ? styles.chartBarBlue
      : accent === 'coral'
        ? styles.chartBarCoral
        : styles.chartBarIris;

  const secondaryBarClass =
    accent === 'iris' ? styles.chartBarIrisSoft : styles.chartBarSlate;

  return (
    <div className={styles.chartFrame}>
      <div className={styles.chartReadout} aria-live="polite">
        <span>
          <strong>{activeItem.label}</strong>: {formatMetricNumber(activeItem.value)}{' '}
          {primarySeriesLabel.toLowerCase()}
          {typeof activeItem.secondaryValue === 'number'
            ? ` (${formatMetricNumber(activeItem.secondaryValue)} ${secondarySeriesLabel.toLowerCase()})`
            : ''}
        </span>
        <span>
          {typeof activeItem.sharePercent === 'number'
            ? `Share: ${formatMetricPercent(activeItem.sharePercent)}`
            : activeItem.secondaryLabel || 'Recorded count'}
        </span>
      </div>

      <svg
        className={styles.chartSvg}
        viewBox={`0 0 ${chartWidth} ${svgHeight}`}
        role="img"
        aria-label={`${title} bar chart`}
      >
        <desc>
          {items.map((item) => `${item.label}: ${formatMetricNumber(item.value)}`).join('; ')}
        </desc>
        {items.map((item, idx) => {
          const y = idx * rowHeight + 6;
          const totalBarW = item.value > 0 ? Math.max(4, (item.value / maxValue) * barAreaWidth) : 0;
          const secVal = typeof item.secondaryValue === 'number' ? item.secondaryValue : null;
          const secBarW =
            secVal !== null && secVal > 0
              ? Math.max(4, Math.min(totalBarW, (secVal / maxValue) * barAreaWidth))
              : 0;
          const isDimmed = activeKey !== null && activeKey !== item.key;
          const shortLabel =
            item.label.length > 24 ? `${item.label.slice(0, 23)}...` : item.label;

          return (
            <g
              key={item.key}
              className={styles.chartInteractiveRow}
              tabIndex={0}
              role="button"
              aria-pressed={activeKey === item.key}
              aria-label={`${item.label}: ${formatMetricNumber(item.value)} ${primarySeriesLabel}`}
              onMouseEnter={() => setActiveKey(item.key)}
              onMouseLeave={() => setActiveKey(null)}
              onFocus={() => setActiveKey(item.key)}
              onBlur={() => setActiveKey(null)}
              onClick={() => setActiveKey((prev) => (prev === item.key ? null : item.key))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveKey((prev) => (prev === item.key ? null : item.key));
                }
              }}
            >
              <text x={0} y={y + 16} className={styles.chartAxisLabel}>
                {shortLabel}
              </text>

              <rect
                x={labelWidth}
                y={y + 5}
                width={barAreaWidth}
                height={14}
                rx={7}
                className={styles.chartTrack}
              />

              {totalBarW > 0 && (
                <rect
                  x={labelWidth}
                  y={y + 5}
                  width={totalBarW}
                  height={14}
                  rx={7}
                  className={`${hasSecondary ? secondaryBarClass : barClass} ${isDimmed ? styles.chartBarDimmed : ''}`}
                />
              )}

              {secBarW > 0 && (
                <rect
                  x={labelWidth}
                  y={y + 5}
                  width={secBarW}
                  height={14}
                  rx={7}
                  className={`${barClass} ${isDimmed ? styles.chartBarDimmed : ''}`}
                />
              )}

              <text
                x={chartWidth - 2}
                y={y + 16}
                textAnchor="end"
                className={styles.chartValueLabel}
              >
                {typeof item.secondaryValue === 'number'
                  ? `${formatMetricNumber(item.secondaryValue)} / ${formatMetricNumber(item.value)}`
                  : formatMetricNumber(item.value)}
              </text>
            </g>
          );
        })}
      </svg>

      {hasSecondary && (
        <div className={styles.chartLegend}>
          <span className={styles.legendItem}>
            <span className={`${styles.legendSwatch} ${styles.swatchIris}`} />
            {secondarySeriesLabel}
          </span>
          <span className={styles.legendItem}>
            <span className={`${styles.legendSwatch} ${styles.swatchIrisSoft}`} />
            {primarySeriesLabel} (including non-published)
          </span>
        </div>
      )}
    </div>
  );
}

export interface SegmentedDatum {
  key: string;
  label: string;
  value: number;
  tone: 'iris' | 'irisSoft' | 'blue' | 'coral' | 'slate';
}

export function SegmentedDistributionChart({
  title,
  segments,
  emptyMessage = 'Not available in current dataset.',
}: {
  title: string;
  segments: SegmentedDatum[];
  emptyMessage?: string;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const total = segments.reduce((sum, seg) => sum + seg.value, 0);

  if (total <= 0) {
    return (
      <div className={styles.emptyStateBox}>
        <p className={styles.noticeTitle}>{title}</p>
        <p className={styles.noticeBody}>{emptyMessage}</p>
      </div>
    );
  }

  const barWidth = 600;
  const barHeight = 22;

  const activeSeg = segments.find((s) => s.key === activeKey) || segments[0];
  const activePct = (activeSeg.value / total) * 100;

  const toneBarClass = (tone: SegmentedDatum['tone']) => {
    switch (tone) {
      case 'iris':
        return styles.chartBarIris;
      case 'irisSoft':
        return styles.chartBarIrisSoft;
      case 'blue':
        return styles.chartBarBlue;
      case 'coral':
        return styles.chartBarCoral;
      default:
        return styles.chartBarSlate;
    }
  };

  const toneSwatchClass = (tone: SegmentedDatum['tone']) => {
    switch (tone) {
      case 'iris':
        return styles.swatchIris;
      case 'irisSoft':
        return styles.swatchIrisSoft;
      case 'blue':
        return styles.swatchBlue;
      case 'coral':
        return styles.swatchCoral;
      default:
        return styles.swatchSlate;
    }
  };

  return (
    <div className={styles.chartFrame}>
      <div className={styles.chartReadout} aria-live="polite">
        <span>
          <strong>{activeSeg.label}</strong>: {formatMetricNumber(activeSeg.value)} of{' '}
          {formatMetricNumber(total)}
        </span>
        <span>{formatMetricPercent(activePct)}</span>
      </div>

      <svg
        className={styles.chartSvg}
        viewBox={`0 0 ${barWidth} ${barHeight + 6}`}
        role="img"
        aria-label={`${title} segmented distribution`}
      >
        <desc>
          {segments.map((seg) => `${seg.label}: ${formatMetricNumber(seg.value)}`).join('; ')}
        </desc>
        <rect
          x={0}
          y={3}
          width={barWidth}
          height={barHeight}
          rx={11}
          className={styles.chartTrack}
        />
        {segments.map((seg, index) => {
          if (seg.value <= 0) return null;
          const width = (seg.value / total) * barWidth;
          const x = segments.slice(0, index).reduce((sum, previous) => sum + Math.max(0, previous.value), 0) / total * barWidth;
          const isDimmed = activeKey !== null && activeKey !== seg.key;

          return (
            <g
              key={seg.key}
              className={styles.chartInteractiveRow}
              tabIndex={0}
              role="button"
              aria-pressed={activeKey === seg.key}
              aria-label={`${seg.label}: ${formatMetricNumber(seg.value)} (${formatMetricPercent((seg.value / total) * 100)})`}
              onMouseEnter={() => setActiveKey(seg.key)}
              onMouseLeave={() => setActiveKey(null)}
              onFocus={() => setActiveKey(seg.key)}
              onBlur={() => setActiveKey(null)}
              onClick={() => setActiveKey((prev) => (prev === seg.key ? null : seg.key))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveKey((prev) => (prev === seg.key ? null : seg.key));
                }
              }}
            >
              <rect
                x={x}
                y={3}
                width={Math.max(2, width - 1.5)}
                height={barHeight}
                rx={4}
                className={`${toneBarClass(seg.tone)} ${isDimmed ? styles.chartBarDimmed : ''}`}
              />
            </g>
          );
        })}
      </svg>

      <div className={styles.chartLegend}>
        {segments.map((seg) => (
          <span key={seg.key} className={styles.legendItem}>
            <span className={`${styles.legendSwatch} ${toneSwatchClass(seg.tone)}`} />
            {seg.label}: <strong>{formatMetricNumber(seg.value)}</strong> (
            {formatMetricPercent((seg.value / total) * 100)})
          </span>
        ))}
      </div>
    </div>
  );
}

export function DiscoveryFunnelChart({
  opportunityViews,
  opportunitySaves,
  externalApplyLinkClicks,
  applicationStarts,
  recordedOutcomeEvents,
  recordedConfirmedSubmissions,
  viewToSaveRatePercent,
  saveToExternalClickRatePercent,
}: {
  opportunityViews: number | null;
  opportunitySaves: number | null;
  externalApplyLinkClicks: number | null;
  applicationStarts: number | null;
  recordedOutcomeEvents: number | null;
  recordedConfirmedSubmissions: number | null;
  viewToSaveRatePercent: number | null;
  saveToExternalClickRatePercent: number | null;
}) {
  const numericCounts = [
    opportunityViews ?? 0,
    opportunitySaves ?? 0,
    externalApplyLinkClicks ?? 0,
    applicationStarts ?? 0,
    recordedOutcomeEvents ?? 0,
  ];
  const maxCount = Math.max(1, ...numericCounts);
  const svgWidth = 640;
  const svgHeight = 96;
  const colW = svgWidth / 5;

  const bars = [
    { label: 'Views', value: opportunityViews, cls: styles.chartBarIris },
    { label: 'Saves', value: opportunitySaves, cls: styles.chartBarIrisSoft },
    { label: 'External clicks', value: externalApplyLinkClicks, cls: styles.chartBarBlue },
    { label: 'App starts', value: applicationStarts, cls: styles.chartBarIris },
    { label: 'Recorded outcomes', value: recordedOutcomeEvents, cls: styles.chartBarCoral },
  ];

  return (
    <div className={styles.funnelGrid}>
      <svg
        className={styles.chartSvg}
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        role="img"
        aria-label="Student discovery funnel separating external apply-link clicks from application starts and student-recorded outcomes"
      >
        <desc>
          {bars.map((b) => `${b.label}: ${formatMetricNumber(b.value)}`).join('; ')}
        </desc>
        {bars.map((bar, idx) => {
          const x = idx * colW + 10;
          const w = colW - 20;
          const v = typeof bar.value === 'number' ? bar.value : 0;
          const h = v > 0 ? Math.max(6, (v / maxCount) * 58) : 0;
          const y = 66 - h;

          return (
            <g key={bar.label}>
              <rect x={x} y={8} width={w} height={58} rx={8} className={styles.chartTrack} />
              {h > 0 && <rect x={x} y={y} width={w} height={h} rx={8} className={bar.cls} />}
              <text x={x + w / 2} y={86} textAnchor="middle" className={styles.chartSubLabel}>
                {bar.label}
              </text>
            </g>
          );
        })}
      </svg>

      <div className={styles.funnelStageList}>
        <div className={styles.funnelCard}>
          <span className={styles.funnelStepTag}>Step 1 · Discovery</span>
          <span className={styles.funnelStepLabel}>Opportunity views</span>
          <span className={styles.funnelStepCount}>{formatMetricNumber(opportunityViews)}</span>
          <span className={styles.funnelStepNote}>
            Server-recorded student detail views in selected window.
          </span>
        </div>

        <div className={styles.funnelCard}>
          <span className={styles.funnelStepTag}>Step 2 · Shortlist</span>
          <span className={styles.funnelStepLabel}>Opportunity saves</span>
          <span className={styles.funnelStepCount}>{formatMetricNumber(opportunitySaves)}</span>
          <span className={styles.funnelStepNote}>
            View to save: {formatMetricPercent(viewToSaveRatePercent)}
          </span>
        </div>

        <div className={`${styles.funnelCard} ${styles.funnelCardExternal}`}>
          <span className={`${styles.funnelStepTag} ${styles.funnelStepTagBlue}`}>
            Outbound · Unconfirmed
          </span>
          <span className={styles.funnelStepLabel}>External apply clicks</span>
          <span className={styles.funnelStepCount}>
            {formatMetricNumber(externalApplyLinkClicks)}
          </span>
          <span className={styles.funnelStepNote}>
            Clicks to official external portals only (not confirmed submissions). Save to click:{' '}
            {formatMetricPercent(saveToExternalClickRatePercent)}
          </span>
        </div>

        <div className={styles.funnelCard}>
          <span className={styles.funnelStepTag}>Tracker · Started</span>
          <span className={styles.funnelStepLabel}>Application starts</span>
          <span className={styles.funnelStepCount}>{formatMetricNumber(applicationStarts)}</span>
          <span className={styles.funnelStepNote}>
            Students who explicitly opened or started an application tracker item.
          </span>
        </div>

        <div className={`${styles.funnelCard} ${styles.funnelCardConfirmed}`}>
          <span className={`${styles.funnelStepTag} ${styles.funnelStepTagCoral}`}>
            Student-Recorded
          </span>
          <span className={styles.funnelStepLabel}>Recorded outcomes</span>
          <span className={styles.funnelStepCount}>
            {formatMetricNumber(recordedOutcomeEvents)}
          </span>
          <span className={styles.funnelStepNote}>
            Confirmed submissions / post-submission stages:{' '}
            {recordedConfirmedSubmissions !== null
              ? formatMetricNumber(recordedConfirmedSubmissions)
              : NOT_AVAILABLE_LABEL}
          </span>
        </div>
      </div>
    </div>
  );
}

export interface IngestionRunPoint {
  id: string;
  startedAt: string;
  sourcesEvaluated: number;
  sourcesFailed: number;
  recordsDiscovered: number;
  recordsStaged: number;
  recordsRejected: number;
}

export function IngestionOutcomeChart({ runs }: { runs: IngestionRunPoint[] }) {
  const [activeId, setActiveId] = useState<string | null>(null);

  if (runs.length === 0) {
    return (
      <div className={styles.emptyStateBox}>
        <p className={styles.noticeTitle}>No ingestion runs recorded in this window</p>
        <p className={styles.noticeBody}>
          No durable ingestion runs were found for the selected time window. Absence of runs does
          not indicate healthy synchronization.
        </p>
      </div>
    );
  }

  const ordered = [...runs].reverse();
  const maxRecords = Math.max(
    1,
    ...ordered.map((r) => Math.max(r.recordsDiscovered, r.recordsStaged + r.recordsRejected))
  );
  const activeRun = ordered.find((r) => r.id === activeId) || ordered[ordered.length - 1];

  const chartWidth = 640;
  const chartHeight = 148;
  const plotHeight = 96;
  const colW = chartWidth / ordered.length;

  return (
    <div className={styles.chartFrame}>
      <div className={styles.chartReadout} aria-live="polite">
        <span>
          <strong>{formatShortDate(activeRun.startedAt)}</strong>: Discovered{' '}
          {formatMetricNumber(activeRun.recordsDiscovered)}, Staged{' '}
          {formatMetricNumber(activeRun.recordsStaged)}, Rejected{' '}
          {formatMetricNumber(activeRun.recordsRejected)}
        </span>
        <span>
          Sources evaluated: {formatMetricNumber(activeRun.sourcesEvaluated)} (Failed:{' '}
          {formatMetricNumber(activeRun.sourcesFailed)})
        </span>
      </div>

      <svg
        className={styles.chartSvg}
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
        role="img"
        aria-label="Recent durable ingestion runs outcome chart"
      >
        <desc>
          {ordered.map((r) => `${formatShortDate(r.startedAt)}: ${r.recordsDiscovered} discovered, ${r.recordsStaged} staged, ${r.recordsRejected} rejected`).join('; ')}
        </desc>
        {ordered.map((run, idx) => {
          const xBase = idx * colW + 8;
          const groupW = Math.max(18, colW - 16);
          const barW = Math.max(5, Math.min(14, (groupW - 6) / 3));
          const discoveredH =
            run.recordsDiscovered > 0
              ? Math.max(4, (run.recordsDiscovered / maxRecords) * plotHeight)
              : 0;
          const stagedH =
            run.recordsStaged > 0
              ? Math.max(4, (run.recordsStaged / maxRecords) * plotHeight)
              : 0;
          const rejectedH =
            run.recordsRejected > 0
              ? Math.max(4, (run.recordsRejected / maxRecords) * plotHeight)
              : 0;
          const isDimmed = activeId !== null && activeId !== run.id;
          const startX = xBase + (groupW - barW * 3 - 4) / 2;

          return (
            <g
              key={run.id}
              className={styles.chartInteractiveRow}
              tabIndex={0}
              role="button"
              aria-pressed={activeId === run.id}
              aria-label={`Run on ${formatShortDate(run.startedAt)}: ${run.recordsDiscovered} discovered, ${run.recordsStaged} staged, ${run.recordsRejected} rejected`}
              onMouseEnter={() => setActiveId(run.id)}
              onMouseLeave={() => setActiveId(null)}
              onFocus={() => setActiveId(run.id)}
              onBlur={() => setActiveId(null)}
              onClick={() => setActiveId((prev) => (prev === run.id ? null : run.id))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveId((prev) => (prev === run.id ? null : run.id));
                }
              }}
            >
              <rect
                x={xBase}
                y={8}
                width={groupW}
                height={plotHeight}
                rx={6}
                className={styles.chartTrack}
              />

              {discoveredH > 0 && (
                <rect
                  x={startX}
                  y={8 + plotHeight - discoveredH}
                  width={barW}
                  height={discoveredH}
                  rx={3}
                  className={`${styles.chartBarBlue} ${isDimmed ? styles.chartBarDimmed : ''}`}
                />
              )}
              {stagedH > 0 && (
                <rect
                  x={startX + barW + 2}
                  y={8 + plotHeight - stagedH}
                  width={barW}
                  height={stagedH}
                  rx={3}
                  className={`${styles.chartBarIris} ${isDimmed ? styles.chartBarDimmed : ''}`}
                />
              )}
              {rejectedH > 0 && (
                <rect
                  x={startX + (barW + 2) * 2}
                  y={8 + plotHeight - rejectedH}
                  width={barW}
                  height={rejectedH}
                  rx={3}
                  className={`${styles.chartBarCoral} ${isDimmed ? styles.chartBarDimmed : ''}`}
                />
              )}

              <text
                x={xBase + groupW / 2}
                y={122}
                textAnchor="middle"
                className={styles.chartSubLabel}
              >
                {formatShortDate(run.startedAt).split(',')[0]}
              </text>
              {run.sourcesFailed > 0 && (
                <text
                  x={xBase + groupW / 2}
                  y={138}
                  textAnchor="middle"
                  className={styles.chartSubLabel}
                >
                  {run.sourcesFailed} err
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className={styles.chartLegend}>
        <span className={styles.legendItem}>
          <span className={`${styles.legendSwatch} ${styles.swatchBlue}`} />
          Discovered
        </span>
        <span className={styles.legendItem}>
          <span className={`${styles.legendSwatch} ${styles.swatchIris}`} />
          Staged for review
        </span>
        <span className={styles.legendItem}>
          <span className={`${styles.legendSwatch} ${styles.swatchCoral}`} />
          Rejected
        </span>
      </div>
    </div>
  );
}
