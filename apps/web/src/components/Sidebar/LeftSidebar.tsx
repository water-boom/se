import { useOverlaySidebar } from "../Layout/workspaceChrome";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTheme } from "../../stores/themeStore";
import { toast } from "sonner";
import { kbStore } from "../../services/knowledgeBaseStore";
import {
  Sun,
  Moon,
  Search,
  Settings,
  Trash2,
  ChevronDown,
  Check,
  FolderOpen,
  FolderPlus,
  PanelLeftClose,
  LayoutDashboard,
  Network,
  LogOut,
  X,
} from "lucide-react";
import { UserRole, WorkspaceSummary } from "@syncnote/shared";
import { DirectoryTree, type TagFilterMode } from "../Tree/DirectoryTree";
import { DirectoryTagFilterPopover } from "./DirectoryTagFilterPopover";
import { ExtendedDocNode, TagItem } from "../../services/knowledgeBaseStore";
import { CollabUser } from "../Editor/CollabEditor";
import { SettingsTab } from "../Settings/SettingsModal";
import { BrandMark } from "../BrandMark";
import { DocEmblemIcon } from "../Editor/emblems";
import {
  Button,
  Kbd,
  ScrollArea,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "../ui";
import { cn } from "../../lib/utils";

export interface LeftSidebarProps {
  directoryNotice?: string;
  isOpen: boolean;
  mobileOpenerRef?: React.RefObject<HTMLElement>;
  sidebarWidth: number;
  isResizing: boolean;
  activeWorkspace: WorkspaceSummary | null;
  allWorkspaces: WorkspaceSummary[];
  wsDropdownOpen: boolean;
  selectedDocId: string;
  activeView?: "dashboard" | "editor" | "files";
  isCreatingDoc: boolean;
  creationUnavailable?: string;
  canSwitchWorkspaces?: boolean;
  isFocusMode: boolean;
  favorites: ExtendedDocNode[];
  tags: TagItem[];
  selectedTagFilter: string | readonly string[];
  tagFilterMode?: TagFilterMode;
  treeData: ExtendedDocNode[];
  filteredDocs: ExtendedDocNode[];
  trashCount: number;
  currentUser: CollabUser;
  onCloseSidebar: () => void;
  onToggleWsDropdown: () => void;
  onSelectWorkspace: (wsId: string) => void;
  onOpenNewWorkspace: () => void;
  onOpenSettings: (tab: SettingsTab) => void;
  onNavigateHome: () => void;
  onOpenFiles?: () => void;
  onOpenSearch: () => void;
  onOpenTopology?: () => void;
  onToggleFocusMode: () => void;
  onSelectTagFilter: (tagId: string) => void;
  onChangeTagFilters?: (tagIds: string[]) => void;
  onChangeTagFilterMode?: (mode: TagFilterMode) => void;
  onSelectDoc: (docId: string) => void;
  onAddDoc: (
    parentId: string | null,
    isRestricted?: boolean,
  ) => void | Promise<void>;
  onDuplicateDoc?: (docId: string) => void;
  onOpenTemplates?: (parentId?: string | null) => void;
  onMoveDoc: (
    docId: string,
    targetParentId: string | null,
    prevDocId?: string | null,
    nextDocId?: string | null,
  ) => void;
  onRenameDoc: (docId: string, newTitle: string) => Promise<boolean>;
  onDeleteDoc: (docId: string) => void;
  onToggleFavorite: (docId: string) => void;
  onToggleLock: (docId: string) => void;
  onToggleRestricted: (docId: string) => void;
  onOpenShare?: (docId: string) => void;
  onOpenTrash: () => void;
  onLogout: () => void;
  onSplitterMouseDown: (e: React.MouseEvent) => void;
  onChangeSidebarWidth?: (width: number) => void;
  onResetSidebarWidth: () => void;
}

const roleLabel: Record<UserRole, string> = {
  [UserRole.OWNER]: "所有者",
  [UserRole.ADMIN]: "管理员",
  [UserRole.EDITOR]: "编辑者",
  [UserRole.VIEWER]: "只读成员",
};

const railLink =
  "relative flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] text-ink-muted transition-colors hover:bg-hover hover:text-ink";
const railActive =
  "bg-active font-medium text-ink before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-accent";

function DesktopRailHint({
  narrow,
  label,
  children,
}: {
  narrow: boolean;
  label: string;
  children: React.ReactElement;
}) {
  // A focus-only hint must not become an Escape-consuming layer inside the
  // mobile drawer. The actual controls keep their accessible names.
  if (narrow) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  isOpen,
  mobileOpenerRef,
  sidebarWidth,
  isResizing,
  activeWorkspace,
  allWorkspaces,
  wsDropdownOpen,
  selectedDocId,
  directoryNotice,
  activeView,
  isCreatingDoc,
  creationUnavailable,
  canSwitchWorkspaces = true,
  favorites,
  tags,
  selectedTagFilter,
  treeData,
  filteredDocs,
  trashCount,
  currentUser,
  onCloseSidebar,
  onToggleWsDropdown,
  onSelectWorkspace,
  onOpenNewWorkspace,
  onOpenSettings,
  onNavigateHome,
  onOpenFiles,
  onOpenSearch,
  onOpenTopology,
  onSelectTagFilter,
  onChangeTagFilters,
  onChangeTagFilterMode,
  tagFilterMode = "all",
  onSelectDoc,
  onAddDoc,
  onDuplicateDoc,
  onOpenTemplates,
  onMoveDoc,
  onRenameDoc,
  onDeleteDoc,
  onToggleFavorite,
  onToggleLock,
  onToggleRestricted,
  onOpenShare,
  onOpenTrash,
  onLogout,
  onSplitterMouseDown,
  onChangeSidebarWidth,
  onResetSidebarWidth,
}) => {
  const isMobileViewport = useOverlaySidebar();
  const { resolved: theme, toggle: toggleTheme } = useTheme();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasMobileOpenRef = useRef(false);

  const [showWritableOnly, setShowWritableOnly] = useState(false);

  useEffect(() => {
    if (!wsDropdownOpen) setShowWritableOnly(false);
  }, [wsDropdownOpen]);

  const isMobileDrawerOpen = isMobileViewport && isOpen;

  useEffect(() => {
    if (isMobileDrawerOpen) {
      const active =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      if (!wasMobileOpenRef.current)
        previousFocusRef.current = mobileOpenerRef?.current || active;
      wasMobileOpenRef.current = true;
      const start = window.performance.now();
      let frame = 0;
      const focusWhenVisible = () => {
        const rail = sidebarRef.current;
        const button = closeBtnRef.current;
        const current = document.activeElement;
        if (!rail || !button || (current && rail.contains(current))) return;
        // This drawer animates visibility/transform. Focusing while CSS still says
        // hidden silently fails in Chromium and leaves keyboard input at <body>.
        if (getComputedStyle(rail).visibility === "visible") {
          button.focus({ preventScroll: true });
          if (document.activeElement === button) return;
        }
        if (window.performance.now() - start < 550)
          frame = window.requestAnimationFrame(focusWhenVisible);
      };
      frame = window.requestAnimationFrame(focusWhenVisible);
      const closeBeforeFocus = (event: KeyboardEvent) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          document.activeElement !== document.body
        )
          return;
        if (
          document.querySelector(
            '[role="menu"][data-state="open"], [role="dialog"][data-state="open"]',
          )
        )
          return;
        event.preventDefault();
        onCloseSidebar();
      };
      window.addEventListener("keydown", closeBeforeFocus);
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener("keydown", closeBeforeFocus);
      };
    }

    if (!wasMobileOpenRef.current) return;
    wasMobileOpenRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      const active = document.activeElement;
      // A dialog opened from the rail, or a completed navigation, owns focus.
      if (
        document.querySelector('[role="dialog"][data-state="open"]') ||
        (active &&
          active !== document.body &&
          !sidebarRef.current?.contains(active))
      )
        return;
      const trigger =
        previous &&
        previous !== document.body &&
        previous.isConnected &&
        !previous.closest('[inert],[aria-hidden="true"]') &&
        previous.getClientRects().length
          ? previous
          : (document.querySelector<HTMLElement>(
              '#main-content [aria-controls="noter-left-sidebar"]',
            ) ?? document.getElementById("main-content"));
      trigger?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isMobileDrawerOpen, mobileOpenerRef, onCloseSidebar]);

  const handleDrawerKeys = (event: React.KeyboardEvent<HTMLElement>) => {
    if (
      !isMobileDrawerOpen ||
      event.defaultPrevented ||
      !event.currentTarget.contains(event.target as Node)
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      onCloseSidebar();
      return;
    }
    if (event.key !== "Tab") return;
    const stops = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]",
      ),
    ).filter(
      (element) =>
        element.tabIndex >= 0 &&
        !element.closest('[inert],[aria-hidden="true"]') &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden",
    );
    const index = stops.indexOf(document.activeElement as HTMLElement);
    const needsWrap =
      index < 0 || (event.shiftKey ? index === 0 : index === stops.length - 1);
    if (needsWrap) {
      event.preventDefault();
      (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    }
  };

  const openFromRail = (action: () => void) => {
    if (isMobileDrawerOpen) onCloseSidebar();
    action();
  };

  // Deduplicate favorites defensively to prevent duplicate key warnings
  const draggingFavorite = useRef<string | null>(null);
  const movingFavorite = useRef(false);
  const moveFavorite = async (id: string, target: string, after: boolean) => {
    if (movingFavorite.current) return;
    movingFavorite.current = true;
    try {
      await kbStore.moveFavorite(id, target, after);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "更新收藏排序失败");
    } finally {
      movingFavorite.current = false;
    }
  };
  const uniqueFavorites = useMemo(() => {
    const seen = new Set<string>();
    return favorites.filter((f) => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    });
  }, [favorites]);

  const activeTagIds = useMemo(() => {
    const raw =
      typeof selectedTagFilter === "string"
        ? selectedTagFilter
          ? [selectedTagFilter]
          : []
        : selectedTagFilter;
    return [...new Set(raw.filter(Boolean))];
  }, [selectedTagFilter]);
  const activeTags = useMemo(
    () =>
      activeTagIds.flatMap((id) => {
        const found = tags.find((t) => t.id === id);
        return found ? [found] : [];
      }),
    [activeTagIds, tags],
  );
  const activeTag = activeTags[0];
  const filterButtonRef = useRef<HTMLButtonElement>(null);

  const clearAllTagFilters = () => {
    if (onChangeTagFilters) {
      onChangeTagFilters([]);
    } else {
      onSelectTagFilter("");
    }
    filterButtonRef.current?.focus();
  };

  const removeSingleTagFilter = (tagId: string) => {
    if (onChangeTagFilters) {
      const next = activeTagIds.filter((id) => id !== tagId);
      onChangeTagFilters(next);
      if (next.length === 0) filterButtonRef.current?.focus();
    } else {
      onSelectTagFilter("");
      filterButtonRef.current?.focus();
    }
  };
  const activeFilterNoticeId = useId();
  const workspaceDisplayName = activeWorkspace?.name || "工作空间";
  const activeRole = activeWorkspace?.role;
  const canCreateDoc = Boolean(
    activeWorkspace && activeRole !== UserRole.VIEWER,
  );
  const writableWorkspaces = allWorkspaces.filter(
    (ws) => ws.id !== activeWorkspace?.id && ws.role !== UserRole.VIEWER,
  );
  const creationHint =
    activeRole === UserRole.VIEWER ? (
      <>
        <p>当前空间只读，无法新建文档。</p>
        {canSwitchWorkspaces && writableWorkspaces.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setShowWritableOnly(true);
              if (!wsDropdownOpen) onToggleWsDropdown();
            }}
            className="nt-focus mt-0.5 min-h-7 rounded-md text-left font-medium text-accent hover:underline"
          >
            切换到可写空间
          </button>
        )}
      </>
    ) : canCreateDoc && creationUnavailable ? (
      <p role="status">{creationUnavailable}</p>
    ) : undefined;
  const shortcutText =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/i.test(navigator.platform)
      ? "⌘ K"
      : "Ctrl K";

  return (
    <>
      {isOpen && (
        <button
          type="button"
          tabIndex={-1}
          className={cn(
            "sn-sidebar-backdrop",
            isMobileDrawerOpen && "fixed inset-0 z-40 block bg-[var(--nt-scrim)]",
          )}
          aria-label="关闭侧边栏"
          onClick={onCloseSidebar}
        />
      )}
      <aside
        id="noter-left-sidebar"
        ref={sidebarRef}
        onKeyDown={handleDrawerKeys}
        data-open={isOpen ? "true" : "false"}
        role={isMobileDrawerOpen ? "dialog" : undefined}
        aria-modal={isMobileDrawerOpen ? "true" : undefined}
        aria-label={isMobileDrawerOpen ? "主导航侧边栏" : undefined}
        aria-hidden={!isOpen}
        {...(!isOpen ? { inert: "" } : {})}
        style={
          { "--sn-sidebar-width": `${sidebarWidth}px` } as React.CSSProperties
        }
        className={cn(
          "sn-sidebar-drawer relative flex h-full shrink-0 flex-col justify-between overflow-hidden bg-sidebar z-30",
          isMobileDrawerOpen &&
            "fixed inset-y-0 left-0 z-50 h-dvh shadow-float",
          isResizing
            ? "transition-none select-none"
            : "transition-[width] duration-200 ease-out",
          isOpen ? "border-r border-line" : "border-r-0",
        )}
      >
        <div className="sn-sidebar-drawer-inner flex h-full min-h-0 flex-col justify-between select-none">
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2 md:h-12">
              <div className="flex items-center gap-2">
                <BrandMark className="border-accent-border bg-accent-soft text-accent" />
                <span className="text-sm font-semibold tracking-tight text-ink">
                  Noter
                </span>
              </div>
              <DesktopRailHint narrow={isMobileViewport} label="收起侧边栏">
                <Button
                  ref={closeBtnRef}
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 md:h-7 md:w-7 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
                  onClick={onCloseSidebar}
                  aria-label="收起侧边栏"
                >
                  <PanelLeftClose size={15} aria-hidden="true" />
                </Button>
              </DesktopRailHint>
            </div>

            <nav
              aria-label="工作空间导航"
              className="grid shrink-0 gap-1 px-2.5 pb-2 pt-2.5"
            >
              <DropdownMenu
                open={wsDropdownOpen}
                onOpenChange={(open) => {
                  if (open !== wsDropdownOpen) onToggleWsDropdown();
                  if (!open) setShowWritableOnly(false);
                }}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Noter 空间切换"
                    title={workspaceDisplayName}
                    className="flex min-h-12 min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-hover"
                  >
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line-strong bg-canvas text-ink"
                      aria-hidden="true"
                    >
                      <DocEmblemIcon icon={activeWorkspace?.icon} size={15} />
                    </span>
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="truncate text-[13px] font-semibold leading-tight text-ink">
                        {workspaceDisplayName}
                      </span>
                      <span className="truncate text-xs leading-tight text-ink-muted">
                        {activeRole ? roleLabel[activeRole] : "选择空间"}
                      </span>
                    </span>
                    <ChevronDown
                      size={13}
                      className="shrink-0 text-ink-muted"
                      aria-hidden="true"
                    />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-72 max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto"
                >
                  <DropdownMenuLabel className="text-xs normal-case tracking-normal">
                    {showWritableOnly ? "切换到可写空间" : "切换工作空间"}
                  </DropdownMenuLabel>
                  {(showWritableOnly
                    ? canSwitchWorkspaces
                      ? writableWorkspaces
                      : []
                    : allWorkspaces
                  ).map((ws) => (
                    <DropdownMenuItem
                      key={ws.id}
                      textValue={ws.name}
                      title={ws.name}
                      aria-current={
                        ws.id === activeWorkspace?.id ? "true" : undefined
                      }
                      onSelect={() => onSelectWorkspace(ws.id)}
                      className="min-h-10 items-center justify-between"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <DocEmblemIcon
                          icon={ws.icon}
                          size={14}
                          className="shrink-0 text-ink-muted"
                        />
                        <span className="min-w-0 break-words text-[13px] leading-snug">
                          {ws.name}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-muted">
                        {roleLabel[ws.role]}
                        {ws.id === activeWorkspace?.id && (
                          <Check
                            size={13}
                            className="text-accent"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </DropdownMenuItem>
                  ))}
                  {!showWritableOnly && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => openFromRail(onOpenNewWorkspace)}
                      >
                        <FolderPlus size={14} aria-hidden="true" />
                        新建工作空间
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              <button
                type="button"
                onClick={() => openFromRail(onOpenSearch)}
                className={cn(
                  railLink,
                  "mb-1 justify-between gap-1 border border-line-strong bg-canvas hover:border-accent-border",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Search
                    size={15}
                    className="shrink-0 text-ink-muted"
                    aria-hidden="true"
                  />
                  <span className="truncate">全局检索</span>
                </span>
                <Kbd className="shrink-0">{shortcutText}</Kbd>
              </button>

              <button
                type="button"
                onClick={onNavigateHome}
                aria-current={!selectedDocId && activeView !== "files" ? "page" : undefined}
                className={cn(railLink, !selectedDocId && activeView !== "files" && railActive)}
              >
                <LayoutDashboard
                  size={15}
                  className={!selectedDocId && activeView !== "files" ? "text-accent" : "text-ink-muted"}
                  aria-hidden="true"
                />
                知识库首页
              </button>
              {onOpenFiles && (
                <button
                  type="button"
                  onClick={() => openFromRail(onOpenFiles)}
                  aria-current={activeView === "files" ? "page" : undefined}
                  className={cn(railLink, activeView === "files" && railActive)}
                >
                  <FolderOpen
                    size={15}
                    className={activeView === "files" ? "text-accent" : "text-ink-muted"}
                    aria-hidden="true"
                  />
                  共享资料库
                </button>
              )}
              {onOpenTopology && (
                <button
                  type="button"
                  onClick={() => openFromRail(onOpenTopology)}
                  className={railLink}
                >
                  <Network
                    size={15}
                    className="text-ink-muted"
                    aria-hidden="true"
                  />
                  知识图谱
                </button>
              )}
            </nav>

            {/* Scrollable Directory Partition using Radix ScrollArea */}
            <ScrollArea className="sn-sidebar-tree flex-1 min-h-0 px-2.5">
              <div className="py-1.5 pb-4">
                {/* Personal favorites */}
                {uniqueFavorites.length > 0 && (
                  <div className="mb-3">
                    <div className="flex items-center justify-between px-2 py-1 text-xs font-medium text-ink-muted">
                      <span>收藏</span>
                      <span className="tabular-nums">
                        {uniqueFavorites.length}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-col gap-0.5">
                      {uniqueFavorites.map((fav, index) => {
                        const isFavActive = selectedDocId === fav.id;
                        return (
                          <button
                            key={fav.id}
                            type="button"
                            onClick={() => onSelectDoc(fav.id)}
                            aria-current={isFavActive ? "page" : undefined}
                            draggable
                            onDragStart={(event) => {
                              draggingFavorite.current = fav.id;
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("text/plain", fav.id);
                            }}
                            onDragEnd={() => {
                              draggingFavorite.current = null;
                            }}
                            onDragOver={(event) => {
                              if (draggingFavorite.current)
                                event.preventDefault();
                            }}
                            onDrop={(event) => {
                              const source = draggingFavorite.current;
                              if (!source) return;
                              event.preventDefault();
                              const bounds =
                                event.currentTarget.getBoundingClientRect();
                              void moveFavorite(
                                source,
                                fav.id,
                                event.clientY > bounds.top + bounds.height / 2,
                              );
                              draggingFavorite.current = null;
                            }}
                            onKeyDown={(event) => {
                              if (
                                !event.altKey ||
                                !["ArrowUp", "ArrowDown"].includes(event.key)
                              )
                                return;
                              const after = event.key === "ArrowDown";
                              const target =
                                uniqueFavorites[index + (after ? 1 : -1)];
                              if (!target) return;
                              event.preventDefault();
                              void moveFavorite(fav.id, target.id, after);
                            }}
                            className={cn(
                              railLink,
                              "min-w-0 md:min-h-8",
                              isFavActive && railActive,
                            )}
                          >
                            <DocEmblemIcon
                              icon={fav.icon}
                              size={13}
                              className={
                                isFavActive
                                  ? "text-accent shrink-0"
                                  : "text-ink-subtle shrink-0"
                              }
                            />
                            <span
                              className="min-w-0 flex-1 truncate"
                              title={fav.title || "无标题知识页"}
                            >
                              {fav.title || "无标题知识页"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {directoryNotice ? (
                  <section aria-label="知识库目录" className="min-w-0 px-2 py-2">
                    <h2 className="text-xs font-medium text-ink">知识库目录</h2>
                    <p className="pt-1 text-xs text-ink-muted" role="status">{directoryNotice}</p>
                  </section>
                ) : (
                  <DirectoryTree
                    key={`${activeWorkspace?.id ?? "no-workspace"}:${currentUser.id}`}
                    nodes={activeTags.length > 0 ? filteredDocs : treeData}
                    selectedDocId={selectedDocId}
                    currentUserId={currentUser.id}
                    canEditWorkspace={canCreateDoc}
                    currentUserRole={activeRole}
                    isFiltered={activeTags.length > 0}
                    visibleRestrictedRoots={treeData.some((node) => node.isRestricted)}
                    directoryFilter={tags.length > 0 ? (
                      <DirectoryTagFilterPopover
                        tags={tags}
                        treeData={treeData}
                        selectedTagFilter={activeTagIds}
                        activeFilterNoticeId={activeFilterNoticeId}
                        triggerRef={filterButtonRef}
                        matchMode={tagFilterMode}
                        onSelectTagFilter={onSelectTagFilter}
                        onChangeTagFilters={onChangeTagFilters}
                        onChangeMatchMode={onChangeTagFilterMode}
                      />
                    ) : undefined}
                    directoryFilterNotice={activeTags.length === 1 ? (
                      <div className="mx-2 my-1 flex min-w-0 items-center gap-2 rounded-md bg-accent-soft px-2 text-xs text-accent">
                        <span role="status" id={activeFilterNoticeId} className="min-w-0 flex-1 break-words py-1.5">标签：{activeTag.name}</span>
                        <button
                          type="button"
                          onClick={clearAllTagFilters}
                          aria-label="清除标签筛选"
                          className="nt-focus inline-grid h-8 w-8 shrink-0 place-items-center rounded-md hover:bg-hover [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10"
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </div>
                    ) : activeTags.length >= 2 ? (
                      <div className="mx-2 my-1 space-y-1.5 rounded-md border border-accent-border/60 bg-accent-soft/70 px-2 py-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-accent">
                            <span role="status" id={activeFilterNoticeId} className="truncate font-medium">
                              已选 {activeTags.length} 个标签
                            </span>
                            {onChangeTagFilterMode ? (
                              <button
                                type="button"
                                onClick={() => onChangeTagFilterMode(tagFilterMode === "all" ? "any" : "all")}
                                title="点击切换同时满足或任一满足"
                                className="nt-focus shrink-0 rounded border border-accent-border/70 bg-canvas/80 px-1.5 py-px text-[10.5px] font-medium text-accent hover:bg-canvas"
                              >
                                {tagFilterMode === "all" ? "同时" : "任一"}
                              </button>
                            ) : (
                              <span className="shrink-0 text-[10.5px] opacity-80">
                                {tagFilterMode === "all" ? "同时满足" : "任一满足"}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={clearAllTagFilters}
                            aria-label="清除标签筛选"
                            title="清除全部标签筛选"
                            className="nt-focus inline-flex h-6 shrink-0 items-center rounded px-1.5 text-[11px] text-accent hover:bg-hover"
                          >
                            清空
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {activeTags.map((tag) => (
                            <span
                              key={tag.id}
                              className="inline-flex max-w-full items-center gap-1 rounded border border-accent-border/60 bg-canvas/85 py-0.5 pl-1.5 pr-0.5 text-[11px] text-ink"
                            >
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: tag.color }}
                                aria-hidden="true"
                              />
                              <span className="truncate">{tag.name}</span>
                              <button
                                type="button"
                                onClick={() => removeSingleTagFilter(tag.id)}
                                aria-label={`移除标签 ${tag.name}`}
                                className="nt-focus inline-grid h-4 w-4 shrink-0 place-items-center rounded text-ink-subtle hover:bg-hover hover:text-ink"
                              >
                                <X size={10} aria-hidden="true" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : undefined}
                    onSelectDoc={onSelectDoc}
                    onAddDoc={onAddDoc}
                    onOpenTemplates={
                      onOpenTemplates
                        ? () => openFromRail(() => onOpenTemplates(null))
                        : undefined
                    }
                    creationUnavailable={Boolean(creationUnavailable)}
                    creationHint={creationHint}
                    onDuplicateDoc={onDuplicateDoc}
                    isCreatingDoc={isCreatingDoc}
                    onMoveDoc={onMoveDoc}
                    onRenameDoc={onRenameDoc}
                    onDeleteDoc={onDeleteDoc}
                    onToggleFavorite={onToggleFavorite}
                    onToggleLock={onToggleLock}
                    onToggleRestricted={onToggleRestricted}
                    onOpenShare={
                      onOpenShare
                        ? (id) => openFromRail(() => onOpenShare(id))
                        : undefined
                    }
                  />
                )}
              </div>
            </ScrollArea>
          </div>

          {/* Quiet Footer: Trash + User Profile & Settings */}
          <div className="shrink-0 space-y-1 border-t border-line bg-sidebar px-2.5 py-2">
            {activeWorkspace && (
              <button
                type="button"
                onClick={() => openFromRail(onOpenTrash)}
                className={cn(railLink, "justify-between")}
              >
                <span className="flex items-center gap-2">
                  <Trash2 size={13} className="text-ink-subtle" />
                  <span>回收站</span>
                </span>
                {trashCount > 0 && (
                  <span className="rounded bg-accent-soft px-1.5 py-0.5 font-mono-tabular text-[10.5px] font-semibold text-accent">
                    {trashCount}
                  </span>
                )}
              </button>
            )}

            <div
              className={cn(
                "flex items-center justify-between gap-1",
                activeWorkspace && "border-t border-line pt-2",
              )}
            >
              <button
                type="button"
                onClick={() => openFromRail(() => onOpenSettings("profile"))}
                className={cn(railLink, "min-w-0 flex-1 px-1.5")}
                title="个人基本资料"
              >
                <img
                  src={currentUser.avatar || "/avatars/slate.svg"}
                  alt=""
                  className="h-6 w-6 shrink-0 rounded-md border border-line object-cover"
                />
                <span className="truncate text-[13px] font-medium text-ink">
                  {currentUser.name}
                </span>
              </button>

              {isMobileViewport && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0"
                  onClick={toggleTheme}
                  aria-label={theme === "dark" ? "切换浅色模式" : "切换深色模式"}
                  aria-pressed={theme === "dark"}
                >
                  {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
                </Button>
              )}
              <DesktopRailHint narrow={isMobileViewport} label="系统与空间设置">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-11 w-11 md:h-7 md:w-7 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
                  onClick={() => openFromRail(() => onOpenSettings("general"))}
                  aria-label="系统与空间设置"
                >
                  <Settings size={13} />
                </Button>
              </DesktopRailHint>

              <DesktopRailHint narrow={isMobileViewport} label="退出登录">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-11 w-11 md:h-7 md:w-7 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
                  onClick={onLogout}
                  aria-label="退出登录"
                >
                  <LogOut size={13} />
                </Button>
              </DesktopRailHint>
            </div>
          </div>
        </div>

        {/* Hairline Resizable Splitter Handle */}
        {isOpen && !isMobileViewport && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="调整侧边栏宽度（可用左右方向键或拖拽调节，Home 键复位）"
            aria-valuemin={210}
            aria-valuemax={420}
            aria-valuenow={sidebarWidth}
            onMouseDown={onSplitterMouseDown}
            onDoubleClick={onResetSidebarWidth}
            onKeyDown={(e) => {
              if (!onChangeSidebarWidth) return;
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                onChangeSidebarWidth(sidebarWidth - 12);
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                onChangeSidebarWidth(sidebarWidth + 12);
              } else if (e.key === "Home") {
                e.preventDefault();
                onResetSidebarWidth();
              }
            }}
            title="拖动调整侧栏宽度，双击或按 Home 复位至 260px"
            className={cn(
              "group absolute right-0 top-0 bottom-0 z-40 hidden md:flex w-2 cursor-col-resize items-center justify-center transition-colors focus-visible:outline-none focus-visible:bg-accent-soft",
              isResizing ? "bg-accent-soft" : "hover:bg-accent-soft",
            )}
          >
            <div
              className={cn(
                "h-full w-[1.5px] transition-colors",
                isResizing
                  ? "bg-accent"
                  : "group-hover:bg-accent/70 group-focus-visible:bg-accent",
              )}
            />
            {isResizing && (
              <div className="pointer-events-none fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-md border border-line-strong bg-[var(--nt-popover)] px-2.5 py-1 font-mono-tabular text-[11px] text-ink shadow-float">
                {sidebarWidth}px
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
};
