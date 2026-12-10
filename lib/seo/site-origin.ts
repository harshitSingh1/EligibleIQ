/** A configured origin is not evidence of domain ownership or deployment. */
export function configuredSiteOrigin(value = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    const host = url.hostname.toLowerCase();
    if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
    return url.origin;
  } catch { return null; }
}
