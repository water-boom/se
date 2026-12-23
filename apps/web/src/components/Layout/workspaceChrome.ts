import { useEffect, useState } from 'react';

export const NARROW_LAYOUT = '(max-width: 767px)';

export function useNarrowLayout(media = NARROW_LAYOUT) {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(media).matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(media);
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, [media]);
  return narrow;
}

export function useOverlaySidebar() {
  return useNarrowLayout('(max-width: 767px), (max-width: 1023px) and (pointer: coarse)');
}

export function canRestoreFocus(target: HTMLElement | null): target is HTMLElement {
  return Boolean(
    target?.isConnected &&
    target !== document.body &&
    target.getClientRects().length &&
    !target.closest('[inert], [aria-hidden="true"]'),
  );
}
