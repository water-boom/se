import React from 'react';
import { AlertCircle, PanelLeftOpen, ShieldAlert } from 'lucide-react';
import type { DocumentOpenIssue } from './documentEntryState';
import { Button } from '../ui';

export interface DocumentAccessFallbackProps {
  issue: DocumentOpenIssue;
  isSidebarOpen: boolean;
  onToggleSidebar?: () => void;
  onRetry: () => void;
  onNavigateHome?: () => void;
}

export const DocumentAccessFallback: React.FC<DocumentAccessFallbackProps> = ({
  issue,
  isSidebarOpen,
  onToggleSidebar,
  onRetry,
  onNavigateHome,
}) => {
  const title =
    issue === 'session'
      ? '登录已失效'
      : issue === 'unavailable'
        ? '无法打开此文档'
        : '暂时无法连接协作服务';
  const detail =
    issue === 'session'
      ? '请重新登录后访问。'
      : issue === 'unavailable'
        ? '文档可能已移除，或你不再拥有访问权限。'
        : '链接和本机草稿不会删除。检查网络后可以重试。';

  return (
    <section className="noter-doc-access" aria-label={title}>
      {!isSidebarOpen && onToggleSidebar && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="展开侧边栏"
          onClick={onToggleSidebar}
          className="self-start"
        >
          <PanelLeftOpen size={17} aria-hidden="true" />
        </Button>
      )}
      <div className="noter-doc-access-message" role="status">
        {issue === 'retryable' ? (
          <AlertCircle size={22} aria-hidden="true" />
        ) : (
          <ShieldAlert size={22} aria-hidden="true" />
        )}
        <h1>{title}</h1>
        <p>{detail}</p>
        <div className="flex flex-wrap gap-2">
          {issue === 'session' ? (
            // Reuse normal app authentication and refresh, keeping this document's URL.
            <Button variant="outline" onClick={() => window.location.reload()}>
              重新登录
            </Button>
          ) : (
            <Button variant="outline" onClick={onRetry}>
              {issue === 'unavailable' ? '重试访问' : '重试连接'}
            </Button>
          )}
          {onNavigateHome && (
            <Button variant="ghost" onClick={onNavigateHome}>
              返回空间门户
            </Button>
          )}
        </div>
      </div>
    </section>
  );
};
