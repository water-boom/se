import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ThemeLampSwitch } from '../src/components/Layout/ThemeLampSwitch';

describe('ThemeLampSwitch', () => {
  it('renders a refined pull-cord theme switch anchored below the topbar in light mode', () => {
    const html = renderToStaticMarkup(<ThemeLampSwitch />);
    expect(html).toContain('button');
    expect(html).toContain('aria-label="切换浅色或深色模式"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('title="拉绳切换深色模式"');
    expect(html).toContain('nt-theme-lamp');
    expect(html).toContain('nt-theme-lamp-anchor');
    expect(html).toContain('nt-theme-lamp-cord');
    expect(html).toContain('nt-theme-lamp-pendant');
    expect(html).toContain('data-pendant="sun"');
    expect(html).toContain('lucide-sun');
    expect(html).not.toContain('lucide-moon');
    expect(html).not.toContain('nt-theme-lamp--dark');
  });

  it('hides itself when a right-side drawer occupies the margin or on mobile', () => {
    expect(renderToStaticMarkup(<ThemeLampSwitch hidden />)).toBe('');
  });
});
