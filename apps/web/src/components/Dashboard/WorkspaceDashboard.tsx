import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Activity,
  AlertCircle,
  BookOpen,
  Users,
  ShieldCheck,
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
  Lock,
  LayoutTemplate,
  Network,
  Tag as TagIcon,
  ScrollText,
  Trash2,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { AuditLogDto, UserRole, WorkspaceTemplateDto } from '@syncnote/shared';
import { kbStore, ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { countDescendantsInTree } from '../../services/store/treeHelpers';
import { apiClient } from '../../services/apiClient';
import { KB_TEMPLATES, KbTemplate } from '../../config/kbTemplates';
import { workspaceTemplateToKbTemplate } from '../Modals/TemplatePickerModal';
import { SettingsTab } from '../Settings/SettingsModal';
import { DocEmblemIcon } from '../Editor/emblems';
import { useTheme } from '../../stores/themeStore';
import { Button, Card, Badge, ScrollArea, Tooltip, TooltipTrigger, TooltipContent } from '../ui';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { KnowledgeReviewBadge } from '../KnowledgeReview/KnowledgeReviewBadge';
import { describeReviewReason, isDocReviewDue } from '../KnowledgeReview/knowledgeReviewStatus';
import { useKnowledgeReviewIndex } from '../KnowledgeReview/useKnowledgeReviewIndex';
import {
  STALE_DOC_DAYS,
  computeKnowledgeHealth,
  formatTeamActivityEntry,
} from './dashboardInsights';

type CatalogStatus = 'all' | 'verified' | 'unverified' | 'needsReview' | 'locked' | 'stale' | 'untagged';

const OFFLINE_TEMPLATES_STORAGE_KEY = 'noter_offline_templates';

function isKbStoreOnline(): boolean {
  const storeAny = kbStore as unknown as { isOnline?: () => boolean };
  if (typeof storeAny.isOnline === 'function') {
    return storeAny.isOnline();
  }
  return Boolean(
    apiClient.getToken() &&
      !kbStore.getIsDemoMode() &&
      (typeof navigator === 'undefined' || navigator.onLine !== false),
  );
}

function readOfflineTemplates(workspaceId?: string): WorkspaceTemplateDto[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WorkspaceTemplateDto =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string') &&
        (!workspaceId || !item.workspaceId || item.workspaceId === workspaceId),
    );
  } catch {
    return [];
  }
}

export interface WorkspaceDashboardProps {
  onCreateRootDoc?: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenSettings?: (tab?: SettingsTab) => void;
  onOpenSearch?: () => void;
  onOpenTemplates?: () => void;
  onOpenTopology?: () => void;
  onOpenTrash?: () => void;
  onCreateFromTemplate?: (template: KbTemplate) => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export const WorkspaceDashboard: React.FC<WorkspaceDashboardProps> = ({
  onSelectDoc,
  onCreateRootDoc,
  onOpenSettings,
  onOpenSearch,
  onOpenTemplates,
  onOpenTopology,
  onOpenTrash,
  onCreateFromTemplate,
  onToggleSidebar,
  isSidebarOpen = true,
}) => {
  const activeWorkspace = kbStore.getActiveWorkspace();
  const currentUser = apiClient.getCurrentUser();
  const { resolved: resolvedTheme, toggle: toggleTheme } = useTheme();

  const [allDocs, setAllDocs] = useState<ExtendedDocNode[]>(() => [...kbStore.getAllDocs()]);
  const [rootDocs, setRootDocs] = useState<ExtendedDocNode[]>(() => [...kbStore.getTree()]);
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>(() => [...kbStore.getFavorites()]);
  const [tags, setTags] = useState<TagItem[]>(() => [...kbStore.getTags()]);
  const [selectedTagId, setSelectedTagId] = useState<string>('');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<CatalogStatus>('all');
  const catalogHeadingRef = useRef<HTMLHeadingElement>(null);
  const [recentActivities, setRecentActivities] = useState<AuditLogDto[]>([]);
  const [customTemplates, setCustomTemplates] = useState<WorkspaceTemplateDto[]>([]);
  const [membersCount, setMembersCount] = useState<number>(() => {
    const ws = kbStore.getActiveWorkspace();
    if (!ws) return 1;
    const members = kbStore.getMembers(ws.id);
    return members.length > 0 ? members.length : 1;
  });
  const [storageUsed, setStorageUsed] = useState<string>('0 MB');
  const [storagePercentage, setStoragePercentage] = useState<number>(0);
  const [isCreatingRoot, setIsCreatingRoot] = useState(false);
  const isAdminOrOwner =
    activeWorkspace?.role === UserRole.OWNER || activeWorkspace?.role === UserRole.ADMIN;
  const canCreate = Boolean(activeWorkspace && activeWorkspace.role !== UserRole.VIEWER);
  const reviewIndex = useKnowledgeReviewIndex(allDocs, isKbStoreOnline(), activeWorkspace?.id);
  const showCatalogStatus = (status: CatalogStatus) => {
    setSelectedTagId('');
    setCatalogStatusFilter(status);
    catalogHeadingRef.current?.scrollIntoView({ block: 'start' });
    catalogHeadingRef.current?.focus({ preventScroll: true });
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return '早上好';
    if (hour >= 12 && hour < 18) return '下午好';
    return '晚上好';
  };

  const syncDashboardData = () => {
    setRootDocs([...kbStore.getTree()]);
    setAllDocs([...kbStore.getAllDocs()]);
    setFavorites([...kbStore.getFavorites()]);
    setTags([...kbStore.getTags()]);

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
    setSelectedTagId('');
    setCatalogStatusFilter('all');
    setRecentActivities([]);
    setCustomTemplates([]);

    if (activeWorkspace?.id && apiClient.getToken() && isKbStoreOnline()) {
      apiClient
        .listWorkspaceTemplates(activeWorkspace.id)
        .then((list) => {
          if (active) setCustomTemplates(Array.isArray(list) ? list : []);
        })
        .catch(() => {});

      if (isAdminOrOwner) {
        kbStore
          .getStorageStats(activeWorkspace.id)
          .then((stats) => {
            if (!active) return;
            const mb = (stats.totalBytes / (1024 * 1024)).toFixed(1);
            setStorageUsed(`${mb} MB`);
            setStoragePercentage(stats.usedPercentage);
          })
          .catch(() => {});

        apiClient
          .getAuditLogs(activeWorkspace.id, { limit: 6 })
          .then((logs) => {
            if (active) setRecentActivities(logs);
          })
          .catch(() => {});
      }
    } else {
      setCustomTemplates(readOfflineTemplates(activeWorkspace?.id));
    }

    return () => {
      active = false;
      unsub();
    };
  }, [activeWorkspace?.id, isAdminOrOwner]);

