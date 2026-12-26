import React, { useState, useEffect, useMemo, useRef } from "react";
import { Command } from "cmdk";
import {
  Search,
  ArrowRight,
  X,
  LayoutDashboard,
  LayoutTemplate,
  Network,
  Sun,
  Moon,
  Plus,
  Settings,
  Lock,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import {
  UserRole,
  type SearchQueryDto,
  type SearchResultItem,
  type SearchSortOrder,
} from "@syncnote/shared";
import {
  kbStore,
  ExtendedDocNode,
  TagItem,
} from "../../services/knowledgeBaseStore";
import { apiClient } from "../../services/apiClient";
import type { DiscoveryDirectory } from "../../hooks/useDiscoveryDirectory";
import { projectDocumentVisits, readDocumentVisits } from "../../services/recentDocumentVisits";
import { KnowledgeReviewBadge } from "../KnowledgeReview/KnowledgeReviewBadge";
import { resolveKnowledgeReviewStatus } from "../KnowledgeReview/knowledgeReviewStatus";
import { useKnowledgeReviewIndex } from "../KnowledgeReview/useKnowledgeReviewIndex";
import { DocEmblemIcon } from "../Editor/emblems";
import { useTheme } from "../../stores/themeStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Badge,
  Button,
  Kbd,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  DateTimeField,
} from "../ui";
import { formatApiErrorMessage } from "../../lib/errorMessage";
import {
  matchesLocalSearchFilters,
  resolveSearchDateWindow,
  type SearchUpdatedRange,
} from "./searchFilters";
import {
  emptySearchFilters,
  restoreSearchDraft,
  type SearchDraft,
  type SearchResultIntent,
  type SearchScope,
} from "./searchSession";

export type { SearchScope } from "./searchSession";

export {
  resolveUpdatedAfterIso,
  type SearchUpdatedRange,
} from "./searchFilters";

const MARKED_SHORT_IDENTIFIER =
  /(<em>[A-Z0-9]{1,8}<\/em>(?:[-._/](?:<em>[A-Z0-9]{1,8}<\/em>|[A-Z0-9]{1,8})){1,3}|<em>[A-Z0-9]{1,8}(?:[-._/][A-Z0-9]{1,8}){1,3}<\/em>)/gi;

function renderMarkParts(text: string) {
  return text.split(/(<em>.*?<\/em>)/gi).map((part, i) =>
    /^<em>/i.test(part) ? (
      <mark key={i} className="rounded-sm bg-[var(--nt-mark-bg)] px-px text-ink">
        {part.slice(4, -5)}
      </mark>
    ) : part,
  );
}

export function HighlightedSnippet({ text }: { text: string }) {
  return (
    <>
      {text.split(MARKED_SHORT_IDENTIFIER).map((part, index) => {
        const shortIdentifier = index % 2 === 1 && part.replace(/<\/?em>/gi, "").length <= 20;
        return shortIdentifier ? (
          <span key={index} className="whitespace-nowrap">{renderMarkParts(part)}</span>
        ) : <React.Fragment key={index}>{renderMarkParts(part)}</React.Fragment>;
      })}
    </>
  );
}

export interface SearchModalResult {
  doc: ExtendedDocNode;
  matchedSnippet: string;
  bodyExcerpt?: string;
  workspaceName?: string;
}

export async function executeMultiFilterSearch(params: {
  scope: SearchScope;
  workspaceId?: string;
  query: string;
  onlyLocked: boolean;
  selectedTagId: string;
  updatedRange: SearchUpdatedRange;
  authorId?: string;
  startDate?: string;
  endDate?: string;
  sort?: SearchSortOrder;
  nowMs?: number;
}): Promise<SearchResultItem[]> {
  const trimmed = params.query.trim();
  const { updatedAfter, updatedBefore, error } = resolveSearchDateWindow(
    params.updatedRange,
    params.startDate,
    params.endDate,
    params.nowMs,
  );
  if (error) throw new Error(error);
  const queryDto: SearchQueryDto = {
    ...(trimmed ? { q: trimmed } : {}),
    ...(params.onlyLocked ? { isLocked: true } : {}),
    ...(params.scope === "workspace" && params.selectedTagId
      ? { tagId: params.selectedTagId }
      : {}),
    ...(params.authorId ? { createdBy: params.authorId } : {}),
    ...(updatedAfter ? { updatedAfter } : {}),
    ...(updatedBefore ? { updatedBefore } : {}),
    ...(params.sort && params.sort !== "relevance" ? { sort: params.sort } : {}),
    limit: 30,
  };

  if (params.scope === "all") {
    return apiClient.searchAllWorkspaces(queryDto);
  }
  if (!params.workspaceId) return [];
  return apiClient.search(params.workspaceId, queryDto);
}

