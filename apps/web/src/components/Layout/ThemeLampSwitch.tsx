import React, { useEffect, useRef, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../stores/themeStore';
import { cn } from '../../lib/utils';

export interface ThemeLampSwitchProps {
  /** Hide while a right-side drawer/inspector occupies the right margin or on mobile. */
  hidden?: boolean;
}

/**
 * Refined pull-cord theme switch anchored flush beneath the 48px topbar border.
 * Pulling stretches the slender cord gently, flips between light/dark theme,
 * and lets the porcelain/brass medallion pendant settle back into place.
 */
export const ThemeLampSwitch: React.FC<ThemeLampSwitchProps> = ({ hidden = false }) => {
  const { resolved, toggle } = useTheme();
  const [pulling, setPulling] = useState(false);
  const timerRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    };
  }, []);

  if (hidden) return null;

  const handleClick = () => {
    setPulling(false);
    if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    frameRef.current = window.requestAnimationFrame(() => {
      setPulling(true);
      frameRef.current = null;
    });
    toggle();
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setPulling(false);
      timerRef.current = null;
    }, 560);
  };

  const isDark = resolved === 'dark';

  return (
    <button
      type="button"
      className={cn(
        'nt-theme-lamp noter-print-hide',
        isDark && 'nt-theme-lamp--dark',
        pulling && 'nt-theme-lamp--pulling',
      )}
      aria-label="切换浅色或深色模式"
      aria-pressed={isDark}
      title={isDark ? '拉绳切换浅色模式' : '拉绳切换深色模式'}
      data-pendant={isDark ? 'moon' : 'sun'}
      onClick={handleClick}
    >
      <span className="nt-theme-lamp-anchor" aria-hidden="true" />
      <span className="nt-theme-lamp-cord" aria-hidden="true" />
      <span className="nt-theme-lamp-pendant" aria-hidden="true">
        {isDark ? (
          <Moon size={12.5} strokeWidth={1.9} />
        ) : (
          <Sun size={12.5} strokeWidth={1.9} />
        )}
      </span>
    </button>
  );
};
