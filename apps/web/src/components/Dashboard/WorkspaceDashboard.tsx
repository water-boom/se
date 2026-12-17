import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  FilePlus2,
  HardDrive,
  LayoutTemplate,
  Moon,
  Network,
  PanelLeftOpen,
  Plus,
  ScrollText,
  Search,
  Settings,
  Sun,
  Tags,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  UserRole,
  type AuditLogDto,
  type WorkspaceStorageStatsDto,
  type WorkspaceSummary,
  type WorkspaceTemplateDto,
} from '@syncnote/shared';
import type { KbTemplate } from '../../config/kbTemplates';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import type { DiscoveryDirectory } from '../../hooks/useDiscoveryDirectory';
import { apiClient } from '../../services/apiClient';
import { kbStore } from '../../services/knowledgeBaseStore';
import { readDocumentVisits } from '../../services/recentDocumentVisits';
import { useTheme } from '../../stores/themeStore';
import { useKnowledgeReviewIndex } from '../KnowledgeReview/useKnowledgeReviewIndex';
import { workspaceTemplateToKbTemplate } from '../Modals/TemplatePickerModal';
import type { SettingsTab } from '../Settings/SettingsModal';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Kbd,
} from '../ui';
import { PortalKnowledgeIndex } from './PortalKnowledgeIndex';
import { PortalWorkboard } from './PortalWorkboard';
import {
  computeKnowledgeHealth,
  formatTeamActivityEntry,
  STALE_DOC_DAYS,
  type KnowledgeHealthSummary,
} from './dashboardInsights';
import { formatIndexDate } from './portalIndex';
import './portal.css';

