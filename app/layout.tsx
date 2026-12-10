import type { Metadata } from 'next';
import './globals.css';
import { FirebaseProvider } from '@/components/FirebaseProvider';
import { getThemeInitScript } from '@/lib/theme/theme-manager';

// Typography Configuration: Plus_Jakarta_Sans (--font-plus-jakarta) for headings, Inter for body

export const metadata: Metadata = {
  title: 'EligibleIQ — Hard-Eligibility Matching & Opportunity Intelligence',
  description:
    'EligibleIQ is India’s premier opportunity intelligence platform for students and freshers. Match eligibility criteria, track applications, and never miss deadlines for scholarships, fellowships, hackathons, and internships.',
  icons: {
    icon: '/eligibleiq-logo.png',
    apple: '/apple-icon.png',
  },
  openGraph: {
    title: 'EligibleIQ — Hard-Eligibility Matching & Opportunity Intelligence',
    description:
      'Discover scholarships, fellowships, research programs, hackathons, and internships tailored to your degree, graduation year, CGPA, and eligibility criteria.',
    type: 'website',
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
      style={{
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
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
        className="font-sans bg-[var(--color-bg-page)] text-[var(--color-text-primary)] antialiased selection:bg-[#6D4AFF]/20 selection:text-[var(--color-text-primary)] transition-colors duration-200"
      >
        <FirebaseProvider>{children}</FirebaseProvider>
      </body>
    </html>
  );
}
