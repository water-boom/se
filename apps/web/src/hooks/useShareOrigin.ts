import { useState, useEffect } from 'react';
import { shareableOrigin, siteOrigin } from '../config/shareOrigin';

export function useShareOrigin() {
  const [shareOrigin, setShareOrigin] = useState(siteOrigin);
  useEffect(() => {
    if (shareOrigin || import.meta.env.VITE_PUBLIC_ORIGIN?.trim()) return;
    const controller = new AbortController();
    void fetch('/__noter_lan_origin', { signal: controller.signal })
      .then((res) => res.json())
      .then((value) => {
        if (typeof value === 'string') setShareOrigin(shareableOrigin(value));
      })
      .catch(() => {
        /* Static deployments need an explicit external origin. */
      });
    return () => controller.abort();
  }, [shareOrigin]);
  return shareOrigin;
}