export interface WorkspaceDashboardProps {
  directory?: DiscoveryDirectory;
  onCreateRootDoc?: () => void;
  creationUnavailable?: string;
  onSelectDoc: (docId: string) => void;
  onOpenDocDiscussion?: (docId: string) => void;
  onOpenSettings?: (tab?: SettingsTab) => void;
  onOpenSearch?: () => void;
  onOpenTemplates?: () => void;
  onOpenTopology?: () => void;
  onOpenTrash?: () => void;
  onCreateFromTemplate?: (template: KbTemplate) => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

function readWorkspaceIndex() {
  const workspace = kbStore.getActiveWorkspace();
  kbStore.getTree(); // Synchronize live lock state before building the flat index.
  const roster = workspace ? kbStore.getMembers(workspace.id) : [];
  return {
    workspaceId: workspace?.id,
    docs: kbStore.getAllDocs().filter((doc) => doc.workspaceId === workspace?.id),
    tags: [...kbStore.getTags()],
    favorites: kbStore.getFavorites().map(({ id }) => id),
    members: roster.length,
    memberNames: new Map(roster.map(({ userId, username }) => [userId, username])),
    online: kbStore.isOnline(),
  };
}

const EMPTY_INDEX: ReturnType<typeof readWorkspaceIndex> = {
  workspaceId: undefined,
  docs: [],
  tags: [],
  favorites: [],
  members: 0,
  memberNames: new Map<string, string>(),
  online: false,
};

type AdminState =
  | { status: 'idle' | 'loading' }
  | {
      status: 'ready';
      storage: WorkspaceStorageStatsDto | null;
      activities: AuditLogDto[] | null;
    };

function WorkspaceReference({
  workspace,
  health,
  online,
  members,
  visibleDocIds,
  onSelectDoc,
  onOpenSettings,
}: {
  workspace: WorkspaceSummary;
  health: KnowledgeHealthSummary;
  online: boolean;
  members: number;
  visibleDocIds: ReadonlySet<string>;
  onSelectDoc: WorkspaceDashboardProps['onSelectDoc'];
  onOpenSettings?: WorkspaceDashboardProps['onOpenSettings'];
}) {
  const manager = workspace.role === UserRole.OWNER || workspace.role === UserRole.ADMIN;
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AdminState>({ status: 'idle' });
  useEffect(() => {
    if (!expanded || !manager || !online) return;
    let current = true;
    setState({ status: 'loading' });
    void Promise.allSettled([
      apiClient.getWorkspaceStorageStats(workspace.id),
      apiClient.getAuditLogs(workspace.id, { limit: 6 }),
    ]).then(([storage, activities]) => {
      if (!current) return;
      setState({
        status: 'ready',
        storage: storage.status === 'fulfilled' ? storage.value : null,
        activities: activities.status === 'fulfilled' ? activities.value : null,
      });
    });
    return () => {
      current = false;
    };
  }, [expanded, manager, online, workspace.id, attempt]);

  const unavailable =
    manager && (!online || (state.status === 'ready' && (!state.storage || !state.activities)));

  return (
    <details className="nt-portal-reference" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>
        <span className="flex min-w-0 items-center gap-2">
          <Activity size={15} className="shrink-0 text-ink-muted" aria-hidden="true" />
          <span>知识库健康度</span>
        </span>
        <ChevronDown size={15} aria-hidden="true" className="nt-portal-reference-chevron" />
      </summary>
      <div className="nt-portal-reference-body">
        <dl className="nt-portal-reference-facts">
          <div>
            <dt>已定稿</dt>
            <dd>
              {health.lockedCount} / {health.totalCount} 篇
            </dd>
          </div>
          <div>
            <dt>超 {STALE_DOC_DAYS} 天未更新</dt>
            <dd>{health.staleDocs.length} 篇</dd>
          </div>
          <div>
            <dt>未归类标签</dt>
            <dd>{health.untaggedDocs.length} 篇</dd>
          </div>
          {members > 0 && (
            <div>
              <dt>空间成员</dt>
              <dd>{members} 人</dd>
            </div>
          )}
          {manager && online && state.status === 'ready' && state.storage && (
            <div>
              <dt>文件已用空间</dt>
              <dd>
                {(state.storage.totalBytes / (1024 * 1024)).toFixed(1)} MB ·{' '}
                {state.storage.usedPercentage.toFixed(1)}%
              </dd>
            </div>
          )}
        </dl>
        {onOpenSettings && (
          <div className="noter-print-hide mt-2 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => onOpenSettings('storage')}>
              <HardDrive size={14} aria-hidden="true" /> {manager ? '空间附件与存储配额' : '浏览资料'}
            </Button>
            {manager && (
              <Button variant="ghost" onClick={() => onOpenSettings('audit')}>
                <ScrollText size={14} aria-hidden="true" /> 查看完整审计
              </Button>
            )}
          </div>
        )}
        {manager && online && state.status === 'loading' && (
          <p role="status" className="mt-3 text-xs text-ink-muted">
            正在读取空间资源与协作动态…
          </p>
        )}
        {unavailable && (
          <div role="status" className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span>{online ? '部分空间资源暂不可读取。' : '离线时无法读取协作动态与空间配额。'}</span>
            {online && (
              <Button variant="ghost" size="sm" onClick={() => setAttempt((value) => value + 1)}>
                重试
              </Button>
            )}
          </div>
        )}
        {manager && online && state.status === 'ready' && state.activities && (
          <section aria-label="团队协作动态" className="nt-portal-activity">
            <h3>团队协作动态</h3>
            {state.activities.length ? (
              <ul>
                {state.activities.map((entry) => {
                  const item = formatTeamActivityEntry(entry);
                  const accessibleId = item.docId && visibleDocIds.has(item.docId) ? item.docId : null;
                  const targetTitle = !item.docId || accessibleId ? item.targetTitle : '';
                  return (
                    <li key={item.id}>
                      <span className="min-w-0">
                        <strong>{item.actorName}</strong> {item.verb}
                        {targetTitle ? ' ' : ''}
                        {targetTitle &&
                          (accessibleId ? (
                            <button
                              type="button"
                              onClick={() => onSelectDoc(accessibleId)}
                              className="nt-portal-text-link"
                            >
                              {targetTitle}
                            </button>
                          ) : (
                            <span>{targetTitle}</span>
                          ))}
                      </span>
                      <time dateTime={item.createdAt}>{formatIndexDate(item.createdAt)}</time>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-ink-muted">还没有可见的团队操作记录。</p>
            )}
          </section>
        )}
      </div>
    </details>
  );
}

function WorkspacePortal({
  workspace,
  directory,
  onSelectDoc,
  onOpenDocDiscussion,
  onCreateRootDoc,
  creationUnavailable,
  onOpenSettings,
  onOpenSearch,
  onOpenTemplates,
  onOpenTopology,
  onOpenTrash,
  onCreateFromTemplate,
  onToggleSidebar,
  isSidebarOpen = true,
}: WorkspaceDashboardProps & { workspace: WorkspaceSummary | null }) {
  const workspaceId = workspace?.id;
  const userId = apiClient.getCurrentUser()?.id;
  const { resolved: theme, toggle: toggleTheme } = useTheme();
  const [snapshot, setSnapshot] = useState(readWorkspaceIndex);
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<WorkspaceTemplateDto[]>([]);
  const local = snapshot.workspaceId === workspaceId ? snapshot : EMPTY_INDEX;
  const { favorites, members, memberNames, online } = local;
  const directoryStatus = !directory || directory.status === 'local'
    ? 'local'
    : directory.workspaceId === workspaceId ? directory.status : 'checking';
  const canShowDirectory = directoryStatus === 'local' || directoryStatus === 'ready';
  const confirmed = directoryStatus === 'ready' && directory?.status === 'ready' ? directory : null;
  const docs = confirmed?.docs ?? (canShowDirectory ? local.docs : EMPTY_INDEX.docs);
  const tags = confirmed?.tags ?? (canShowDirectory ? local.tags : EMPTY_INDEX.tags);
  const docIds = useMemo(() => new Set(docs.map((doc) => doc.id)), [docs]);
  const reviewIndex = useKnowledgeReviewIndex(docs, online, workspaceId);
  const showsTemplates = Boolean(onOpenTemplates);
  const health = useMemo(
    () => computeKnowledgeHealth(docs, STALE_DOC_DAYS, Date.now(), reviewIndex.reviews),
    [docs, reviewIndex.reviews],
  );
  const canCreate = Boolean(workspace && workspace.role !== UserRole.VIEWER);
  const canAdmin = workspace?.role === UserRole.OWNER || workspace?.role === UserRole.ADMIN;

  useEffect(() => {
    const sync = () => setSnapshot(readWorkspaceIndex());
    const unsubscribe = kbStore.subscribe(sync);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      unsubscribe();
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  useEffect(() => {
    setTemplates([]);
    if (!workspaceId || !online || !canCreate || !showsTemplates) return;
    let current = true;
    void apiClient
      .listWorkspaceTemplates(workspaceId)
      .then((list) => {
        if (current && Array.isArray(list))
          setTemplates(list.filter((item) => item.workspaceId === workspaceId));
      })
      .catch(() => {}); // The full template picker surfaces list failures and retry.
    return () => {
      current = false;
    };
  }, [workspaceId, online, canCreate, showsTemplates]);

  const visibleTemplates = online && canCreate && !creationUnavailable ? templates : [];
  const showAside = canShowDirectory && visibleTemplates.length > 0;

  const create = async (template?: KbTemplate) => {
    if (!canCreate || creating || creationUnavailable) return;
    if (template && onCreateFromTemplate) {
      onCreateFromTemplate(template);
      return;
    }
    if (!template && onCreateRootDoc) {
      onCreateRootDoc();
      return;
    }
    setCreating(true);
    try {
      const doc = await kbStore.createDoc(
        null,
        template?.defaultTitle || '未命名知识页',
        false,
        template
          ? {
              initialAst: template.initialAst,
              icon: template.icon,
              contentMd: template.contentMd,
            }
          : undefined,
      );
      if (kbStore.getActiveWorkspace()?.id === workspaceId) onSelectDoc(doc.id);
    } catch (error) {
      toast.error(`新建知识页失败：${formatApiErrorMessage(error, '请稍后重试')}`);
    } finally {
      setCreating(false);
    }
  };

  const toggleFavorite = async (id: string) => {
    try {
      await kbStore.toggleFavorite(id);
    } catch (error) {
      toast.error(`更新收藏失败：${formatApiErrorMessage(error, '请稍后重试')}`);
    }
  };

  const openCreate = onOpenTemplates ?? (() => void create());
  const hasTools = Boolean(workspace && (onOpenSettings || (canCreate && onOpenTrash)));

  return (
    <div className="nt-portal flex h-full min-h-0 min-w-0 flex-1 flex-col bg-canvas text-ink">
      <header className="nt-portal-topbar noter-print-hide">
        <div className="flex min-w-0 items-center gap-2.5">
          {!isSidebarOpen && onToggleSidebar && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={onToggleSidebar}
              aria-expanded={false}
              aria-controls="noter-left-sidebar"
              aria-label="展开侧边栏"
              title="展开侧边栏"
            >
              <PanelLeftOpen size={16} aria-hidden="true" />
            </Button>
          )}
          <BookOpen size={15} className="hidden shrink-0 text-accent min-[370px]:block" aria-hidden="true" />
          <span className="truncate font-medium">知识库首页</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {workspace && onOpenTopology && (
            <Button
              variant="ghost"
              onClick={onOpenTopology}
              aria-label="知识图谱"
              title="打开当前空间的知识图谱"
              className="h-8 px-2 text-[13px]"
            >
              <Network size={15} aria-hidden="true" />
              <span className="hidden sm:inline">知识图谱</span>
            </Button>
          )}
          {hasTools && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-8 px-2 text-[13px]"
                  aria-label="空间工具"
                  title="空间工具"
                >
                  <Settings size={15} aria-hidden="true" />
                  <span className="hidden sm:inline">空间工具</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {onOpenSettings && (
                  <>
                    <DropdownMenuItem onSelect={() => onOpenSettings('storage')}>
                      <HardDrive size={14} />
                      空间文件资料库
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onOpenSettings('members')}>
                      <Users size={14} />
                      成员与权限
                    </DropdownMenuItem>
                    {canCreate && (
                      <DropdownMenuItem onSelect={() => onOpenSettings('tags')}>
                        <Tags size={14} />
                        标签管理
                      </DropdownMenuItem>
                    )}
                    {canAdmin && (
                      <DropdownMenuItem onSelect={() => onOpenSettings('audit')}>
                        <ScrollText size={14} />
                        团队操作审计
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => onOpenSettings('general')}>
                      <Settings size={14} />
                      空间设置
                    </DropdownMenuItem>
                  </>
                )}
                {canCreate && onOpenTrash && (
                  <DropdownMenuItem onSelect={onOpenTrash}>
                    <Trash2 size={14} />
                    回收站
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={toggleTheme}
            aria-label="切换浅色或深色模式"
            title={theme === 'dark' ? '切换浅色' : '切换深色'}
          >
            {theme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          </Button>
        </div>
      </header>

      <div className="nt-portal-scroll">
        <div className="nt-portal-shell">
          <div className="nt-portal-heading">
            <div className="min-w-0">
              <h1>{workspace?.name || '工作空间'}</h1>
              <p>
                {workspace?.role === UserRole.VIEWER
                  ? '你在此空间拥有阅读权限，可检索和查阅可见文档。'
                  : '查找、核对和复用团队的文档与决策。'}
              </p>
            </div>
          </div>

          <div className="nt-portal-actions noter-print-hide">
            {onOpenSearch && (
              <button
                type="button"
                className="nt-portal-search"
                aria-label="全局检索知识库"
                onClick={onOpenSearch}
              >
                <Search size={17} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="nt-portal-search-label">
                  <strong>全局检索知识库</strong>
                  <span>在可访问的空间内搜索标题和正文</span>
                </span>
                <Kbd className="ml-auto hidden shrink-0 sm:inline-flex" aria-hidden="true">
                  Ctrl / ⌘ K
                </Kbd>
              </button>
            )}
            {canCreate &&
              (onOpenTemplates ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="accent"
                      className="nt-portal-create"
                      disabled={creating || Boolean(creationUnavailable)}
                      aria-label="新建页面"
                    >
                      <Plus size={16} aria-hidden="true" /> 新建页面{' '}
                      <ChevronDown size={13} aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[204px]">
                    <DropdownMenuItem disabled={Boolean(creationUnavailable)} onSelect={() => void create()}>
                      <FilePlus2 size={15} aria-hidden="true" /> 新建空白知识页
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={Boolean(creationUnavailable)} aria-label="按模板创建页面" onSelect={onOpenTemplates}>
                      <LayoutTemplate size={15} aria-hidden="true" />
                      <span className="grid">
                        <span>按模板创建页面</span>
                        <span className="text-xs text-ink-muted">含本地 Markdown 导入</span>
                      </span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Button
                  variant="accent"
                  className="nt-portal-create"
                  onClick={openCreate}
                  disabled={creating || Boolean(creationUnavailable)}
                >
                  <Plus size={16} aria-hidden="true" /> {creating ? '正在创建…' : '新建空白知识页'}
                </Button>
              ))}
          </div>

          {canCreate && creationUnavailable && (
            <p role="status" className="mt-1 text-xs text-ink-muted">{creationUnavailable}</p>
          )}

          <div
            className={showAside ? 'nt-portal-content nt-portal-content--with-aside' : 'nt-portal-content'}
          >
            <div className="min-w-0">
              {canShowDirectory ? (
                <>
                  {workspaceId && (
                    <PortalWorkboard
                      workspaceId={workspaceId}
                      docs={docs}
                      visits={userId ? readDocumentVisits({ userId, workspaceId }) : []}
                      favorites={favorites}
                      reviewDue={health.reviewDueDocs}
                      reviews={reviewIndex.reviews}
                      onSelectDoc={onSelectDoc}
                    />
                  )}
                  <PortalKnowledgeIndex
                    compact
                    docs={docs}
                    workspaceId={workspaceId}
                    workspaceRole={workspace?.role}
                    userId={userId}
                    memberNames={memberNames}
                    tags={tags}
                    favorites={favorites}
                    health={health}
                    online={online}
                    reviewIndex={reviewIndex}
                    onSelectDoc={onSelectDoc}
                    onOpenDocDiscussion={onOpenDocDiscussion}
                    onToggleFavorite={toggleFavorite}
                    onOpenSearch={onOpenSearch}
                    onCreate={canCreate ? openCreate : undefined}
                  />
                  {workspace && (
                    <WorkspaceReference
                      workspace={workspace}
                      health={health}
                      online={online}
                      members={members}
                      visibleDocIds={docIds}
                      onOpenSettings={onOpenSettings}
                      onSelectDoc={onSelectDoc}
                    />
                  )}
                </>
              ) : (
                <div className="nt-portal-review-notice" role={directoryStatus === 'unavailable' ? 'alert' : 'status'}>
                  <span>
                    {directoryStatus === 'offline'
                      ? '网络已断开，恢复连接后重新核对可访问的目录。'
                      : directoryStatus === 'unavailable'
                        ? '暂无法确认可访问的目录。'
                        : '正在核对可访问的目录…'}
                  </span>
                  {directoryStatus === 'unavailable' && directory && (
                    <Button variant="outline" size="sm" onClick={directory.retry}>重试目录</Button>
                  )}
                </div>
              )}
            </div>

            {showAside && (
              <aside className="nt-portal-aside noter-print-hide" aria-label="空间便捷入口">
                {visibleTemplates.length > 0 && (
                  <section className="nt-portal-aside-block" aria-label="团队标准模板">
                    <h2>
                      <LayoutTemplate size={14} aria-hidden="true" /> 团队标准模板
                    </h2>
                    <ul>
                      {visibleTemplates.slice(0, 2).map((template) => (
                        <li key={template.id}>
                          <button
                            type="button"
                            className="nt-portal-aside-item"
                            disabled={creating}
                            onClick={() => void create(workspaceTemplateToKbTemplate(template))}
                            title={`从模板新建：${template.title}`}
                          >
                            <span className="min-w-0">
                              <strong>{template.title}</strong>
                              <span>{template.category || '团队模板'}</span>
                            </span>
                            <Plus size={14} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <Button
                      variant="ghost"
                      className="justify-start px-0 text-accent"
                      onClick={onOpenTemplates}
                    >
                      浏览全部模板 <ArrowUpRight size={13} aria-hidden="true" />
                    </Button>
                  </section>
                )}
              </aside>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function WorkspaceDashboard(props: WorkspaceDashboardProps) {
  const workspace = kbStore.getActiveWorkspace();
  const scopeKey = JSON.stringify([workspace?.id, workspace?.role, apiClient.getCurrentUser()?.id]);
  return <WorkspacePortal key={scopeKey} workspace={workspace} {...props} />;
}
