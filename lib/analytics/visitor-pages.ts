const sections = new Set([
  'about', 'campaigns', 'career-pathways', 'careers', 'community', 'eligibility-explorer',
  'help', 'institutions', 'opportunities', 'opportunity-calendar', 'opportunity-collections',
  'opportunity-comparison', 'organizations', 'privacy', 'programs', 'smart-apply', 'terms', 'trust',
]);
const tabs = new Set(['dashboard','matches','discover','collections','saved','tracker','calendar','reminders','passport']);

// Only fixed page labels leave the browser, including for query-based navigation.
export function visitorPage(pathname: string, tab: string | null): string | null {
  if (pathname === '/') return !tab ? '/' : tabs.has(tab) ? '/' + tab : null;
  const [, section, item] = pathname.split('/');
  if (!sections.has(section)) return null;
  return '/' + section + (item ? '/detail' : '');
}
