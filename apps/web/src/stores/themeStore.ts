import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';
const listeners = new Set<() => void>();

function readStoredPreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Ignore restricted storage environments
  }
  return 'system';
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyMetaColorScheme(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = pref === 'system' ? 'light dark' : pref;
  if (meta) {
    meta.setAttribute('content', content);
  }
  const resolved = pref === 'system' ? currentSystem : pref;
  const root = document.documentElement;
  const prev = root.getAttribute('data-theme');
  if (prev && prev !== resolved) {
    root.classList.add('noter-theme-switching');
    root.setAttribute('data-theme', resolved);
    root.classList.toggle('dark', resolved === 'dark');
    void root.offsetHeight;
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => root.classList.remove('noter-theme-switching'));
    } else {
      root.classList.remove('noter-theme-switching');
    }
  } else {
    root.setAttribute('data-theme', resolved);
    root.classList.toggle('dark', resolved === 'dark');
  }
}

let currentPreference: ThemePreference = readStoredPreference();
let currentSystem: ResolvedTheme = getSystemTheme();

if (typeof window !== 'undefined') {
  applyMetaColorScheme(currentPreference);

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      currentPreference = readStoredPreference();
      applyMetaColorScheme(currentPreference);
      listeners.forEach((cb) => cb());
    }
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = (ev: MediaQueryListEvent) => {
      currentSystem = ev.matches ? 'dark' : 'light';
      // Never delete an explicit stored preference when system changes
      applyMetaColorScheme(currentPreference);
      listeners.forEach((cb) => cb());
    };
    mq.addEventListener?.('change', onSystemChange);
  }
}

export function getThemePreference(): ThemePreference {
  return currentPreference;
}

export function getResolvedTheme(): ResolvedTheme {
  return currentPreference === 'system' ? currentSystem : currentPreference;
}

export function setThemePreference(next: ThemePreference): void {
  currentPreference = next;
  if (typeof window !== 'undefined') {
    try {
      if (next === 'system') {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage write errors while keeping meta synced
    }
  }
  applyMetaColorScheme(next);
  listeners.forEach((cb) => cb());
}

/**
 * Two-state quick toggle: flips rendered light/dark; clears stored override when matching OS.
 */
export function toggleThemePreference(): void {
  const rendered = getResolvedTheme();
  const target: ResolvedTheme = rendered === 'dark' ? 'light' : 'dark';
  const system = getSystemTheme();
  setThemePreference(target === system ? 'system' : target);
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTheme(): {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  system: ResolvedTheme;
  setPreference: (pref: ThemePreference) => void;
  toggle: () => void;
} {
  const preference = useSyncExternalStore(subscribe, getThemePreference, () => 'system' as ThemePreference);
  const resolved = useSyncExternalStore(subscribe, getResolvedTheme, () => 'light' as ResolvedTheme);
  return {
    preference,
    resolved,
    system: currentSystem,
    setPreference: setThemePreference,
    toggle: toggleThemePreference,
  };
}
