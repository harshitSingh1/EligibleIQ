import OpportunityTools from '@/components/career/OpportunityTools';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Opportunity comparison | EligibleIQ' };

export default async function Page({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolved = searchParams ? await searchParams : {};
  const rawCompare = resolved?.compare ?? resolved?.ids;
  const compareText = Array.isArray(rawCompare) ? rawCompare[0] : rawCompare || '';
  const initialCompareIds = compareText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);

  const records = await loadPublishedOpportunityCatalogue({
    strictVerifiedOnly: true,
  }).catch(() => null);

  return (
    <OpportunityTools
      tool="compare"
      records={records || []}
      unavailable={records === null}
      referenceIso={new Date().toISOString()}
      initialCompareIds={initialCompareIds}
    />
  );
}
