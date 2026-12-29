import QuestTimer from '@/components/QuestTimer';
import {InsightProvider} from '@/components/StudentInsights';
import { Suspense } from 'react';
import VisitorAnalytics from '@/components/VisitorAnalytics';
import SiteNavigation from '@/components/SiteNavigation';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import { configuredSiteOrigin } from '@/lib/seo/site-origin';
import { FirebaseProvider } from '@/components/FirebaseProvider';
import { getThemeInitScript } from '@/lib/theme/theme-manager';

const siteOrigin = configuredSiteOrigin();

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  ...(siteOrigin ? { metadataBase: new URL(siteOrigin) } : {}),
  robots: { index: Boolean(siteOrigin), follow: Boolean(siteOrigin) },
  title: 'EligibleIQ | Student Opportunities and Eligibility Matching',
  description:
    'Discover internships, scholarships, fellowships and hackathons. Check eligibility, save opportunities and track application deadlines.',
  icons: {
    icon: '/eligibleiq-logo.png',
    apple: '/apple-icon.png',
  },
  openGraph: {
    title: 'EligibleIQ | Student Opportunities and Eligibility Matching',
    description:
      'Discover scholarships, fellowships, research programs, hackathons, and internships tailored to your degree, graduation year, CGPA, and eligibility criteria.',
    type: 'website',
    siteName: 'EligibleIQ',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className="antialiased"
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: getThemeInitScript(),
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="font-sans bg-[var(--eiq-canvas)] text-[var(--eiq-ink)] antialiased selection:bg-[var(--eiq-soft)] selection:text-[var(--eiq-ink)] transition-colors duration-200"
      >
        <FirebaseProvider><InsightProvider><SiteNavigation /><QuestTimer />{children}</InsightProvider></FirebaseProvider>
        {process.env.VERCEL_ENV === 'production' && (
          <Suspense fallback={null}>
            <VisitorAnalytics config={process.env.VERCEL_OBSERVABILITY_CLIENT_CONFIG} />
          </Suspense>
        )}
      </body>
    </html>
  );
}
