/**
 * Demo mode is a development/acceptance aid, not a production feature.
 * - development: enabled by default, disable with VITE_ENABLE_DEMO=false
 * - production build: disabled unless VITE_ENABLE_DEMO=true is set explicitly
 */
const raw = import.meta.env.VITE_ENABLE_DEMO;

export const isDemoEnabled =
  raw === 'true' || (import.meta.env.DEV && raw !== 'false');
