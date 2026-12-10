import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
  TrackedApplication,
} from '@/lib/opportunities-data';
import { buildPrioritizedStudentNotifications } from '@/lib/tracker/tracker-calendar-engine';

describe('Prompt 35 — EligibleIQ Navbar Redesign, Responsive Navigation & Modern Visual Identity', () => {
  const appSource = fs.readFileSync(
    path.join(process.cwd(), 'components/OpportunityRadarApp.tsx'),
    'utf8'
  );
  const globalsCss = fs.readFileSync(
    path.join(process.cwd(), 'app/globals.css'),
    'utf8'
  );
  const designSystemSource = fs.readFileSync(
    path.join(process.cwd(), 'components/ui/design-system.tsx'),
    'utf8'
  );
  const orgPortalSource = fs.readFileSync(
    path.join(process.cwd(), 'components/OrganizationPortalWorkspace.tsx'),
    'utf8'
  );
  const adminWorkspaceSource = fs.readFileSync(
    path.join(process.cwd(), 'components/AdminDashboardWorkspace.tsx'),
    'utf8'
  );

  it('1. Logged-out desktop navigation shows BrandLogo, public Discover, For Organizations, Sign In, and Get Started without authenticated student controls', () => {
    expect(appSource).toContain('data-testid="global-navbar"');
    expect(appSource).toContain('aria-label="EligibleIQ — Return to Homepage"');
    expect(appSource).toContain('<BrandLogo size="md" showWordmark={true} />');
    expect(appSource).toContain('data-testid="logged-out-desktop-nav"');
    expect(appSource).toContain('data-testid="logged-out-auth-actions"');
    expect(appSource).toContain('data-testid="header-sign-in-button"');
    expect(appSource).toContain('data-testid="header-get-started-button"');
    expect(appSource).toContain('data-testid="header-auth-loading-skeleton"');
  });

  it('2. Logged-out and authenticated mobile navigation uses a slide-out drawer with hamburger toggle, body scroll lock, and Escape-to-close', () => {
    expect(appSource).toContain('data-testid="mobile-menu-toggle-button"');
    expect(appSource).toContain('id="mobile-navigation-drawer"');
    expect(appSource).toContain('data-testid="mobile-navigation-drawer"');
    expect(appSource).toContain("document.body.style.overflow = 'hidden'");
    expect(appSource).toContain("if (event.key === 'Escape')");
  });

  it('3. Authenticated desktop navigation displays Discover, Collections, Tracker, My Profile, and a More dropdown for secondary tools', () => {
    expect(appSource).toContain('data-testid="authenticated-desktop-nav"');
    expect(appSource).toContain("{ id: 'discover', label: 'Discover'");
    expect(appSource).toContain("id: 'collections',\n                    label: 'Collections'");
    expect(appSource).toContain("id: 'tracker',\n                    label: 'Tracker'");
    expect(appSource).toContain("id: 'passport',\n                    label: 'My Profile'");
    expect(appSource).toContain('data-testid="nav-more-dropdown-trigger"');
    expect(appSource).toContain('data-testid="nav-more-dropdown-menu"');
    expect(appSource).toContain('<span>Calendar</span>');
    expect(appSource).toContain('<span>Student Dashboard</span>');
    expect(appSource).toContain('<span>Opportunity Passport</span>');
  });

  it('4. Admin and governance tools are hidden from the primary student navbar and gated inside the authenticated Admin Account Menu', () => {
    expect(appSource).toContain('data-testid="header-account-menu-button"');
    expect(appSource).toContain('data-testid="header-account-dropdown-menu"');
    expect(appSource).toContain('<span>Admin Console</span>');
    expect(appSource).toContain('<span>Organization Dashboard</span>');
    expect(adminWorkspaceSource).toContain('EligibleIQ Admin Console');
    expect(orgPortalSource).toContain('Organization Dashboard');
  });

  it('5. Notification counts are strictly zero when logged out or when an authenticated user has 0 unread notifications, and real when tracked deadlines exist', () => {
    // Source check: !user returns unreadCount: 0 and badge is gated by unreadCount > 0
    expect(appSource).toContain('if (!canonicalIdentity.authenticated || !canonicalIdentity.canonicalUid) {\n      return {\n        notifications: [],\n        unreadCount: 0,');
    expect(appSource).toContain('{prioritizedNotificationResult.unreadCount > 0 && (');

    // Scenario A: New user with onboardingCompleted = false and 0 tracked applications -> 0 unread notifications
    const zeroUnreadResult = buildPrioritizedStudentNotifications({
      profile: {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'student-1',
        onboardingCompleted: false,
      },
      opportunities: [],
      applications: [],
      personalReminders: [],
      scheduledReminders: [],
      existingNotificationState: {},
      referenceDateKey: '2026-11-01',
      browserPermissionGranted: false,
    });
    expect(zeroUnreadResult.unreadCount).toBe(0);
    expect(zeroUnreadResult.notifications.length).toBe(0);

    // Scenario B: Authenticated user with an active tracked application closing soon -> real unread notification
    const trackedApp: TrackedApplication = {
      id: 'app-1',
      userId: 'student-1',
      opportunityId: INITIAL_OPPORTUNITIES[0].id,
      title: INITIAL_OPPORTUNITIES[0].title,
      organization: INITIAL_OPPORTUNITIES[0].organization,
      category: INITIAL_OPPORTUNITIES[0].category,
      deadline: '2026-11-03',
      stage: 'Preparing',
      notes: '',
      updatedAt: '2026-11-01',
      officialUrl: INITIAL_OPPORTUNITIES[0].officialUrl,
      isSavedBookmark: true,
    };

    const realUnreadResult = buildPrioritizedStudentNotifications({
      profile: {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'student-1',
        onboardingCompleted: true,
      },
      opportunities: [
        {
          ...INITIAL_OPPORTUNITIES[0],
          deadline: '2026-11-03',
        },
      ],
      applications: [trackedApp],
      personalReminders: [],
      scheduledReminders: [],
      existingNotificationState: {},
      referenceDateKey: '2026-11-01',
      browserPermissionGranted: false,
    });
    expect(realUnreadResult.unreadCount).toBeGreaterThan(0);
  });

  it('6. Light mode and dark mode hover states, glassmorphic utilities, Bento cards, and reduced-motion rules are enforced', () => {
    expect(globalsCss).toContain('.eiq-glass-nav');
    expect(globalsCss).toContain('.eiq-glass-popover');
    expect(globalsCss).toContain('.eiq-bento-card');
    expect(globalsCss).toContain('html:not(.dark) .hover\\:text-\\[\\#F8FAFC\\]:hover');
    expect(globalsCss).toContain('html:not(.dark) .bg-\\[\\#0F1626\\]');
    expect(globalsCss).toContain('html:not(.dark) .bg-\\[\\#090D16\\]');
    expect(globalsCss).toContain('html:not(.dark) .bg-\\[\\#161F33\\]');
    expect(globalsCss).toContain('html:not(.dark) .bg-\\[\\#0A0E1A\\]');
    expect(globalsCss).toContain('html:not(.dark) .bg-\\[\\#111827\\]');
    expect(globalsCss).toContain('html:not(.dark) .border-\\[\\#1E293B\\]');
    expect(globalsCss).toContain('html:not(.dark) .border-\\[\\#24324A\\]');
    expect(globalsCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(designSystemSource).toContain('eiq-bento-card');
  });
});