  const handleCreateRootDoc = async () => {
    if (isCreatingRoot || !canCreate) return;
    if (onCreateRootDoc) { onCreateRootDoc(); return; }
    setIsCreatingRoot(true);
    try {
      const newDoc = await kbStore.createDoc(null, '未命名知识页');
      if (newDoc?.id) {
        onSelectDoc(newDoc.id);
      }
    } catch (err) {
      toast.error(`新建知识页失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setIsCreatingRoot(false);
    }
  };

  const handleQuickTemplate = async (template: KbTemplate) => {
    if (!canCreate || isCreatingRoot) return;
    if (onCreateFromTemplate) {
      onCreateFromTemplate(template);
      return;
    }
    setIsCreatingRoot(true);
    try {
      const created = await kbStore.createDoc(null, template.defaultTitle, false, {
        initialAst: template.initialAst,
        icon: template.icon,
        contentMd: template.contentMd,
      });
      if (created?.id) onSelectDoc(created.id);
    } catch (err) {
      toast.error(`创建模板页面失败：${formatApiErrorMessage(err, '请稍后重试')}`);
    } finally {
      setIsCreatingRoot(false);
    }
  };

  const handleToggleFavorite = async (e: React.MouseEvent, docId: string) => {
    e.stopPropagation();
    try {
      await kbStore.toggleFavorite(docId);
    } catch (err) {
      toast.error(`更新收藏失败：${formatApiErrorMessage(err, '请稍后重试')}`);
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

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const doc of allDocs) {
      for (const tid of doc.tags || []) {
        map.set(tid, (map.get(tid) || 0) + 1);
      }
    }
    return map;
  }, [allDocs]);

  const healthSummary = useMemo(
    () => computeKnowledgeHealth(allDocs, STALE_DOC_DAYS, Date.now(), reviewIndex.reviews),
    [allDocs, reviewIndex.reviews],
  );
  const verifiedDocs = healthSummary.verifiedDocs;
  const unverifiedCount = [...healthSummary.reviewStatusByDocId.values()].filter((status) => status === 'UNVERIFIED').length;
  const verifiedCoverageComplete = !reviewIndex.loading && !reviewIndex.error && reviewIndex.reviews.size === allDocs.length;
  const catalogCounts: Partial<Record<CatalogStatus, number>> = {
    verified: verifiedDocs.length,
    unverified: unverifiedCount,
    needsReview: healthSummary.reviewDueDocs.length,
    locked: healthSummary.lockedCount,
    stale: healthSummary.staleDocs.length,
    untagged: healthSummary.untaggedDocs.length,
  };

  const displayedCatalogDocs = useMemo(() => {
    if (!selectedTagId && catalogStatusFilter === 'all') return rootDocs;
    const staleIds = new Set(healthSummary.staleDocs.map(({ id }) => id));
    return allDocs.filter((doc) => {
      if (selectedTagId && !(doc.tags || []).includes(selectedTagId)) return false;
      const status = healthSummary.reviewStatusByDocId.get(doc.id);
      if (catalogStatusFilter === 'verified' && status !== 'VERIFIED') return false;
      if (catalogStatusFilter === 'unverified' && status !== 'UNVERIFIED') return false;
      if (catalogStatusFilter === 'needsReview' && status !== 'NEEDS_REVIEW') return false;
      if (catalogStatusFilter === 'locked' && !doc.isLocked) return false;
      if (catalogStatusFilter === 'stale' && !staleIds.has(doc.id)) return false;
      if (catalogStatusFilter === 'untagged' && (doc.tags?.length || 0) > 0) return false;
      return true;
    });
  }, [allDocs, rootDocs, selectedTagId, catalogStatusFilter, healthSummary]);

  const hasActiveCatalogFilter = Boolean(selectedTagId) || catalogStatusFilter !== 'all';

  const structuredTemplates = useMemo(
    () => KB_TEMPLATES.filter((t) => t.id !== 'blank'),
    [],
  );

  const metrics = [
    {
      label: '当前可见知识页面',
      value: allDocs.length,
      unit: '篇',
      icon: BookOpen,
      hint: `${rootDocs.length} 个一级知识目录`,
    },
    {
      label: '已定稿锁定页面',
      value: healthSummary.lockedCount,
      unit: '篇',
      icon: Lock,
      hint: '定稿限制编辑，不代表内容已核验',
      action: healthSummary.lockedCount > 0 ? () => showCatalogStatus('locked') : undefined,
    },
    {
      label: '协作成员与角色',
      value: membersCount,
      unit: '人',
      icon: Users,
      hint: '查看空间成员与权限',
      action: onOpenSettings ? () => onOpenSettings('members') : undefined,
    },
    {
      label: '共享附件与配额',
      value: isAdminOrOwner ? storageUsed : '文件库',
      unit: '',
      icon: HardDrive,
      hint: isAdminOrOwner
        ? `已用 ${storagePercentage.toFixed(1)}% · 查看空间资产`
        : '点击浏览空间内文档附件',
      action: onOpenSettings ? () => onOpenSettings('storage') : undefined,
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
      .replace(/[#*`>_~|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 76) || '打开页面阅读正文和下级章节。';

  const breadcrumbSummary = (docId: string) => {
    const trail = kbStore.getBreadcrumbTrail(docId);
    if (trail.length <= 1) return activeWorkspace?.name || '空间根目录';
    return trail
      .slice(0, -1)
      .map((item) => item.title)
      .join(' / ');
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-canvas text-ink">
      {/* Portal Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line bg-[var(--nt-topbar)] px-3 sm:px-8 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2 text-xs text-ink-muted">
          {!isSidebarOpen && onToggleSidebar && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleSidebar}
              className="mr-1"
              aria-expanded={isSidebarOpen}
              aria-controls="noter-left-sidebar"
              aria-label="展开侧边栏"
            >
              <PanelLeftOpen size={14} />
            </Button>
          )}
          <span className="truncate">{activeWorkspace?.name || 'Noter 工作空间'}</span>
          <span className="opacity-40" aria-hidden="true">/</span>
          <span className="shrink-0 font-medium text-ink">团队知识库门户</span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="hidden md:inline mr-2 text-xs text-ink-subtle">{dateLabel}</span>
          {onOpenSettings && (
            <Button
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex h-7 gap-1.5 px-2.5 text-xs text-ink-muted"
              onClick={() => onOpenSettings('storage')}
            >
              <HardDrive size={13} />
              <span>文件存储</span>
            </Button>
          )}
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
        <div className="mx-auto w-full max-w-[1180px] space-y-6 px-3 py-5 sm:space-y-7 sm:px-10 sm:py-7">
          {/* Knowledge Base Portal Hero */}
          <Card className="grid grid-cols-1 items-center gap-6 overflow-hidden border-line bg-surface p-4 sm:p-8 lg:grid-cols-[minmax(0,1fr)_240px]">
            <div>
              <div className="mb-2.5 flex items-center gap-2 text-xs font-medium text-accent">
                <span className="h-2 w-2 rounded-full bg-accent ring-4 ring-accent-soft" />
                <span>
                  {getGreeting()}，{currentUser?.username || '协作者'} · {activeWorkspace?.name || '团队空间'}
                </span>
              </div>
              <h1 className="font-serif-editorial text-[clamp(21px,2.4vw,32px)] font-semibold leading-[1.34] tracking-[-0.02em] text-ink">
                查找和使用<span className="text-accent">团队知识</span>
              </h1>
              <p className="mt-2.5 text-[13px] leading-relaxed text-ink-muted">
                搜索团队规范、操作指南和项目决策。优先查阅已核验内容；定稿锁定只限制编辑，不代表内容仍然有效。
              </p>
              {onOpenSearch && (
                <Button variant="default" size="lg" onClick={onOpenSearch} className="mt-4 min-h-11 w-full justify-start sm:w-auto">
                  <Search size={16} aria-hidden="true" />
                  <span>全局检索知识库</span>
                </Button>
              )}
              {activeWorkspace?.role === UserRole.VIEWER && (
                <p className="mt-3 text-xs text-ink-muted">你在此空间拥有阅读权限，可检索和查阅可见文档。</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {canCreate && onOpenTemplates && (
                  <Button variant="outline" onClick={onOpenTemplates}>
                    <LayoutTemplate size={14} aria-hidden="true" />
                    <span>按模板创建页面</span>
                  </Button>
                )}
                {canCreate && (
                  <Button variant="outline" disabled={isCreatingRoot} onClick={handleCreateRootDoc}>
                    <Plus size={14} aria-hidden="true" />
                    <span>{isCreatingRoot ? '正在创建…' : '新建空白知识页'}</span>
                  </Button>
                )}
                {onOpenTopology && (
                  <Button variant="outline" size="lg" onClick={onOpenTopology}>
                    <Network size={14} className="text-accent" />
                    <span>知识拓扑图谱</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="hidden lg:flex h-[176px] w-[240px] items-center justify-center pointer-events-none select-none">
              <svg
                aria-hidden="true"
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

          <section className="space-y-3" aria-label="已核验知识">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck size={15} className="text-accent" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">已核验知识</h2>
                {verifiedDocs.length > 0 && <Badge variant="accent">{verifiedDocs.length} 篇</Badge>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {verifiedDocs.length > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => showCatalogStatus('verified')}>查看全部已核验</Button>
                )}
                {healthSummary.reviewDueDocs.length > 0 && (
                  <Button size="sm" variant="outline" onClick={() => showCatalogStatus('needsReview')}>
                    待复审 · {healthSummary.reviewDueDocs.length} 篇
                  </Button>
                )}
              </div>
            </div>
            {reviewIndex.error && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-subtle p-3 text-xs">
                <span role="alert">核验状态未读取：{reviewIndex.error}</span>
                <Button variant="outline" size="sm" onClick={reviewIndex.refresh}>重试</Button>
              </div>
            )}
            {reviewIndex.loading && <p role="status" className="text-xs text-ink-muted">正在核查可见页面状态…</p>}
            {!verifiedCoverageComplete && !reviewIndex.loading && !reviewIndex.error && (
              <p className="text-xs text-ink-muted">部分页面核验状态未确认。仍可从目录或搜索查阅，但请不要将定稿视为有效性保证。</p>
            )}
            {verifiedDocs.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {verifiedDocs.slice(0, 6).map((doc) => {
                  const review = reviewIndex.reviews.get(doc.id);
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onSelectDoc(doc.id)}
                      className="group min-w-0 rounded-lg border border-accent-border/70 bg-surface p-3.5 text-left shadow-ambient hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="flex flex-wrap gap-1.5">
                        <KnowledgeReviewBadge status="VERIFIED" />
                        {doc.isLocked && <Badge variant="subtle" className="gap-1"><Lock size={10} aria-hidden="true" />定稿锁定</Badge>}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <DocEmblemIcon icon={doc.icon} size={15} className="shrink-0 text-accent" />
                        <strong className="truncate text-[13.5px] text-ink">{doc.title || '无标题知识页'}</strong>
                      </div>
                      <p className="mt-1 truncate text-xs text-ink-muted">{breadcrumbSummary(doc.id)}</p>
                      {review?.expiresAt && (
                        <p className="mt-1 text-[11px] text-ink-subtle">
                          有效至 <time dateTime={review.expiresAt}>{new Date(review.expiresAt).toLocaleDateString('zh-CN')}</time>
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : verifiedCoverageComplete && (
              <Card className="border-dashed bg-surface/60 px-4 py-3 text-xs text-ink-muted">
                当前可见页面中没有仍在有效期内的核验记录。可继续搜索或浏览知识目录。
              </Card>
            )}
          </section>

          {/* Metrics Row */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4" aria-label="知识库统计概览">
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
                  <div className="font-mono-tabular mt-2.5 flex items-baseline gap-1 text-2xl font-bold tracking-tight text-ink">
                    <span>{value}</span>
                    {unit && <span className="text-xs font-normal text-ink-muted">{unit}</span>}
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
                  className="group rounded-lg border border-line bg-surface p-4 text-left shadow-ambient transition-all hover:-translate-y-0.5 hover:border-accent-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {content}
                </button>
              );
            })}
          </section>

          {/* Quick KB Templates */}
          {canCreate && <section className="space-y-3" aria-label="团队知识模板">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LayoutTemplate size={15} className="text-accent" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold tracking-tight text-ink">团队标准模板</h2>
                <Badge variant="neutral" className="text-[11px]">规范化沉淀</Badge>
              </div>
              {onOpenTemplates && (
                <button
                  type="button"
                  onClick={onOpenTemplates}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  <span>打开模板中心</span>
                  <ChevronRight size={13} />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
              {customTemplates.map((customTpl) => {
                const tpl = workspaceTemplateToKbTemplate(customTpl);
                return (
                  <button
                    key={`custom-${customTpl.id}`}
                    type="button"
                    disabled={isCreatingRoot}
                    onClick={() => void handleQuickTemplate(tpl)}
                    className="group flex flex-col justify-between rounded-lg border border-accent-border/50 bg-surface p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-accent-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-1.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent transition-colors">
                          <DocEmblemIcon icon={tpl.icon} size={14} />
                        </span>
                        <span className="truncate rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                          团队自定义 · {tpl.category}
                        </span>
                      </div>
                      <strong className="block truncate text-[13px] font-semibold text-ink">
                        {tpl.name}
                      </strong>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-ink-muted">
                        {tpl.description}
                      </p>
                    </div>
                    <div className="mt-2.5 flex items-center gap-1 text-[11px] font-medium text-accent opacity-80 group-hover:opacity-100">
                      <Plus size={11} />
                      <span>一键应用</span>
                    </div>
                  </button>
                );
              })}
              {structuredTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={isCreatingRoot}
                  onClick={() => void handleQuickTemplate(tpl)}
                  className="group flex flex-col justify-between rounded-lg border border-line bg-surface p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-accent-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-subtle text-ink-muted transition-colors group-hover:bg-accent-soft group-hover:text-accent">
                        <DocEmblemIcon icon={tpl.icon} size={14} />
                      </span>
                      <span className="text-[10.5px] font-medium text-ink-subtle">{tpl.category}</span>
                    </div>
                    <strong className="block truncate text-[13px] font-semibold text-ink">
                      {tpl.name}
                    </strong>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-ink-muted">
                      {tpl.description}
                    </p>
                  </div>
                  <div className="mt-2.5 flex items-center gap-1 text-[11px] font-medium text-accent opacity-80 group-hover:opacity-100">
                    <Plus size={11} />
                    <span>一键应用</span>
                  </div>
                </button>
              ))}
            </div>
          </section>}

          {/* Starred Section */}
          {favoriteDocs.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Star size={15} className="text-accent" aria-hidden="true" />
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">常用星标</h2>
                  <Badge variant="accent" className="font-mono-tabular">
                    {favoriteDocs.length}
                  </Badge>
                </div>
              </div>

              <div
                className={`grid grid-cols-1 gap-3 ${
                  favoriteDocs.length === 1
                    ? ''
                    : favoriteDocs.length === 2
                      ? 'sm:grid-cols-2'
                      : 'sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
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
                        <span className="flex items-center gap-1.5">
                          <strong className="truncate text-[13px] font-semibold text-ink">
                            {doc.title || '无标题知识页'}
                          </strong>
                          {doc.isLocked && <Lock size={11} className="shrink-0 text-accent" />}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-ink-subtle">
                          {breadcrumbSummary(doc.id)} · {formatRelativeTime(doc.updatedAt)}更新
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(event) => handleToggleFavorite(event, doc.id)}
                      title="取消星标"
                      aria-label={`取消星标 ${doc.title || '无标题知识页'}`}
                      className="mr-2 rounded-md p-1.5 text-accent transition-colors hover:bg-hover"
                    >
                      <Star size={14} fill="currentColor" />
                    </button>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {/* Directory Catalog + Governance & Recent Rail */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderTree size={15} className="text-ink-muted" aria-hidden="true" />
                  <h2 ref={catalogHeadingRef} tabIndex={-1} className="scroll-mt-3 text-[15px] font-semibold tracking-tight text-ink">
                    {hasActiveCatalogFilter ? '筛选结果目录' : '知识目录体系'}
                  </h2>
                  <Badge variant="neutral" className="font-mono-tabular">
                    {displayedCatalogDocs.length}
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  {hasActiveCatalogFilter && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSelectedTagId('');
                        setCatalogStatusFilter('all');
                      }}
                    >
                      重置筛选
                    </Button>
                  )}
                  {canCreate && (
                    <Button variant="outline" size="sm" onClick={handleCreateRootDoc} disabled={isCreatingRoot}>
                      <Plus size={13} aria-hidden="true" />
                      新建目录页
                    </Button>
                  )}
                </div>
              </div>

              {/* Tag & Status Filter Bar */}
              {(tags.length > 0 || Object.values(catalogCounts).some((count) => count > 0)) && (
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="知识目录筛选">
                  <button
                    type="button"
                    aria-pressed={!hasActiveCatalogFilter}
                    onClick={() => {
                      setSelectedTagId('');
                      setCatalogStatusFilter('all');
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                      !hasActiveCatalogFilter
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-line bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    全部一级目录 ({rootDocs.length})
                  </button>

                  {([
                    ['verified', '已核验'],
                    ['unverified', '未核验'],
                    ['needsReview', '待复审'],
                    ['locked', '定稿锁定'],
                    ['stale', `超 ${STALE_DOC_DAYS} 天未更新`],
                    ['untagged', '未归类标签'],
                  ] as const).map(([status, label]) => {
                    const count = catalogCounts[status] ?? 0;
                    if (count === 0 && catalogStatusFilter !== status) return null;
                    return (
                      <button
                        key={status}
                        type="button"
                        aria-pressed={catalogStatusFilter === status}
                        onClick={() => setCatalogStatusFilter((prev) => (prev === status ? 'all' : status))}
                        className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                          catalogStatusFilter === status
                            ? 'border-accent-border bg-accent-soft text-accent'
                            : 'border-line bg-surface text-ink-muted hover:text-ink'
                        }`}
                      >
                        {label} ({count})
                      </button>
                    );
                  })}

                  {tags.map((tag) => {
                    const active = selectedTagId === tag.id;
                    const count = tagCounts.get(tag.id) || 0;
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedTagId(active ? '' : tag.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                          active
                            ? 'border-accent-border bg-accent-soft text-accent'
                            : 'border-line bg-surface text-ink-muted hover:text-ink'
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: tag.color }}
                        />
                        <span>{tag.name}</span>
                        <span className="font-mono-tabular text-[10.5px] opacity-75">{count}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div
                className={`grid grid-cols-1 gap-3.5 ${
                  displayedCatalogDocs.length === 1 && hasActiveCatalogFilter ? '' : 'sm:grid-cols-2'
                }`}
              >
                {displayedCatalogDocs.map((node) => {
                  const directChildren = node.children || [];
                  const totalDescendants = countDescendantsInTree(node);
                  return (
                    <div
                      key={node.id}
                      className="group flex flex-col justify-between rounded-lg border border-line bg-surface p-4 text-left shadow-ambient transition-all hover:border-accent-border"
                    >
                      <div>
                        <button
                          type="button"
                          onClick={() => onSelectDoc(node.id)}
                          className="block w-full rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-subtle text-ink transition-colors group-hover:border-accent-border group-hover:text-accent">
                              <DocEmblemIcon icon={node.icon} size={17} />
                            </span>
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <KnowledgeReviewBadge status={healthSummary.reviewStatusByDocId.get(node.id) ?? 'UNKNOWN'} />
                              {node.isLocked && (
                                <Badge variant="accent" className="gap-1 text-[10px]">
                                  <Lock size={10} />
                                  <span>定稿锁定</span>
                                </Badge>
                              )}
                              {node.isRestricted && (
                                <Badge variant="neutral" className="text-[10px]">受限</Badge>
                              )}
                              <ChevronRight
                                size={15}
                                className="text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                              />
                            </div>
                          </div>
                          <h3 className="truncate text-sm font-semibold text-ink group-hover:text-accent">
                            {node.title || '无标题知识页'}
                          </h3>
                          <p className="mt-1.5 line-clamp-2 h-9 text-xs leading-relaxed text-ink-muted">
                            {excerpt(node)}
                          </p>
                        </button>

                        {directChildren.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {directChildren.slice(0, 3).map((child) => (
                              <button
                                key={child.id}
                                type="button"
                                onClick={() => onSelectDoc(child.id)}
                                className="inline-flex max-w-[150px] items-center gap-1 rounded border border-line bg-canvas px-2 py-0.5 text-[11px] text-ink-muted transition-colors hover:border-accent-border hover:text-ink"
                              >
                                <DocEmblemIcon icon={child.icon} size={11} className="shrink-0" />
                                <span className="truncate">{child.title || '无标题子章节'}</span>
                              </button>
                            ))}
                            {directChildren.length > 3 && (
                              <span className="px-1 py-0.5 text-[11px] text-ink-subtle">
                                +{directChildren.length - 3} 节
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="font-mono-tabular mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[11px] text-ink-subtle">
                        <span>{totalDescendants} 篇下级章节</span>
                        <span>{formatRelativeTime(node.updatedAt)}更新</span>
                      </div>
                    </div>
                  );
                })}

                {canCreate && !hasActiveCatalogFilter && (
                  <button
                    type="button"
                    onClick={onOpenTemplates || handleCreateRootDoc}
                    disabled={isCreatingRoot}
                    className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface/60 p-4 text-center transition-colors hover:border-accent hover:bg-accent/10 ${
                      displayedCatalogDocs.length % 2 === 0
                        ? 'sm:col-span-2 min-h-[112px] sm:flex-row sm:gap-3.5 sm:px-6'
                        : 'min-h-[164px]'
                    }`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-accent text-accent">
                      <Plus size={16} />
                    </span>
                    <div className={displayedCatalogDocs.length % 2 === 0 ? 'sm:text-left' : ''}>
                      <strong className="block text-[13px] font-semibold text-ink">沉淀新的知识专栏</strong>
                      <span className="text-[11px] text-ink-subtle">
                        {onOpenTemplates ? '选择团队标准模板或空白结构' : '创建空白知识目录页'}
                      </span>
                    </div>
                  </button>
                )}
              </div>

              {displayedCatalogDocs.length === 0 && (
                <Card className="px-5 py-8 text-center text-xs text-ink-muted">
                  {hasActiveCatalogFilter ? '当前筛选条件下暂无匹配的知识页面。' : '当前工作空间没有可浏览的知识页面。'}
                </Card>
              )}
            </section>

            {/* Right Sidebar: Governance Shortcuts, Tag Overview & Recent */}
            <aside className="space-y-4">
              {/* Quick Knowledge Governance & Storage */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">资源与治理中心</h2>
                  <ShieldCheck size={14} className="text-ink-subtle" />
                </div>
                <Card className="divide-y divide-line overflow-hidden">
                  {onOpenTopology && (
                    <button
                      type="button"
                      onClick={onOpenTopology}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-hover"
                    >
                      <span className="flex items-center gap-2.5 font-medium text-ink">
                        <Network size={14} className="text-accent" />
                        <span>空间知识拓扑图谱</span>
                      </span>
                      <ChevronRight size={13} className="text-ink-subtle" />
                    </button>
                  )}
                  {onOpenSettings && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenSettings('storage')}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-hover"
                      >
                        <span className="flex items-center gap-2.5 font-medium text-ink">
                          <HardDrive size={14} className="text-accent" />
                          <span>空间附件与存储配额</span>
                        </span>
                        <span className="font-mono-tabular text-[11px] text-ink-subtle">
                          {isAdminOrOwner ? storageUsed : '浏览资料'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenSettings('members')}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-hover"
                      >
                        <span className="flex items-center gap-2.5 font-medium text-ink">
                          <Users size={14} className="text-ink-muted" />
                          <span>成员与三层权限矩阵</span>
                        </span>
                        <span className="font-mono-tabular text-[11px] text-ink-subtle">
                          {membersCount} 人
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenSettings('audit')}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-hover"
                      >
                        <span className="flex items-center gap-2.5 font-medium text-ink">
                          <ScrollText size={14} className="text-ink-muted" />
                          <span>团队操作审计日志</span>
                        </span>
                        <ChevronRight size={13} className="text-ink-subtle" />
                      </button>
                    </>
                  )}
                  {onOpenTrash && (
                    <button
                      type="button"
                      onClick={onOpenTrash}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-hover"
                    >
                      <span className="flex items-center gap-2.5 font-medium text-ink">
                        <Trash2 size={14} className="text-ink-muted" />
                        <span>知识库回收站</span>
                      </span>
                      <ChevronRight size={13} className="text-ink-subtle" />
                    </button>
                  )}
                </Card>
              </div>

              {/* Knowledge Health & Maintenance Radar */}
              {allDocs.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[15px] font-semibold tracking-tight text-ink">知识库健康度</h2>
                    <Badge
                      variant={healthSummary.lockedCount === 0 ? 'subtle' : 'accent'}
                      className="font-mono-tabular text-[11px]"
                    >
                      定稿率 {healthSummary.lockRatio}%
                    </Badge>
                  </div>
                  <Card className="space-y-3 p-3.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11.5px] text-ink-muted">
                        <span>定稿锁定覆盖（与核验独立）</span>
                        <span className="font-mono-tabular text-ink">
                          {healthSummary.lockedCount} / {healthSummary.totalCount} 篇
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-200"
                          style={{ width: `${healthSummary.lockRatio}%` }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCatalogStatusFilter((prev) => (prev === 'stale' ? 'all' : 'stale'))
                        }
                        className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          catalogStatusFilter === 'stale'
                            ? 'border-amber-500/40 bg-amber-500/10'
                            : 'border-line bg-subtle/40 hover:bg-hover'
                        }`}
                      >
                        <div className="text-[11px] text-ink-muted">超 {STALE_DOC_DAYS} 天未更新</div>
                        <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-ink">
                          {healthSummary.staleDocs.length} 篇
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCatalogStatusFilter((prev) => (prev === 'untagged' ? 'all' : 'untagged'))
                        }
                        className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          catalogStatusFilter === 'untagged'
                            ? 'border-accent-border bg-accent-soft'
                            : 'border-line bg-subtle/40 hover:bg-hover'
                        }`}
                      >
                        <div className="text-[11px] text-ink-muted">未补充标签</div>
                        <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-ink">
                          {healthSummary.untaggedDocs.length} 篇
                        </div>
                      </button>
                    </div>

                    {/* Review queue: due, changed or unmaintained knowledge as reported by the server. */}
                    <div className="border-t border-line pt-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
                          <AlertCircle
                            size={12.5}
                            className={
                              healthSummary.reviewDueDocs.length > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-ink-subtle'
                            }
                          />
                          <span>待复审队列（含已定稿）</span>
                        </span>
                        <Badge
                          variant={healthSummary.reviewDueDocs.length > 0 ? 'wip' : 'neutral'}
                          className="font-mono-tabular text-[10px]"
                        >
                          {healthSummary.reviewDueDocs.length} 篇
                        </Badge>
                      </div>
                      {healthSummary.reviewDueDocs.length > 0 ? (
                        <div className="space-y-1.5">
                          {healthSummary.reviewDueDocs.slice(0, 5).map((doc) => {
                            const review = reviewIndex.reviews.get(doc.id);
                            const byDate = review?.expiresAt ?? doc.reviewAt;
                            const subtitle = describeReviewReason(review?.reason) ??
                              (isDocReviewDue(byDate) ? byDate?.slice(0, 10) : null);
                            return (
                            <button
                              key={doc.id}
                              type="button"
                              onClick={() => onSelectDoc(doc.id)}
                              className="flex w-full items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-amber-500/50"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate font-medium text-ink">
                                  {doc.title || '无标题知识页'}
                                </span>
                                {doc.isLocked && (
                                  <Badge variant="accent" className="shrink-0 gap-0.5 px-1.5 py-0 text-[9.5px]">
                                    <Lock size={9} />
                                    <span>已定稿</span>
                                  </Badge>
                                )}
                              </div>
                              <span className="shrink-0 font-mono-tabular text-[10.5px] text-amber-700 dark:text-amber-300">
                                {subtitle || '待复审'}
                              </span>
                            </button>
                            );
                          })}
                          {healthSummary.reviewDueDocs.length > 5 && (
                            <Button size="sm" variant="ghost" onClick={() => showCatalogStatus('needsReview')}>查看全部待复审</Button>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-ink-subtle">当前未发现待复审页面{!verifiedCoverageComplete && '（核验状态未全部读取）'}</p>
                      )}
                    </div>
                  </Card>
                </div>
              )}

              {/* Team Audit Activity Feed (ADMIN/OWNER) */}
              {isAdminOrOwner && recentActivities.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[15px] font-semibold tracking-tight text-ink">团队协作动态</h2>
                    <Activity size={14} className="text-ink-subtle" />
                  </div>
                  <Card className="divide-y divide-line overflow-hidden">
                    {recentActivities.map((rawLog) => {
                      const entry = formatTeamActivityEntry(rawLog);
                      const docExists = Boolean(
                        entry.docId && allDocs.some((item) => item.id === entry.docId),
                      );
                      return (
                        <div key={entry.id} className="px-3.5 py-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-ink truncate">{entry.actorName}</span>
                            <span className="font-mono-tabular text-[10.5px] text-ink-subtle shrink-0">
                              {formatRelativeTime(entry.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11.5px] text-ink-muted leading-snug">
                            <span>{entry.verb}</span>
                            {entry.targetTitle && (
                              <>
                                {' '}
                                {docExists && entry.docId ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectDoc(entry.docId!)}
                                    className="font-medium text-accent hover:underline"
                                  >
                                    《{entry.targetTitle}》
                                  </button>
                                ) : (
                                  <span className="font-medium text-ink">《{entry.targetTitle}》</span>
                                )}
                              </>
                            )}
                          </p>
                        </div>
                      );
                    })}
                  </Card>
                </div>
              )}

              {/* Recent Updates */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">最近更新动态</h2>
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
                          <span className="flex items-center gap-1">
                            <strong className="truncate text-xs font-medium text-ink">
                              {doc.title || '无标题知识页'}
                            </strong>
                            {doc.isLocked && <Lock size={10.5} className="shrink-0 text-accent" />}
                          </span>
                          <small className="block truncate text-[11px] text-ink-subtle">
                            {breadcrumbSummary(doc.id)} · {formatRelativeTime(doc.updatedAt)}更新
                          </small>
                        </span>
                        <ChevronRight size={13} className="shrink-0 text-ink-subtle group-hover:text-ink" />
                      </button>
                    ))
                  ) : (
                    <div className="px-4 py-8 text-center text-xs text-ink-muted">
                      <BookOpen size={22} className="mx-auto mb-2 text-ink-subtle" strokeWidth={1.3} />
                      <p>当前空间暂无可见的更新</p>
                    </div>
                  )}
                </Card>
              </div>

              {tags.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-line bg-sidebar px-3.5 py-3">
                  <TagIcon size={15} className="mt-0.5 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <strong className="block truncate text-xs font-semibold text-ink">
                      {tags.length} 个团队知识标签
                    </strong>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-ink-subtle">
                      使用左侧边栏标签筛选与 Ctrl+K 全局检索，快速定位规范、指南和项目决策。
                    </p>
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
};
