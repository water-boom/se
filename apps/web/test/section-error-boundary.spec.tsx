import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SectionErrorBoundary } from '../src/components/Layout/ApplicationSurface';

describe('SectionErrorBoundary', () => {
  it('renders children when healthy', () => {
    const html = renderToStaticMarkup(
      <SectionErrorBoundary context="编辑器">
        <div>正常内容</div>
      </SectionErrorBoundary>,
    );
    expect(html).toContain('正常内容');
    expect(html).not.toContain('无法显示编辑器');
  });

  it('derives failed state from errors and resets when resetKey changes', () => {
    expect(SectionErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });

    const boundary = new SectionErrorBoundary({
      context: '设置面板',
      resetKey: 'tab-1',
      onFallbackAction: vi.fn(),
      fallbackActionLabel: '返回工作台',
      children: <div>内容</div>,
    });
    boundary.state = { failed: true };
    const setState = vi.spyOn(boundary, 'setState').mockImplementation((next: any) => {
      boundary.state = { ...boundary.state, ...next };
    });

    const fallbackHtml = renderToStaticMarkup(boundary.render() as any);
    expect(fallbackHtml).toContain('无法显示设置面板');
    expect(fallbackHtml).toContain('重试');
    expect(fallbackHtml).toContain('返回工作台');

    boundary.componentDidUpdate({
      context: '设置面板',
      resetKey: 'tab-0',
      children: <div>内容</div>,
    });
    expect(setState).toHaveBeenCalledWith({ failed: false });
  });
});
