// Only site origins are accepted. The app router owns any deployment subpath.
export function shareableOrigin(value?: string): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      !host ||
      /(^|\.)localhost$|^127\.|^0\.|^\[::(?:1|ffff:7f[\da-f]{2}:[\da-f]+)?\]$/.test(host)
    )
      return '';
    return url.origin;
  } catch {
    return '';
  }
}

export function siteOrigin() {
  const configured = import.meta.env.VITE_PUBLIC_ORIGIN?.trim();
  return shareableOrigin(configured || (typeof window !== 'undefined' ? window.location.origin : ''));
}
