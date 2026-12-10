import React, { useState, useEffect, useMemo } from 'react';
import {
  BookOpen,
  Users,
  Star,
  HardDrive,
  Plus,
  Settings,
  Search,
  Clock,
  ChevronRight,
  FolderTree,
  PanelLeftOpen,
  Sun,
  Moon,
} from 'lucide-react';
import { toast } from 'sonner';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { SettingsTab } from '../Settings/SettingsModal';
import { DocEmblemIcon } from '../Editor/emblems';
import { useTheme } from '../../stores/themeStore';
import { Button, Card, Badge, ScrollArea, Tooltip, TooltipTrigger, TooltipContent } from '../ui';
import { formatApiErrorMessage } from '../../lib/errorMessage';

function countDescendants(node: ExtendedDocNode): number {
  return (node.children || []).reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

export interface WorkspaceDashboardProps {
  onCreateRootDoc?: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenSettings?: (tab?: SettingsTab) => void;
  onOpenSearch?: () => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export const WorkspaceDashboard: React.FC<WorkspaceDashboardProps> = ({
  onSelectDoc,
  onCreateRootDoc,
  onOpenSettings,
  onOpenSearch,
  onToggleSidebar,
  isSidebarOpen = true,
}) => {
  const activeWorkspace = kbStore.getActiveWorkspace();
  const currentUser = apiClient.getCurrentUser();
  const { resolved: resolvedTheme, toggle: toggleTheme } = useTheme();

  const [allDocs, setAllDocs] = useState<ExtendedDocNode[]>([]);
  const [rootDocs, setRootDocs] = useState<ExtendedDocNode[]>([]);
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>([]);
  const [membersCount, setMembersCount] = useState<number>(1);
  const [storageUsed, setStorageUsed] = useState<string>('0 MB');
  const [storagePercentage, setStoragePercentage] = useState<number>(0);
  const [isCreatingRoot, setIsCreatingRoot] = useState(false);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return '早上好';
    if (hour >= 12 && hour < 18) return '下午好';
    return '晚上好';
  };

  const syncDashboardData = () => {
    const tree = kbStore.getTree();
    setRootDocs([...tree]);
    const flattened = kbStore.getAllDocs();
    setAllDocs([...flattened]);
    setFavorites([...kbStore.getFavorites()]);

    const ws = kbStore.getActiveWorkspace();
    if (ws) {
      const members = kbStore.getMembers(ws.id);
      setMembersCount(members.length > 0 ? members.length : 1);
    } else {
      setMembersCount(1);
    }
  };

  useEffect(() => {
    let active = true;
    syncDashboardData();
    const unsub = kbStore.subscribe(syncDashboardData);
    setStorageUsed('0 MB');
    setStoragePercentage(0);

    if (activeWorkspace?.id && apiClient.getToken() && !kbStore.getIsDemoMode()) {
      kbStore
        .getStorageStats(activeWorkspace.id)
        .then((stats) => {
          if (!active) return;
          const mb = (stats.totalBytes / (1024 * 1024)).toFixed(1);
          setStorageUsed(`${mb} MB`);
          setStoragePercentage(stats.usedPercentage);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      unsub();
    };
  }, [activeWorkspace?.id]);

  const handleCreateRootDoc = async () => {
    if (isCreatingRoot || activeWorkspace?.role === 'VIEWER') return;
    if (onCreateRootDoc) { onCreateRootDoc(); return; }
    setIsCreatingRoot(true);
    try {
      const newDoc = await kbStore.createDoc('未命名知识库');
      if (newDoc?.id) {
        onSelectDoc(newDoc.id);
      }
    } catch (err) {
      toast.error(`新建知识库失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setIsCreatingRoot(false);
    }
  };

  const handleToggleFavorite = async (e: React.MouseEvent, docId: string) => {
    e.stopPropagation();
    try {
      await kbStore.toggleFavorite(docId);
    } catch (err) {
      toast.error(`收藏操作失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    }
  };

  const formatRelativeTime = (timeStr?: string) => {
    if (!timeStr) return '刚刚';
    try {
      const diff = Date.now() - new Date(timeStr).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return '刚刚';
      if (mins < 60) return `${mins} 分钟前`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours} 小时前`;
      const days = Math.floor(hours / 24);
      if (days < 7) return `${days} 天前`;
      return new Date(timeStr).toLocaleDateString();
    } catch {
      return '刚刚';
    }
  };

  const recentDocs = useMemo(
    () =>
      [...allDocs]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 6),
    [allDocs],
  );

  const favoriteDocs = useMemo(() => {
    const seen = new Set<string>();
    return favorites
      .map((fav) => kbStore.findDoc(fav.id) || fav)
      .filter((d): d is ExtendedDocNode => {
        if (!d || seen.has(d.id)) return false;
        seen.add(d.id);
        return true;
      });
  }, [favorites]);

  const metrics = [
    {
      label: '文稿总量',
      value: allDocs.length,
      unit: '篇',
      icon: BookOpen,
      hint: '团队沉淀的结构化知识',
    },
    {
      label: '协作成员',
      value: membersCount,
      unit: '人',
      icon: Users,
      hint: '点击管理成员与权限矩阵',
      action: () => onOpenSettings?.('members'),
    },
    {
      label: '星标收藏',
      value: favoriteDocs.length,
      unit: '篇',
      icon: Star,
      hint: '高频查阅文稿',
    },
    {
      label: '附件配额',
      value: storageUsed,
      unit: '',
      icon: HardDrive,
      hint: `已占用空间限额 ${storagePercentage.toFixed(1)}%`,
      action: () => onOpenSettings?.('storage'),
    },
  ];

  const dateLabel = new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date());

  const excerpt = (doc: ExtendedDocNode) =>
    doc.contentMd
      ?.replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gi, ' ')
      .replace(/^\s*[-*+]\s+/gm, ' ')
      .replace(/[#*`>_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 76) || '点击打开此知识库，继续编写与团队协同。';

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-canvas text-ink">
      {/* Chromeless Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-line bg-[var(--nt-topbar)] px-5 sm:px-8 backdrop-blur-md">
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          {!isSidebarOpen && onToggleSidebar && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleSidebar}
              className="mr-1"
              aria-label="展开侧边栏"
            >
              <PanelLeftOpen size={14} />
            </Button>
          )}
          <span>{activeWorkspace?.name || 'Noter 工作空间'}</span>
          <span className="opacity-40">/</span>
          <span className="font-medium text-ink">工作台概览</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-xs text-ink-subtle">{dateLabel}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleTheme}
                aria-label="切换浅色或深色模式"
              >
                {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{resolvedTheme === 'dark' ? '切换宣纸浅色' : '切换墨玉深色'}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="空间设置"
                onClick={() => onOpenSettings?.('general')}
              >
                <Settings size={14} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>工作空间设置</TooltipContent>
          </Tooltip>
        </div>
      </header>

      <ScrollArea className="flex-1 min-h-0">
        <div className="mx-auto w-full max-w-[1160px] space-y-7 px-6 py-7 sm:px-10">
          {/* Editorial Welcome Stage */}
          <Card className="grid grid-cols-1 items-center gap-6 overflow-hidden border-line bg-surface p-7 sm:p-8 lg:grid-cols-[minmax(0,1fr)_240px]">
            <div>
              <div className="mb-2.5 flex items-center gap-2 text-xs font-medium text-accent">
                <span className="h-2 w-2 rounded-full bg-accent ring-4 ring-accent-soft" />
                <span>
                  {getGreeting()}，{currentUser?.username || '协作者'}
                </span>
              </div>
              <h1 className="font-serif-editorial text-[clamp(24px,2.5vw,33px)] font-semibold leading-[1.34] tracking-[-0.02em] text-ink">
                让好想法，
                <br />
                成为团队的<span className="text-accent">共同知识。</span>
              </h1>
              <p className="mt-2.5 text-[13px] leading-relaxed text-ink-muted">
                从一篇静谧文稿开始。记录灵感、沉淀架构，在纸墨之间与团队持续协同。
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <Button
                  variant="default"
                  size="lg"
                  disabled={isCreatingRoot}
                  onClick={handleCreateRootDoc}
                >
                  <Plus size={15} />
                  <span>{isCreatingRoot ? '正在创建…' : '新建文稿'}</span>
                </Button>
                {onOpenSearch && (
                  <Button variant="outline" size="lg" onClick={onOpenSearch}>
                    <Search size={14} />
                    <span>全局检索</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="hidden lg:flex h-[176px] w-[240px] items-center justify-center pointer-events-none select-none">
              <svg
                className="h-full w-full"
                viewBox="0 0 260 190"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path d="M20 154 Q 90 105, 160 128 T 250 86" stroke="var(--nt-line-strong)" strokeWidth="1" />
                <path d="M20 132 Q 100 84, 172 108 T 250 64" stroke="var(--nt-line)" strokeWidth="1" />
                <rect x="76" y="24" width="128" height="138" rx="9" fill="var(--nt-subtle-bg)" stroke="var(--nt-line-strong)" strokeWidth="1" transform="rotate(6 140 93)" />
                <rect x="52" y="18" width="134" height="146" rx="9" fill="var(--nt-canvas)" stroke="var(--nt-line-strong)" strokeWidth="1" />
                <rect x="66" y="32" width="26" height="26" rx="6" fill="var(--nt-accent-soft)" stroke="var(--nt-accent-border)" strokeWidth="1" />
                <rect x="73" y="39" width="12" height="12" rx="1.5" stroke="var(--nt-accent)" strokeWidth="1.3" />
                <line x1="77" y1="39" x2="77" y2="51" stroke="var(--nt-accent)" strokeWidth="1.2" />
                <rect x="100" y="36" width="66" height="6" rx="3" fill="var(--nt-ink)" opacity="0.78" />
                <rect x="100" y="46" width="42" height="4.5" rx="2.25" fill="var(--nt-muted)" opacity="0.5" />
                <rect x="66" y="74" width="106" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
                <rect x="66" y="85" width="94" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
                <rect x="66" y="96" width="102" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
                <rect x="66" y="107" width="70" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
                <line x1="66" y1="126" x2="172" y2="126" stroke="var(--nt-line)" strokeWidth="1" />
                <circle cx="72" cy="138" r="3.5" fill="var(--nt-status-ready)" />
                <rect x="82" y="135.5" width="44" height="5" rx="2.5" fill="var(--nt-muted)" opacity="0.55" />
                <circle cx="166" cy="138" r="3.5" fill="var(--nt-accent)" />
              </svg>
            </div>
          </Card>

          {/* Metrics Row */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4" aria-label="工作空间统计">
            {metrics.map(({ label, value, unit, icon: Icon, hint, action }) => {
              const content = (
                <>
                  <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                    <span>{label}</span>
                    <Icon
                      size={15}
                      className={action ? 'text-ink-subtle transition-colors group-hover:text-accent' : 'text-ink-subtle'}
                    />
                  </div>
                  <div className="font-mono-tabular mt-2.5 text-2xl font-bold tracking-tight text-ink">
                    {value}
                    {unit && <span className="ml-1.5 text-xs font-normal text-ink-muted">{unit}</span>}
                  </div>
                  <p className="mt-1.5 text-[11.5px] text-ink-subtle">{hint}</p>
                </>
              );

              if (!action) {
                return (
                  <Card key={label} className="p-4 text-left shadow-ambient">
                    {content}
                  </Card>
                );
              }

              return (
                <button
                  key={label}
                  type="button"
                  onClick={action}
                  className="group rounded-lg border border-line bg-surface p-4 text-left shadow-ambient transition-all hover:-translate-y-0.5 hover:border-accent-border"
                >
                  {content}
                </button>
              );
            })}
          </section>

          {/* Starred Section */}
          {favoriteDocs.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">星标文稿</h2>
                  <Badge variant="accent" className="font-mono-tabular">
                    {favoriteDocs.length}
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {favoriteDocs.map((doc) => (
                  <Card
                    key={doc.id}
                    className="flex items-center justify-between p-1 transition-colors hover:border-accent-border"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDoc(doc.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2.5 text-left"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                        <DocEmblemIcon icon={doc.icon} size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-[13px] font-semibold text-ink">
                          {doc.title || '无标题文稿'}
                        </strong>
                        <span className="mt-0.5 block text-[11px] text-ink-subtle">
                          {formatRelativeTime(doc.updatedAt)}更新
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(event) => handleToggleFavorite(event, doc.id)}
                      title="取消星标"
                      aria-label={`取消星标 ${doc.title || '无标题文稿'}`}
                      className="mr-2 rounded-md p-1.5 text-accent transition-colors hover:bg-hover"
                    >
                      <Star size={14} fill="currentColor" />
                    </button>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {/* Library + Recent Stream */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_290px]">
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">我的知识库</h2>
                  <Badge variant="neutral" className="font-mono-tabular">
                    {rootDocs.length}
                  </Badge>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCreateRootDoc}
                  disabled={isCreatingRoot}
                >
                  <Plus size={13} />
                  <span>新建</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {rootDocs.map((root) => (
                  <button
                    key={root.id}
                    type="button"
                    onClick={() => onSelectDoc(root.id)}
                    className="group flex flex-col justify-between rounded-lg border border-line bg-surface p-4 text-left shadow-ambient transition-all hover:-translate-y-0.5 hover:border-accent-border"
                  >
                    <div>
                      <div className="mb-3 flex items-center justify-between">
                        <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-subtle text-ink transition-colors group-hover:border-accent-border group-hover:text-accent">
                          <DocEmblemIcon icon={root.icon} size={17} />
                        </span>
                        <ChevronRight
                          size={15}
                          className="text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                        />
                      </div>
                      <h3 className="truncate text-sm font-semibold text-ink">
                        {root.title || '无标题知识库'}
                      </h3>
                      <p className="mt-1.5 line-clamp-2 h-9 text-xs leading-relaxed text-ink-muted">
                        {excerpt(root)}
                      </p>
                    </div>
                    <div className="font-mono-tabular mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[11px] text-ink-subtle">
                      <span>{countDescendants(root)} 篇子文稿</span>
                      <span>{formatRelativeTime(root.updatedAt)}</span>
                    </div>
                  </button>
                ))}

                <button
                  type="button"
                  onClick={handleCreateRootDoc}
                  disabled={isCreatingRoot}
                  className="flex min-h-[156px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface/60 p-4 text-center transition-colors hover:border-accent hover:bg-accent/10"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-accent text-accent">
                    <Plus size={16} />
                  </span>
                  <strong className="text-[13px] font-semibold text-ink">为下一个想法留一页</strong>
                  <span className="text-[11px] text-ink-subtle">创建空白知识库</span>
                </button>
              </div>
            </section>

            {/* Recent Edits Sidebar */}
            <aside className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">最近编辑</h2>
                <Clock size={14} className="text-ink-subtle" />
              </div>

              <Card className="divide-y divide-line overflow-hidden">
                {recentDocs.length > 0 ? (
                  recentDocs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onSelectDoc(doc.id)}
                      className="group flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-hover"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-subtle text-ink-muted group-hover:text-accent">
                        <DocEmblemIcon icon={doc.icon} size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-xs font-medium text-ink">
                          {doc.title || '无标题文稿'}
                        </strong>
                        <small className="block text-[11px] text-ink-subtle">
                          {formatRelativeTime(doc.updatedAt)}更新
                        </small>
                      </span>
                      <ChevronRight size={13} className="shrink-0 text-ink-subtle group-hover:text-ink" />
                    </button>
                  ))
                ) : (
                  <div className="px-4 py-8 text-center text-xs text-ink-muted">
                    <BookOpen size={22} className="mx-auto mb-2 text-ink-subtle" strokeWidth={1.3} />
                    <p>这里会记住你的创作足迹</p>
                  </div>
                )}
              </Card>

              <div className="flex items-center gap-2.5 rounded-lg border border-line bg-sidebar px-3.5 py-3">
                <FolderTree size={16} className="shrink-0 text-accent" />
                <div className="min-w-0">
                  <strong className="block truncate text-xs font-semibold text-ink">
                    {activeWorkspace?.name || 'Noter 工作空间'}
                  </strong>
                  <p className="text-[11px] text-ink-subtle">静谧协作，沉淀长期知识资产</p>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
};
