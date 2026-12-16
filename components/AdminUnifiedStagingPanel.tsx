'use client';

import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import AdminSourceStagingQueue from './AdminSourceStagingQueue';
import { indexRawRecordsByIdentity } from '@/lib/admin/source-studio';
import type { DurableIngestionStagingItem, DurableRawRecordDocument } from '@/lib/ingestion/durable-firestore-store';

type ReviewPayload = Parameters<ComponentProps<typeof AdminSourceStagingQueue>['onResolveStagingItem']>[0];

export default function AdminUnifiedStagingPanel({ getToken, canModerate, canPublish, onReviewed }: {
  getToken: () => Promise<string>;
  canModerate: boolean;
  canPublish: boolean;
  onReviewed: () => void;
}) {
  const callbacks = useRef({ getToken, onReviewed });
  useEffect(() => { callbacks.current = { getToken, onReviewed }; }, [getToken, onReviewed]);
  const [snapshot, setSnapshot] = useState<{ stagingItems: DurableIngestionStagingItem[]; rawRecords: DurableRawRecordDocument[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setSnapshot(null);
    void (async () => {
      try {
        const token = await callbacks.current.getToken();
        const response = await fetch('/api/v1/admin/moderation?include=inbox', {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal,
        });
        const json = await response.json();
        const inbox = json?.data?.inbox;
        if (!response.ok || !inbox?.availability?.staging || !Array.isArray(inbox.stagingItems) || !Array.isArray(inbox.rawRecords)) {
          throw new Error('Authoritative staging records are unavailable. Please retry.');
        }
        if (!controller.signal.aborted) setSnapshot({ stagingItems: inbox.stagingItems, rawRecords: inbox.rawRecords });
      } catch {
        if (!controller.signal.aborted) setError('Unable to load the staging queue. No records have been changed.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [refresh]);
  const rawRecordsByIdentity = useMemo(() => indexRawRecordsByIdentity(snapshot?.rawRecords ?? []), [snapshot]);
  async function resolve(payload: ReviewPayload) {
    if (lock.current || !canModerate || (payload.decision === 'approve_and_publish' && !canPublish)) return;
    lock.current = true;
    setBusy(payload.stagingId);
    setNotice('');
    setError('');
    try {
      const token = await callbacks.current.getToken();
      const response = await fetch('/api/v1/admin/ingestion', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'review_durable_staging_item', ...payload }),
      });
      const json = await response.json();
      if (!response.ok || !(json?.success || json?.ok)) throw new Error('Review not confirmed');
      if (mounted.current) {
        setNotice('Review recorded. Refreshing authoritative records.');
        setRefresh(n => n + 1);
        callbacks.current.onReviewed();
      }
    } catch {
      if (mounted.current) setError('Review outcome could not be confirmed. Refresh before retrying.');
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(null);
    }
  }
  return (
    <section className="support-surface p-4 space-y-3" aria-label="Staged ingestion moderation">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display font-bold text-sm">Staged ingestion review</h2>
        <button type="button" disabled={loading || busy !== null} onClick={() => setRefresh(n => n + 1)} className="rounded-lg border border-[var(--sw-border)] px-3 py-2 text-xs">Refresh staged records</button>
      </div>
      <p className="text-xs text-[var(--sw-muted)]">Review private ingestion candidates and material changes using the existing publication safeguards. This view loads up to 250 records.</p>
      {notice && <p role="status" className="text-xs">{notice}</p>}
      {error && <p role="alert" className="text-xs">{error}</p>}
      {loading && <p role="status" className="text-xs">Loading authoritative staging records...</p>}
      {!loading && snapshot && <AdminSourceStagingQueue stagingItems={snapshot.stagingItems} rawRecordsByIdentity={rawRecordsByIdentity} canModerate={canModerate && !error} canPublish={canPublish && !error} busyStagingId={busy} onResolveStagingItem={resolve} />}
    </section>
  );
}
