import { Component, Suspense, type ReactNode } from 'react';
import { AppStatus } from './AppStatus';
import { Button } from '../ui';

type SurfaceProps = { context: string; children: ReactNode };

function SurfaceStatus({
  context,
  failed,
}: {
  context: string;
  failed?: boolean;
}) {
  return (
    <main className="flex min-h-dvh flex-col">
      <AppStatus
        context={context}
        title={failed ? '暂时无法打开此页面' : `正在打开${context}`}
        description={
          failed
            ? '页面组件未能加载。请检查服务连接，或重新加载当前链接。'
            : '正在加载页面组件，请稍候。'
        }
        loading={!failed}
        actions={
          failed ? (
            // A rejected module import is cached by the browser. Reload the same
            // URL instead of retrying the failed lazy promise inside this page.
            <Button onClick={() => window.location.reload()}>
              重新加载此页
            </Button>
          ) : undefined
        }
      />
    </main>
  );
}

export class ApplicationSurface extends Component<
  SurfaceProps,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed)
      return <SurfaceStatus context={this.props.context} failed />;
    return (
      <Suspense fallback={<SurfaceStatus context={this.props.context} />}>
        {this.props.children}
      </Suspense>
    );
  }
}

export interface SectionErrorBoundaryProps {
  context: string;
  resetKey?: string | number | null;
  onFallbackAction?: () => void;
  fallbackActionLabel?: string;
  children: ReactNode;
}

export class SectionErrorBoundary extends Component<
  SectionErrorBoundaryProps,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prevProps: SectionErrorBoundaryProps) {
    if (this.state.failed && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center p-6">
          <AppStatus
            context={this.props.context}
            title={`无法显示${this.props.context}`}
            description="该区域在渲染时出现异常，其余工作空间功能不受影响。"
            actions={
              <div className="flex items-center gap-2">
                <Button onClick={() => this.setState({ failed: false })}>
                  重试
                </Button>
                {this.props.onFallbackAction && (
                  <Button
                    variant="outline"
                    onClick={this.props.onFallbackAction}
                  >
                    {this.props.fallbackActionLabel || '返回首页'}
                  </Button>
                )}
              </div>
            }
          />
        </div>
      );
    }
    return this.props.children;
  }
}
