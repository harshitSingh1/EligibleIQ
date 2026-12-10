import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import { Compass, ArrowLeft } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[#fffcf8] dark:bg-[#100d20] text-[#17132d] dark:text-[#f9f6ff] flex flex-col">
      <header className="border-b border-[#e9e2f5] dark:border-[#403653] px-4 sm:px-8 h-16 flex items-center justify-between">
        <Link href="/" className="shrink-0">
          <BrandLogo size="sm" showWordmark={true} />
        </Link>
        <Link
          href="/?tab=discover"
          className="text-xs font-semibold text-[#5835dc] dark:text-[#b7a2ff] hover:underline"
        >
          Browse Opportunities
        </Link>
      </header>
      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="max-w-md w-full rounded-3xl border border-[#e9e2f5] dark:border-[#403653] bg-white dark:bg-[#19152d] p-8 text-center space-y-5 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#f5f0ff] dark:bg-[#231d3b] text-[#5835dc] dark:text-[#b7a2ff] flex items-center justify-center mx-auto">
            <Compass className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#5835dc] dark:text-[#b7a2ff]">
              404 · Not Found
            </p>
            <h1 className="font-display font-bold text-2xl tracking-tight">
              Page or listing unavailable
            </h1>
            <p className="text-sm text-[#625c76] dark:text-[#bdb3cf] leading-relaxed">
              The page you requested may have moved, expired, or been unpublished.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#5835dc] hover:bg-[#4827c4] text-white text-xs font-semibold"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to EligibleIQ</span>
            </Link>
            <Link
              href="/organizations"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#e9e2f5] dark:border-[#403653] text-xs font-semibold hover:border-[#5835dc]"
            >
              <span>Partner Directory</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
