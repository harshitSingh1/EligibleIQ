'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { visitorPage } from '@/lib/analytics/visitor-pages';

type AnalyticsWindow = Window & {
  va?: (...args: unknown[]) => void;
  vaq?: unknown[][];
};

function setup(config?: string) {
  const client = window as AnalyticsWindow;
  if (client.va) return client.va;
  // Vercel's HTML integration. Queue manual views while the same-origin script loads.
  client.va = (...args) => { (client.vaq ??= []).push(args); };
  const script = document.createElement('script');
  script.async = true;
  script.dataset.disableAutoTrack = '1';
  script.src = '/_vercel/insights/script.js';
  try {
    const options = JSON.parse(config || '{}').analytics;
    for (const key of ['scriptSrc', 'viewEndpoint', 'eventEndpoint', 'sessionEndpoint']) {
      const value = options?.[key];
      if (typeof value !== 'string' || !/^\/[a-z0-9_./-]+$/i.test(value) || value.startsWith('//')) continue;
      if (key === 'scriptSrc') script.src = value;
      else script.dataset[key] = value;
    }
  } catch { /* Use Vercel's default endpoint. */ }
  document.head.appendChild(script);
  return client.va;
}

export default function VisitorAnalytics({config}: {config?: string}) {
  const path = usePathname();
  const tab = useSearchParams().get('tab');
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (navigator.doNotTrack === '1' || (navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl) return;
    const page = visitorPage(path, tab);
    if (last.current === page) return;
    last.current = page;
    if (page) setup(config)('pageview', {route: page, path: page});
  }, [path, tab, config]);
  return null;
}
