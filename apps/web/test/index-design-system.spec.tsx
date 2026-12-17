import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthScreen } from '../src/components/AuthScreen';
import { DocEmblemIcon } from '../src/components/Editor/emblems';
import { KnowledgeReviewBadge } from '../src/components/KnowledgeReview/KnowledgeReviewBadge';

function loadCssWithImports(entryUrl: URL, seen = new Set<string>()): string {
  const key = entryUrl.href;
  if (seen.has(key)) return '';
  seen.add(key);
  const raw = readFileSync(entryUrl, 'utf8');
  return raw.replace(
    /^\s*@import\s+(?:url\(\s*)?['"]([^'"]+)['"]\s*\)?[^;]*;\s*$/gm,
    (full, spec: string) => {
      if (!spec.startsWith('.')) return full;
      return loadCssWithImports(new URL(spec, entryUrl), seen);
    },
  );
}

const css = loadCssWithImports(new URL('../src/index.css', import.meta.url));
const palette = {
  light: css.match(/:root\s*\{([^}]+)\}/)?.[1] ?? '',
  dark: css.match(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/)?.[1] ?? '',
};

function parseColor(raw: string): [number, number, number, number] | null {
  const hex = raw.match(/^#([0-9A-Fa-f]{6})$/);
  if (hex) {
    const [r, g, b] = hex[1].match(/../g)!.map((pair) => Number.parseInt(pair, 16));
    return [r, g, b, 1];
  }
  const rgba = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (rgba) {
    return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] !== undefined ? Number(rgba[4]) : 1];
  }
  return null;
}

function composite(fg: [number, number, number, number], bg: number[]): number[] {
  const alpha = fg[3];
  return [
    alpha * fg[0] + (1 - alpha) * bg[0],
    alpha * fg[1] + (1 - alpha) * bg[1],
    alpha * fg[2] + (1 - alpha) * bg[2],
  ];
}

function rgb(theme: keyof typeof palette, token: string, backdrop?: number[]): number[] {
  const match = palette[theme].match(new RegExp(String.raw`--nt-${token}:\s*([^;]+);`));
  if (!match) throw new Error(`Missing ${theme} token: ${token}`);
  const parsed = parseColor(match[1].trim());
  if (!parsed) throw new Error(`Unsupported ${theme} token format for ${token}: ${match[1]}`);
  if (parsed[3] >= 1) return parsed.slice(0, 3);
  const base = backdrop ?? rgb(theme, 'canvas');
  return composite(parsed, base);
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number[], b: number[]): number {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
}

describe('Noter Index Design System', () => {
  it('keeps the portal directory heading intact while its actions wrap on narrow screens', () => {
    const portalCss = readFileSync(new URL('../src/components/Dashboard/portal.css', import.meta.url), 'utf8');
    const header = portalCss.match(/\.nt-portal-index-header\s*\{([^}]+)\}/)?.[1] ?? '';
    expect(header).toMatch(/flex-wrap:\s*wrap/);
    expect(portalCss).toMatch(/\.nt-portal-index-header > :first-child\s*\{[^}]*flex-shrink:\s*0/);
    expect(portalCss).toMatch(/\.nt-portal-index-header > :first-child\s*\{[^}]*white-space:\s*nowrap/);
    const narrow = portalCss.match(/@container knowledge-portal \(max-width: 350px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(narrow).toMatch(/\.nt-portal-index-tabs\s*\{[^}]*gap:\s*0 4px/);
  });

  it.each(['light', 'dark'] as const)('%s theme: chrome remains readable at small text sizes', (theme) => {
    for (const background of ['canvas', 'sidebar', 'surface', 'subtle-bg', 'popover']) {
      const bg = rgb(theme, background);
      for (const foreground of ['ink', 'muted', 'subtle', 'accent']) {
        expect(contrast(rgb(theme, foreground), bg), `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const boundary of ['focus', 'control']) {
        expect(contrast(rgb(theme, boundary), bg), `${boundary} on ${background}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it.each(['light', 'dark'] as const)('%s theme: checked, error, action and reading semantics retain contrast', (theme) => {
    for (const token of ['accent-btn', 'accent-btn-hover']) {
      expect(contrast([255, 255, 255], rgb(theme, token)), token).toBeGreaterThanOrEqual(4.5);
    }
    const surface = rgb(theme, 'surface');
    for (const token of ['status-ready', 'status-wip', 'status-danger']) {
      const foreground = rgb(theme, token);
      const badgeBackground = foreground.map((channel, i) => 0.10 * channel + 0.90 * surface[i]);
      expect(contrast(foreground, badgeBackground), token).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(rgb(theme, 'accent'), rgb(theme, 'accent-soft'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(theme, 'inline-code-ink'), rgb(theme, 'inline-code-bg'))).toBeGreaterThanOrEqual(4.5);
  });

  it('does not encode document review or form actions purely with color', () => {
    const rendered = renderToStaticMarkup(
      <>
        <KnowledgeReviewBadge status="VERIFIED" />
        <KnowledgeReviewBadge status="NEEDS_REVIEW" />
        <KnowledgeReviewBadge status="UNKNOWN" />
        <KnowledgeReviewBadge status="UNVERIFIED" />
      </>,
    );
    for (const label of ['已核验', '待复审', '核验状态未确认', '未核验']) {
      expect(rendered).toContain(label);
    }
    expect(rendered).toContain('text-status-ready');
    expect(rendered).toContain('text-status-wip');
    expect(rendered).not.toContain('text-accent');

    const form = renderToStaticMarkup(<AuthScreen onAuthenticated={() => {}} />);
    for (const field of ['email', 'password']) {
      expect(form).toContain(`for="noter-auth-${field}"`);
      expect(form).toContain(`id="noter-auth-${field}"`);
      expect(form).toContain(`type="${field}"`);
    }
    expect(form).toMatch(/autocomplete="current-password"/i);
    expect(form).toContain('aria-label="显示密码"');
    expect(form).toContain('type="submit"');
    expect(form).toContain('登录工作空间');
    expect(form).toContain('使用注册时的邮箱和密码。');
  });
});

describe('shared emblems keep custom identity without widening navigation', () => {
  it('maps common work emblems to theme-colored line icons and keeps the presets', () => {
    expect(renderToStaticMarkup(<DocEmblemIcon icon="🧪" />)).toMatch(/lucide-test-tube/);
    expect(renderToStaticMarkup(<DocEmblemIcon icon="⚙️" />)).toMatch(/lucide-settings/);
    expect(renderToStaticMarkup(<DocEmblemIcon icon="emblem:layers" />)).toMatch(/lucide-layers/);
  });

  it.each(['研', '§', '👩‍💻', '🇺🇳', '🪴'])('renders %s as one bounded, decorative glyph', (glyph) => {
    const html = renderToStaticMarkup(<DocEmblemIcon icon={glyph} size={18} />);
    expect(html).toContain(glyph);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toMatch(/width:18px;height:18px/);
    expect(html).not.toContain('lucide-file-text');
  });

  it.each(['https://example.test/logo.svg', '长文本标识', 'emblem:unknown', '\u202E研', '\uFFFD', ''])(
    'falls back for invalid marker %j',
    (icon) => expect(renderToStaticMarkup(<DocEmblemIcon icon={icon} />)).toContain('lucide-file-text'),
  );
});
