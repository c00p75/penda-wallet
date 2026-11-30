/**
 * Map web notification hrefs onto Expo Router paths so a push or inbox tap
 * lands on the matching native screen.
 */
export function mobileHref(href: string | null | undefined): string {
  if (!href) return '/notifications';
  const [rawPath, query] = href.split('?');
  const path = rawPath || '/';
  const suffix = query ? `?${query}` : '';

  if (path === '/' || path === '') return '/(tabs)';
  if (path === '/transactions') return `/ledger${suffix}`;
  if (path === '/budgets') return `/(tabs)/budgets${suffix}`;
  if (path === '/analytics') return `/(tabs)/analytics${suffix}`;
  if (path === '/goals') {
    const params = new URLSearchParams(query ?? '');
    const id = params.get('id');
    if (id) return `/goals/${id}`;
    return `/(tabs)/goals${suffix}`;
  }
  if (path.startsWith('/goals/')) return path;

  return `${path}${suffix}`;
}
