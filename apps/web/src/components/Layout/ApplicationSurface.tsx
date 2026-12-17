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
