import React from 'react';
import { ArrowLeft, FolderOpen, PanelLeftOpen, Settings } from 'lucide-react';
import { UserRole, WorkspaceSummary } from '@syncnote/shared';
import { StorageQuotaView } from '../Settings/tabs/StorageQuotaView';
import { Badge, Button, ScrollArea, Tooltip, TooltipContent, TooltipTrigger } from '../ui';

export interface WorkspaceFilesViewProps {
  workspace: WorkspaceSummary | null;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  onNavigateHome: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenStorageSettings?: () => void;
}

/**
 * 一级「共享资料库」主视口（?view=files）。
 * 普通成员无需钻入系统设置即可集中浏览、检索、下载以及（在有权限时）上传空间共享资料。
 */
export const WorkspaceFilesView: React.FC<WorkspaceFilesViewProps> = ({
  workspace,
  isSidebarOpen,
  onToggleSidebar,
  onNavigateHome,
  onSelectDoc,
  onOpenStorageSettings,
}) => {
  const role = workspace?.role;
  const canAdmin = role === UserRole.ADMIN || role === UserRole.OWNER;
  const canEditFiles = canAdmin || role === UserRole.EDITOR;

  return (
    <section
      aria-label="共享资料库"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-canvas"
    >
      {/* Top Header Bar */}
      <header className="noter-print-hide flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-3 py-1.5 sm:gap-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          {!isSidebarOpen && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onToggleSidebar}
                  aria-controls="noter-left-sidebar"
                  aria-label="展开侧边栏"
                >
                  <PanelLeftOpen size={15} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>展开侧边栏 (Ctrl+\)</TooltipContent>
            </Tooltip>
          )}

          <div className="flex min-w-0 items-center gap-2">
            <FolderOpen size={15} className="shrink-0 text-accent" aria-hidden="true" />
            <h1 className="truncate text-sm font-semibold text-ink">共享资料库</h1>
            {workspace?.name && (
              <Badge variant="neutral" className="hidden sm:inline-flex">
                {workspace.name}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canAdmin && onOpenStorageSettings && (
            <Button variant="ghost" size="sm" onClick={onOpenStorageSettings}>
              <Settings size={13} />
              <span className="hidden sm:inline">配额设置</span>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onNavigateHome}>
            <ArrowLeft size={13} />
            <span>返回工作台</span>
          </Button>
        </div>
      </header>

      {/* Main Content */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-8">
          <StorageQuotaView
            workspaceId={workspace?.id}
            canViewStats={canAdmin}
            canEditFiles={canEditFiles}
            onSelectDoc={onSelectDoc}
          />
        </div>
      </ScrollArea>
    </section>
  );
};
