'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default function GlobalErrorBoundary({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#fffcf8] text-[#17132d] flex items-center justify-center px-4 py-12 antialiased">
        <div className="max-w-md w-full rounded-3xl border border-[#e9e2f5] bg-white p-8 text-center space-y-5 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#f5f0ff] text-[#5835dc] flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-bold text-2xl tracking-tight">
              Application error
            </h1>
            <p className="text-sm text-[#625c76] leading-relaxed">
              EligibleIQ could not render this screen. Retry below or reload the page.
            </p>
          </div>
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#5835dc] text-white text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reload View</span>
          </button>
        </div>
      </body>
    </html>
  );
}
