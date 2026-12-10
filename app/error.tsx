'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw, ArrowLeft } from 'lucide-react';

export default function RouteErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    void error;
  }, [error]);

  return (
    <div className="min-h-screen bg-[#fffcf8] dark:bg-[#100d20] text-[#17132d] dark:text-[#f9f6ff] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full rounded-3xl border border-[#e9e2f5] dark:border-[#403653] bg-white dark:bg-[#19152d] p-8 text-center space-y-5 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-[#f5f0ff] dark:bg-[#231d3b] text-[#5835dc] dark:text-[#b7a2ff] flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display font-bold text-2xl tracking-tight">
            Something went wrong
          </h1>
          <p className="text-sm text-[#625c76] dark:text-[#bdb3cf] leading-relaxed">
            This view ran into an unexpected error. Your saved profile and tracker state remain untouched.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#5835dc] hover:bg-[#4827c4] text-white text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Try Again</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#e9e2f5] dark:border-[#403653] text-xs font-semibold hover:border-[#5835dc]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Return Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