/** Strip raw Markdown syntax, attachment URIs, and table rules from search snippets while keeping highlight tags. */
export function sanitizeSearchSnippet(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?/g, ' ')
    .replace(/\|+/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^[#>\s]+/gm, '')
    .replace(/[`*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function mapBackendSearchItems(
  items: SearchResultItem[],
  activeWorkspaceId?: string,
  workspaceNameMap?: Map<string, string>,
): SearchModalResult[] {
  return items.map((item) => {
    const resolvedWsId = item.workspaceId || activeWorkspaceId || "";
    const isCurrentWs =
      !item.workspaceId || item.workspaceId === activeWorkspaceId;
    const foundLocal = isCurrentWs ? kbStore.findDoc(item.docId) : undefined;
    const rawSnippet = item.highlightedContent || item.highlightedTitle || "";
    const doc: ExtendedDocNode = foundLocal
      ? {
          ...foundLocal,
          title: item.title || foundLocal.title,
          isLocked: item.isLocked ?? foundLocal.isLocked,
          reviewAt:
            item.reviewAt !== undefined ? item.reviewAt : foundLocal.reviewAt,
          tags: item.tagIds ?? foundLocal.tags,
          updatedAt: item.updatedAt || foundLocal.updatedAt,
          createdBy: item.createdBy ?? foundLocal.createdBy,
          workspaceId: resolvedWsId || foundLocal.workspaceId,
        }
      : ({
          id: item.docId,
          title: item.title,
          treePath: item.treePath || "",
          workspaceId: resolvedWsId,
          rank: "",
          parentId: null,
          isRestricted: false,
          isLocked: Boolean(item.isLocked),
          lockedBy: null,
          reviewAt: item.reviewAt ?? null,
          tags: item.tagIds || [],
          createdBy: item.createdBy,
          createdAt: "",
          updatedAt: item.updatedAt || "",
        } as ExtendedDocNode);

    return {
      doc,
      matchedSnippet: rawSnippet !== item.title ? rawSnippet : "",
      bodyExcerpt: item.highlightedContent || undefined,
      workspaceName: item.workspaceName || workspaceNameMap?.get(resolvedWsId),
    };
  });
}

export function resolveSearchResultNavigation(
  doc: Pick<ExtendedDocNode, "id" | "workspaceId">,
  activeWorkspaceId: string | undefined,
  onSelectDoc: (docId: string) => void,
  onSelectCrossWorkspaceDoc?: (workspaceId: string, docId: string) => void,
): void {
  if (
    doc.workspaceId &&
    doc.workspaceId !== activeWorkspaceId &&
    onSelectCrossWorkspaceDoc
  ) {
    onSelectCrossWorkspaceDoc(doc.workspaceId, doc.id);
    return;
  }
  onSelectDoc(doc.id);
}

export interface SearchModalProps {
  directory?: DiscoveryDirectory;
  isOpen: boolean;
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onSelectCrossWorkspaceDoc?: (workspaceId: string, docId: string) => void;
  onOpenSearchResult?: (intent: SearchResultIntent) => void;
  onNavigateHome?: () => void;
  onCreateDoc?: () => void;
  onOpenTemplates?: () => void;
  onOpenTopology?: () => void;
  onOpenSettings?: () => void;
}

export const SearchModal: React.FC<SearchModalProps> = (props) => {
  const isDemo = kbStore.getIsDemoMode();
  const signedIn = Boolean(apiClient.getToken() && !isDemo);
  const accountId = signedIn ? apiClient.getCurrentUser()?.id : undefined;
  return (
    <SearchSession
      key={accountId ?? (signedIn ? "account-pending" : "signed-out")}
      {...props}
      isDemo={isDemo}
      signedIn={signedIn}
      canRemember={Boolean(accountId)}
    />
  );
};

type SearchSessionProps = SearchModalProps & {
  isDemo: boolean;
  signedIn: boolean;
  canRemember: boolean;
};

const SearchSession: React.FC<SearchSessionProps> = (props) => {
  const draftRef = useRef<SearchDraft | null>(null);
  return (
    <Dialog
      open={props.isOpen}
      onOpenChange={(open) => !open && props.onClose()}
    >
      {props.isOpen && (
        <SearchContent
          {...props}
          previousDraft={props.canRemember ? draftRef.current : null}
          remember={(draft) => {
            if (props.canRemember) draftRef.current = draft;
          }}
        />
      )}
    </Dialog>
  );
};

const SearchContent: React.FC<
  SearchSessionProps & {
    previousDraft: SearchDraft | null;
    remember: (draft: SearchDraft) => void;
  }
> = ({
  directory,
  onClose,
  onSelectDoc,
  onSelectCrossWorkspaceDoc,
  onOpenSearchResult,
  onNavigateHome,
  onCreateDoc,
  onOpenTemplates,
  onOpenTopology,
  onOpenSettings,
  isDemo,
  signedIn,
  previousDraft,
  remember,
}) => {
  const activeWorkspace = kbStore.getActiveWorkspace();
  const activeWorkspaceId = activeWorkspace?.id;
  const [form, setForm] = useState(() =>
    restoreSearchDraft(previousDraft, activeWorkspaceId, signedIn),
  );
  const [resumed, setResumed] = useState(Boolean(form.query.trim()));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersRegionId = React.useId();
  const scopeHintId = React.useId();
  const [composing, setComposing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    key: string;
    items?: SearchModalResult[];
    failure?: string;
  }>();
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const {
    query,
    scope,
    updatedRange,
    onlyLocked,
    selectedTagId,
    authorId,
    startDate,
    endDate,
    sort,
  } = form;
  const { resolved, toggle: toggleTheme } = useTheme();
  const canCreate = Boolean(
    activeWorkspace && activeWorkspace.role !== UserRole.VIEWER,
  );
  const workspaceTags = kbStore.getTags();

  useEffect(() => {
    remember({ ...form, workspaceId: activeWorkspaceId });
  }, [form, activeWorkspaceId, remember]);

  const patchForm = (patch: Partial<SearchDraft>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    // A changed input can normalize to the same query (e.g. a trailing space).
    // A revision invalidates old output without waiting for a different normalized key.
    setAttempt((value) => value + 1);
  };
  const setQuery = (value: string) => {
    setResumed(false);
    patchForm({ query: value });
  };
  const clearFilters = () => patchForm(emptySearchFilters);
  const changeScope = (value: SearchScope) => {
    if (value === scope) return;
    patchForm({
      scope: value,
      selectedTagId: "",
      ...(value === "workspace" &&
      authorId &&
      authorId !== apiClient.getCurrentUser()?.id &&
      !kbStore
        .getMembers(activeWorkspaceId)
        .some((member) => member.userId === authorId)
        ? { authorId: "" }
        : {}),
    });
  };

  const trimmed = query.trim();
  const searchDate = useMemo(
    () => Date.now(),
    [trimmed, scope, updatedRange, startDate, endDate, attempt],
  );
  const dateWindow = resolveSearchDateWindow(
    updatedRange,
    startDate,
    endDate,
    searchDate,
  );
  const workspaceTagId = scope === "workspace" ? selectedTagId : "";
  const hasActiveFilter = Boolean(
    onlyLocked ||
    workspaceTagId ||
    authorId ||
    dateWindow.updatedAfter ||
    dateWindow.updatedBefore ||
    dateWindow.error ||
    (sort && sort !== "relevance"),
  );
  const searchActive = Boolean(trimmed || hasActiveFilter);
  const canRequest =
    signedIn && (scope === "all" || Boolean(activeWorkspaceId));
  const requestKey = JSON.stringify([
    activeWorkspaceId,
    scope,
    trimmed,
    onlyLocked,
    workspaceTagId,
    authorId,
    dateWindow.updatedAfter,
    dateWindow.updatedBefore,
    sort,
    attempt,
  ]);
  const matchingResponse = response?.key === requestKey ? response : undefined;
  const searching =
    canRequest &&
    searchActive &&
    !composing &&
    !dateWindow.error &&
    !matchingResponse;
  const failure =
    canRequest && searchActive && !composing && !dateWindow.error
      ? matchingResponse?.failure
      : undefined;

  useEffect(() => {
    if (!canRequest || !searchActive || dateWindow.error || composing) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const workspaceNameMap = new Map(
        kbStore.getWorkspaces().map((ws) => [ws.id, ws.name]),
      );
      void executeMultiFilterSearch({
        scope,
        workspaceId: activeWorkspaceId,
        query: trimmed,
        onlyLocked,
        selectedTagId: workspaceTagId,
        updatedRange,
        authorId,
        startDate,
        endDate,
        sort,
        nowMs: searchDate,
      })
        .then((items) => {
          if (!cancelled)
            setResponse({
              key: requestKey,
              items: mapBackendSearchItems(
                items,
                activeWorkspaceId,
                workspaceNameMap,
              ),
            });
        })
        .catch((error: unknown) => {
          if (!cancelled)
            setResponse({
              key: requestKey,
              failure: formatApiErrorMessage(error, "无法完成全文检索"),
            });
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    composing,
    canRequest,
    searchActive,
    dateWindow.error,
    requestKey,
    scope,
    activeWorkspaceId,
    trimmed,
    onlyLocked,
    workspaceTagId,
    updatedRange,
    authorId,
    startDate,
    endDate,
    searchDate,
  ]);

  // Never treat a failed authorized query as permission to show an older cache.
  const useLocalFallback = isDemo && !signedIn;
  const results = useMemo<SearchModalResult[]>(() => {
    if (!searchActive || dateWindow.error || composing) return [];
    if (!useLocalFallback) return matchingResponse?.items ?? [];
    const criteria = {
      isLocked: onlyLocked ? true : undefined,
      tagId: workspaceTagId,
      createdBy: authorId,
      updatedAfter: dateWindow.updatedAfter,
      updatedBefore: dateWindow.updatedBefore,
    };
    const matches = (doc: ExtendedDocNode) =>
      matchesLocalSearchFilters(doc, criteria);
    const localItems = trimmed
      ? kbStore.search(trimmed).filter(({ doc }) => matches(doc))
      : kbStore
          .getAllDocs()
          .filter(matches)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
          .map((doc) => ({ doc, matchedSnippet: "" }));
    return localItems
      .slice(0, 30)
      .map((item) => ({ ...item, workspaceName: activeWorkspace?.name }));
  }, [
    composing,
    searchActive,
    useLocalFallback,
    matchingResponse?.items,
    dateWindow.error,
    dateWindow.updatedAfter,
    dateWindow.updatedBefore,
    onlyLocked,
    workspaceTagId,
    authorId,
    trimmed,
    activeWorkspace?.name,
  ]);

  const tagMap = useMemo(
    () => new Map(workspaceTags.map((tag) => [tag.id, tag])),
    [workspaceTags],
  );
  const authorOptions = new Map<string, string>();
  if (scope === "all") {
    for (const ws of kbStore.getWorkspaces()) {
      for (const member of kbStore.getMembers(ws.id))
        authorOptions.set(member.userId, member.username);
    }
  } else {
    for (const member of kbStore.getMembers(activeWorkspaceId))
      authorOptions.set(member.userId, member.username);
  }
  const me = apiClient.getCurrentUser();
  if (me) authorOptions.set(me.id, `${me.username}（我）`);

  const canSuggest = !searchActive && (signedIn || isDemo);
  const currentDocs = !canSuggest || !activeWorkspaceId
    ? []
    : directory?.status === 'ready' && directory.workspaceId === activeWorkspaceId
      ? directory.docs
      : (!directory || directory.status === 'local') && kbStore.hasLoadedActiveWorkspaceTree()
        ? kbStore.getAllDocs().filter((doc) => doc.workspaceId === activeWorkspaceId)
        : [];
  const recentVisits = signedIn && me && activeWorkspaceId && currentDocs.length > 0
    ? projectDocumentVisits(
        readDocumentVisits({ userId: me.id, workspaceId: activeWorkspaceId }),
        currentDocs,
        activeWorkspaceId,
      )
    : [];
  const recentDocs = recentVisits.length > 0
    ? recentVisits.slice(0, 3).map(({ doc }) => doc)
    : currentDocs
        .filter((doc) => Number.isFinite(Date.parse(doc.updatedAt)))
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
        .slice(0, 3);
  const reviewDocs = searchActive ? results.map(({ doc }) => doc) : recentDocs;
  const reviewIndex = useKnowledgeReviewIndex(
    reviewDocs,
    signedIn && !failure && (!searchActive || !useLocalFallback),
    `${activeWorkspaceId ?? ""}:${scope}`,
  );

  const stopCommandKeys = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" || event.key.startsWith("Arrow"))
      event.stopPropagation();
  };

  const handleSelectResult = ({ doc, bodyExcerpt }: SearchModalResult) => {
    if (onOpenSearchResult && trimmed) {
      onOpenSearchResult({
        docId: doc.id,
        workspaceId: doc.workspaceId || activeWorkspaceId,
        query: trimmed,
        bodyExcerpt,
      });
    } else {
      resolveSearchResultNavigation(
        doc,
        activeWorkspaceId,
        onSelectDoc,
        onSelectCrossWorkspaceDoc,
      );
    }
    onClose();
  };

  const getAncestorPathLabel = (docId: string) => {
    const trail = kbStore.getBreadcrumbTrail(docId);
    if (trail.length <= 1) return "空间根目录";
    return trail
      .slice(0, -1)
      .map((item) => item.title || "未命名知识页")
      .join(" › ");
  };

  const renderDocMetaPills = (doc: ExtendedDocNode, workspaceName?: string) => {
    const isCurrentWorkspaceDoc =
      !doc.workspaceId || doc.workspaceId === activeWorkspaceId;
    const resolvedTags = isCurrentWorkspaceDoc
      ? (doc.tags || [])
          .map((tid) => tagMap.get(tid))
          .filter((t): t is TagItem => Boolean(t))
      : [];

    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
        {scope === "all" && workspaceName && (
          <span
            className="max-w-full truncate font-medium text-ink"
            title={workspaceName}
          >
            {workspaceName}
          </span>
        )}
        {isCurrentWorkspaceDoc && (
          <span
            className="max-w-[min(220px,100%)] truncate"
            title={getAncestorPathLabel(doc.id)}
          >
            {getAncestorPathLabel(doc.id)}
          </span>
        )}
        {doc.isLocked && (
          <Badge variant="neutral" className="gap-1 px-1.5 py-0 text-[10.5px]">
            <Lock size={10} aria-hidden="true" />
            <span>定稿只读</span>
          </Badge>
        )}
        <KnowledgeReviewBadge
          status={resolveKnowledgeReviewStatus(
            reviewIndex.reviews.get(doc.id),
            doc.reviewAt,
          )}
        />
        {doc.createdBy && authorOptions.has(doc.createdBy) && (
          <span className="max-w-[min(14rem,100%)] truncate">
            作者：{authorOptions.get(doc.createdBy)}
          </span>
        )}
        {doc.isRestricted && (
          <Badge variant="neutral" className="gap-0.5 px-1.5 py-0 text-[9.5px]">
            <ShieldAlert size={9} />
            <span>受限</span>
          </Badge>
        )}
        {resolvedTags.slice(0, 2).map((tag) => (
          <span
            key={tag.id}
            className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0 text-[10px] text-ink-muted"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: tag.color }}
            />
            <span>{tag.name}</span>
          </span>
        ))}
      </div>
    );
  };

  return (
    <DialogContent
      className="flex max-sm:h-dvh max-sm:w-full max-sm:rounded-none sm:max-h-[min(620px,86dvh)] max-w-[680px] flex-col overflow-hidden bg-surface p-0 sm:w-[calc(100vw-2rem)]"
      onOpenAutoFocus={(event) => {
        triggerRef.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        event.preventDefault();
        inputRef.current?.focus();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        // If this action opened another dialog, it owns focus.
        if (document.querySelector('[role="dialog"][data-state="open"]'))
          return;
        const saved = triggerRef.current;
        const trigger =
          saved?.isConnected &&
          saved !== document.body &&
          !saved.closest('[inert],[aria-hidden="true"]')
            ? saved
            : document.querySelector<HTMLElement>(
                '#main-content [aria-controls="noter-left-sidebar"]',
              );
        trigger?.focus({ preventScroll: true });
      }}
    >
      <DialogTitle className="sr-only">全局命令与知识检索</DialogTitle>
      <DialogDescription className="sr-only">
        搜索有权查看的文档标题与正文。可筛选创建者、更新时间、标签和定稿状态。
      </DialogDescription>
      <Command
        shouldFilter={false}
        className="flex min-h-0 flex-1 flex-col bg-transparent text-ink"
      >
        <div className="nt-search-entry flex min-h-12 shrink-0 items-center gap-2.5 border-b border-line px-3 sm:px-4">
          <Search
            size={17}
            className="shrink-0 text-accent"
            aria-hidden="true"
          />
          <Command.Input
            ref={inputRef}
            aria-label="搜索知识库"
            value={query}
            onValueChange={setQuery}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                (event.nativeEvent.isComposing || event.keyCode === 229)
              ) {
                event.stopPropagation();
              }
            }}
            placeholder="搜索标题、正文或问题关键词…"
            className="nt-bare-input min-w-0 flex-1 bg-transparent py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              onKeyDown={stopCommandKeys}
              className="shrink-0 px-1 text-xs text-ink-muted hover:text-ink"
            >
              清空<span className="sr-only">搜索</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            onKeyDown={stopCommandKeys}
            aria-label="关闭检索"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-hover hover:text-ink"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-sidebar px-3 py-2 sm:px-4"
          onKeyDown={stopCommandKeys}
        >
          <div
            role="group"
            aria-label="检索范围"
            aria-describedby={isDemo && !signedIn ? scopeHintId : undefined}
            className="inline-flex items-center gap-0.5 rounded-md p-0.5"
          >
            {(
              [
                ["all", "全部空间"],
                ["workspace", "当前空间"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={scope === value}
                disabled={value === "all" && !signedIn}
                title={
                  value === "all" && !signedIn
                    ? "连接服务后可跨空间检索"
                    : value === "workspace"
                      ? activeWorkspace?.name
                      : undefined
                }
                onClick={() => changeScope(value)}
                className={`nt-focus min-h-9 rounded-md px-2.5 text-xs font-medium disabled:opacity-50 ${scope === value ? "bg-accent-soft text-accent" : "text-ink-muted hover:bg-hover hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="筛选"
            aria-expanded={filtersOpen}
            aria-controls={filtersRegionId}
            onClick={() => setFiltersOpen((open) => !open)}
            className={`nt-focus ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${filtersOpen || hasActiveFilter ? "bg-accent-soft text-accent" : "text-ink-muted hover:bg-hover hover:text-ink"}`}
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            筛选{hasActiveFilter && <span aria-hidden="true"> · 已应用</span>}
          </button>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-8 px-2 text-xs text-accent hover:underline"
            >
              清除筛选
            </button>
          )}
          {isDemo && !signedIn && (
            <p id={scopeHintId} className="w-full px-1 pb-1 text-xs leading-relaxed text-ink-muted">
              本地体验只检索当前空间。登录并连接服务后可跨空间检索。
            </p>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {resumed && (
            <p className="mx-3 mb-1 mt-2 text-xs text-ink-muted sm:mx-4">
              已恢复上次检索条件，并重新检索。
            </p>
          )}
          <div
            id={filtersRegionId}
            hidden={!filtersOpen}
            className="mx-3 my-2 rounded-md border border-line bg-surface px-2.5 py-2 text-xs sm:mx-4"
            onKeyDown={stopCommandKeys}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={onlyLocked}
                  onClick={() => patchForm({ onlyLocked: !onlyLocked })}
                  className={`nt-focus inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs ${
                    onlyLocked
                      ? "border-accent-border bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-muted"
                  }`}
                >
                  <Lock size={10} aria-hidden="true" />
                  仅看已定稿
                </button>
                <div className="ml-auto flex items-center gap-1.5 text-ink-muted">
                  <span>排序</span>
                  <Select
                    value={sort || "relevance"}
                    onValueChange={(value) =>
                      patchForm({ sort: value as SearchSortOrder })
                    }
                  >
                    <SelectTrigger
                      aria-label="排序方式"
                      className="h-9 w-[124px] text-xs"
                    >
                      <SelectValue>
                        {sort === "updated_desc"
                          ? "最近更新优先"
                          : sort === "updated_asc"
                            ? "最早更新优先"
                            : "相关度优先"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="relevance">相关度优先</SelectItem>
                      <SelectItem value="updated_desc">最近更新优先</SelectItem>
                      <SelectItem value="updated_asc">最早更新优先</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="grid min-w-0 gap-1 text-ink-muted">
                  <span>作者（页面创建者）</span>
                  <Select
                    value={authorId || "__all_authors__"}
                    onValueChange={(value) =>
                      patchForm({ authorId: value === "__all_authors__" ? "" : value })
                    }
                  >
                    <SelectTrigger
                      aria-label="作者（页面创建者）"
                      className="h-9 w-full text-xs"
                    >
                      <SelectValue>{authorId ? (authorOptions.get(authorId) || authorId) : "全部作者"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all_authors__">全部作者</SelectItem>
                      {authorId && !authorOptions.has(authorId) && (
                        <SelectItem value={authorId}>已选作者</SelectItem>
                      )}
                      {[...authorOptions.entries()]
                        .sort((a, b) => a[1].localeCompare(b[1], "zh-CN"))
                        .map(([id, name]) => (
                          <SelectItem key={id} value={id}>
                            {name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid min-w-0 gap-1 text-ink-muted">
                  <span>更新时间范围</span>
                  <Select
                    value={updatedRange}
                    onValueChange={(value) =>
                      patchForm({ updatedRange: value as SearchUpdatedRange })
                    }
                  >
                    <SelectTrigger
                      aria-label="更新时间范围"
                      className="h-9 w-full text-xs"
                    >
                      <SelectValue>
                        {updatedRange === '7d' ? '近 7 天' : updatedRange === '30d' ? '近 30 天' : updatedRange === '90d' ? '近 90 天' : updatedRange === 'custom' ? '自定义日期' : '全部时间'}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部时间</SelectItem>
                      <SelectItem value="7d">近 7 天</SelectItem>
                      <SelectItem value="30d">近 30 天</SelectItem>
                      <SelectItem value="90d">近 90 天</SelectItem>
                      <SelectItem value="custom">自定义日期</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {scope === "all" && (
                <p className="text-[11px] text-ink-muted">
                  作者候选来自已加载的空间成员；所选作者在全部有权访问的空间中检索。
                </p>
              )}
              {updatedRange === "custom" && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="grid min-w-0 gap-1 text-ink-muted">
                    <span>起始日期</span>
                    <DateTimeField
                      type="date"
                      value={startDate}
                      placeholder="选择起始日期"
                      aria-label="起始日期"
                      invalid={Boolean(dateWindow.error)}
                      onChange={(value) => patchForm({ startDate: value })}
                    />
                  </div>
                  <div className="grid min-w-0 gap-1 text-ink-muted">
                    <span>结束日期</span>
                    <DateTimeField
                      type="date"
                      value={endDate}
                      placeholder="选择结束日期"
                      aria-label="结束日期"
                      invalid={Boolean(dateWindow.error)}
                      onChange={(value) => patchForm({ endDate: value })}
                    />
                  </div>
                  <p className="text-[11px] text-ink-muted sm:col-span-2">
                    按本地日期计算，包含结束日。可只填一端。
                  </p>
                </div>
              )}
              {scope === "workspace" && workspaceTags.length > 0 && (
                <div className="grid min-w-0 gap-1 text-ink-muted">
                  <span>标签</span>
                  <Select
                    value={selectedTagId || "__all_tags__"}
                    onValueChange={(value) =>
                      patchForm({ selectedTagId: value === "__all_tags__" ? "" : value })
                    }
                  >
                    <SelectTrigger aria-label="标签" className="h-9 w-full text-xs">
                      <SelectValue>{selectedTagId ? (workspaceTags.find((tag) => tag.id === selectedTagId)?.name || selectedTagId) : '全部标签'}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all_tags__">全部标签</SelectItem>
                      {workspaceTags.map((tag) => (
                        <SelectItem key={tag.id} value={tag.id}>
                          {tag.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </div>

          {dateWindow.error && (
            <p role="alert" className="mx-3 my-2 text-xs text-status-danger sm:mx-4">
              {dateWindow.error}
            </p>
          )}
          {searching && (
            <p role="status" className="mx-4 my-3 text-xs text-ink-muted">
              正在检索{scope === "all" ? "全部有权访问的空间" : "当前空间"}…
            </p>
          )}
          {composing && (
            <p role="status" className="mx-4 my-3 text-xs text-ink-muted">
              输入完成后开始检索。
            </p>
          )}
          {failure && (
            <div
              role="status"
              className="mx-4 my-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted"
            >
              <span>全文检索未完成：{failure}</span>
              <button
                type="button"
                className="min-h-8 rounded-md px-2 text-accent hover:bg-hover"
                onKeyDown={stopCommandKeys}
                onClick={() => setAttempt((value) => value + 1)}
              >
                重试检索
              </button>
            </div>
          )}
          {searchActive && !canRequest && !dateWindow.error && !isDemo && (
            <p role="status" className="mx-4 my-2 text-xs text-ink-muted">
              连接服务并登录后可进行全文检索。
            </p>
          )}
          {reviewIndex.error && (
            <p role="status" className="mx-4 my-2 text-xs text-ink-muted">
              核验状态暂无法读取。{" "}
              <button
                type="button"
                className="text-accent hover:underline"
                onKeyDown={stopCommandKeys}
                onClick={reviewIndex.refresh}
              >
                重试核验状态
              </button>
            </p>
          )}

          <Command.List className="p-2 pb-6">
            {!searchActive ? (
              <>
                {recentDocs.length > 0 && (
                  <Command.Group
                    heading={recentVisits.length ? "当前空间最近访问" : "当前空间最近更新"}
                    className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-subtle"
                  >
                    {recentDocs.map((doc) => (
                      <Command.Item
                        key={doc.id}
                        value={doc.id}
                        onSelect={() => {
                          onSelectDoc(doc.id);
                          onClose();
                        }}
                        className="group flex cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-xs text-ink-muted transition-colors data-[selected=true]:bg-active data-[selected=true]:text-ink"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <DocEmblemIcon
                            icon={doc.icon}
                            size={14}
                            className="mt-0.5 shrink-0 text-ink-subtle group-data-[selected=true]:text-accent"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-ink">
                              {doc.title || "未命名知识页"}
                            </div>
                            {renderDocMetaPills(doc)}
                          </div>
                        </div>
                        <ArrowRight
                          size={12.5}
                          className="shrink-0 text-ink-subtle opacity-0 transition-opacity group-data-[selected=true]:opacity-100"
                        />
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                <Command.Group
                  heading="快捷操作"
                  className="mt-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-subtle"
                >
                  {canCreate && onOpenTemplates && (
                    <Command.Item
                      value="cmd-templates"
                      onSelect={() => {
                        onClose();
                        onOpenTemplates();
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                    >
                      <LayoutTemplate size={13.5} className="text-accent" />
                      <span>从团队标准模板新建页面…</span>
                    </Command.Item>
                  )}
                  {canCreate && onCreateDoc && (
                    <Command.Item
                      value="cmd-create-doc"
                      onSelect={() => {
                        onCreateDoc();
                        onClose();
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                    >
                      <Plus size={13.5} className="text-accent" />
                      <span>新建空白知识页</span>
                    </Command.Item>
                  )}
                  {onNavigateHome && (
                    <Command.Item
                      value="cmd-home"
                      onSelect={() => {
                        onNavigateHome();
                        onClose();
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                    >
                      <LayoutDashboard
                        size={13.5}
                        className="text-ink-subtle"
                      />
                      <span>前往知识库首页</span>
                    </Command.Item>
                  )}
                  {onOpenTopology && (
                    <Command.Item
                      value="cmd-topology-graph"
                      onSelect={() => {
                        onClose();
                        onOpenTopology();
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                    >
                      <Network size={13.5} className="text-accent" />
                      <span>打开当前空间的知识图谱</span>
                    </Command.Item>
                  )}
                  <Command.Item
                    value="cmd-theme"
                    onSelect={() => {
                      toggleTheme();
                      onClose();
                    }}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                  >
                    {resolved === "dark" ? (
                      <Sun size={13.5} className="text-ink-subtle" />
                    ) : (
                      <Moon size={13.5} className="text-ink-subtle" />
                    )}
                    <span>
                      切换至{resolved === "dark" ? "宣纸浅色" : "墨玉深色"}外观
                    </span>
                  </Command.Item>
                  {onOpenSettings && (
                    <Command.Item
                      value="cmd-settings"
                      onSelect={() => {
                        onOpenSettings();
                        onClose();
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-muted data-[selected=true]:bg-active data-[selected=true]:text-ink"
                    >
                      <Settings size={13.5} className="text-ink-subtle" />
                      <span>打开系统与空间设置</span>
                    </Command.Item>
                  )}
                </Command.Group>
              </>
            ) : searching ||
              composing ||
              dateWindow.error ||
              (failure && !useLocalFallback) ||
              (!canRequest && !isDemo) ? null : results.length === 0 ? (
              <div className="space-y-3 px-4 py-8 text-center text-sm text-ink-muted">
                <div role="status" className="space-y-1.5">
                  <p className="font-medium text-ink">
                    {useLocalFallback
                      ? "当前空间的本地文档中没有匹配结果"
                      : "没有匹配的知识页面"}
                  </p>
                  <p className="text-xs">
                    {hasActiveFilter
                      ? "可以保留关键词，去掉限制后再检索。"
                      : scope === "workspace" && canRequest
                        ? "也可以到其他有权访问的空间寻找。"
                        : "试试更短的词、文档标题或正文里的原话。"}
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {hasActiveFilter ? (
                    <Button type="button" variant="outline" onKeyDown={stopCommandKeys}
                      onClick={() => {
                        clearFilters();
                        inputRef.current?.focus();
                      }}>
                      清除筛选后再搜
                    </Button>
                  ) : scope === "workspace" && canRequest && !failure ? (
                    <Button type="button" variant="outline" onKeyDown={stopCommandKeys}
                      onClick={() => {
                        changeScope("all");
                        inputRef.current?.focus();
                      }}>
                      扩展到全部空间
                    </Button>
                  ) : (
                    <Button type="button" variant="outline" onKeyDown={stopCommandKeys}
                      onClick={() => {
                        inputRef.current?.focus();
                        inputRef.current?.select();
                      }}>
                      修改搜索词
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <Command.Group
                heading={
                  query.trim()
                    ? `检索结果 (${results.length})`
                    : `已筛选章节 (${results.length})`
                }
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-ink-subtle"
              >
                {results.length === 30 && (
                  <p className="px-2.5 py-1 text-xs text-ink-muted">
                    最多展示 30 条结果，可缩小检索范围。
                  </p>
                )}
                {results.map((result) => {
                  const { doc, matchedSnippet, workspaceName } = result;
                  const rawSnippet =
                    matchedSnippet &&
                    matchedSnippet.replace(/<[^>]+>/g, "").trim() !==
                      (doc.title || "").trim()
                      ? matchedSnippet
                      : doc.contentMd || "";
                  const cleanSnippet = sanitizeSearchSnippet(rawSnippet).slice(0, 140);
                  return (
                    <Command.Item
                      key={`${doc.workspaceId || "ws"}:${doc.id}`}
                      value={`${doc.workspaceId || "ws"}:${doc.id}`}
                      onSelect={() => handleSelectResult(result)}
                      className="group relative flex cursor-pointer items-start justify-between gap-2 rounded-md px-3 py-2.5 text-left transition-colors data-[selected=true]:bg-active data-[selected=true]:before:absolute data-[selected=true]:before:inset-y-2 data-[selected=true]:before:left-0 data-[selected=true]:before:w-0.5 data-[selected=true]:before:rounded-full data-[selected=true]:before:bg-accent"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <DocEmblemIcon
                          icon={doc.icon}
                          size={15}
                          className="mt-0.5 shrink-0 text-ink-muted group-data-[selected=true]:text-accent"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-medium leading-snug text-ink">
                            {doc.title || "未命名知识页"}
                          </div>
                          {cleanSnippet && (
                            <div className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-ink-muted">
                              <HighlightedSnippet text={cleanSnippet} />
                            </div>
                          )}
                          {renderDocMetaPills(doc, workspaceName)}
                        </div>
                      </div>
                      <ArrowRight
                        size={13}
                        className="mt-1 shrink-0 text-ink-subtle transition-transform group-data-[selected=true]:translate-x-0.5 group-data-[selected=true]:text-accent"
                      />
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}
          </Command.List>
        </div>

        {/* Quiet Monospace Footer */}
        <div className="hidden md:flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-sidebar px-3 py-2 text-xs text-ink-muted sm:px-4">
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              <span>导航</span>
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd>
              <span>打开</span>
            </span>
            <span className="flex items-center gap-1">
              <Kbd>ESC</Kbd>
              <span>关闭</span>
            </span>
          </div>
          <span className="font-mono-tabular">Noter · Command</span>
        </div>
      </Command>
    </DialogContent>
  );
};
