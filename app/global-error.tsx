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
      <body className="min-h-[100dvh] bg-[#FAF8FF] dark:bg-[#100D20] text-[#18152C] dark:text-[#F9F6FF] flex items-center justify-center px-4 py-12 antialiased">
        <main className="max-w-md w-full rounded-3xl border border-[#E5DEF1] dark:border-[#403653] bg-[#FFFFFF] dark:bg-[#1B1630] p-8 text-center space-y-5 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#F3EEFF] dark:bg-[#27203E] text-[#5030D5] dark:text-[#B7A2FF] flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-bold text-2xl tracking-tight">
              Application error
            </h1>
            <p className="text-sm text-[#514B68] dark:text-[#C2B9D5] leading-relaxed">
              EligibleIQ could not render this screen. Retry below or reload the page.
            </p>
          </div>
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5030D5] hover:bg-[#4226B9] text-white text-sm font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#643CFF]"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reload View</span>
          </button>
        </main>
      </body>
    </html>
  );
}
