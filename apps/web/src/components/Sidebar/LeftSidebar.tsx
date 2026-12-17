import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { kbStore } from "../../services/knowledgeBaseStore";
import {
  Search,
  Settings,
  Trash2,
  Users,
  ChevronDown,
  Check,
  FolderOpen,
  FolderPlus,
  PanelLeftClose,
  LayoutDashboard,
  Network,
  Filter,
  LogOut,
  X,
} from "lucide-react";
import { UserRole, WorkspaceSummary } from "@syncnote/shared";
import { DirectoryTree } from "../Tree/DirectoryTree";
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
  selectedTagFilter: string;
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
  "relative flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] text-ink-muted transition-colors hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/45";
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
  selectedDocId,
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
  onSelectWorkspace,
  onOpenNewWorkspace,
  onOpenSettings,
  onNavigateHome,
  onOpenFiles,
  onOpenSearch,
  onOpenTopology,
  onSelectTagFilter,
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
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false,
  );
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    )
      return;
    const mq = window.matchMedia("(max-width: 767px)");
    const syncViewport = () => setIsMobileViewport(mq.matches);
    syncViewport();
    mq.addEventListener("change", syncViewport);
    return () => mq.removeEventListener("change", syncViewport);
  }, []);

  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [showWritableOnly, setShowWritableOnly] = useState(false);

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

  const activeTag = tags.find((t) => t.id === selectedTagFilter);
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
              setWorkspaceMenuOpen(true);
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
            isMobileDrawerOpen && "fixed inset-0 z-40 block bg-black/40",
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
            "fixed inset-y-0 left-0 z-50 h-[100svh] shadow-float",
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
                  className="h-9 w-9 md:h-7 md:w-7"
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
                open={workspaceMenuOpen}
                onOpenChange={(open) => {
                  setWorkspaceMenuOpen(open);
                  if (!open) setShowWritableOnly(false);
                }}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Noter 空间切换"
                    title={workspaceDisplayName}
                    className="flex min-h-12 min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/45"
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
                      {activeWorkspace && (
                        <>
                          <DropdownMenuItem
                            onSelect={() =>
                              openFromRail(() => onOpenSettings("members"))
                            }
                          >
                            <Users
                              size={14}
                              className="text-ink-muted"
                              aria-hidden="true"
                            />
                            成员与权限矩阵
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              openFromRail(() => onOpenSettings("general"))
                            }
                          >
                            <Settings
                              size={14}
                              className="text-ink-muted"
                              aria-hidden="true"
                            />
                            工作空间设置
                          </DropdownMenuItem>
                        </>
                      )}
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
                知识库门户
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
                  知识拓扑图谱
                </button>
              )}
            </nav>

            {/* Scrollable Directory Partition using Radix ScrollArea */}
            <ScrollArea className="flex-1 min-h-0 px-2.5">
              <div className="py-1.5 pb-4">
                {/* Starred Section */}
                {uniqueFavorites.length > 0 && (
                  <div className="mb-3">
                    <div className="flex items-center justify-between px-2 py-1 text-xs font-medium text-ink-muted">
                      <span>星标</span>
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

                {tags.length > 0 && (
                  <div className="mb-1 flex items-center justify-between gap-1 px-1">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          title={activeTag?.name}
                          className={cn(
                            "inline-flex min-h-8 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45",
                            activeTag
                              ? "bg-accent-soft text-accent"
                              : "text-ink-muted hover:bg-hover hover:text-ink",
                          )}
                        >
                          <Filter
                            size={12}
                            className="shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {activeTag
                              ? `标签：${activeTag.name}`
                              : "按标签筛选"}
                          </span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-56 overflow-y-auto"
                      >
                        <DropdownMenuLabel className="text-xs normal-case tracking-normal">
                          文档标签筛选
                        </DropdownMenuLabel>
                        <DropdownMenuItem
                          onSelect={() => onSelectTagFilter("")}
                          className="min-h-8 justify-between"
                        >
                          全部文档
                          {!selectedTagFilter && (
                            <Check
                              size={13}
                              className="text-accent"
                              aria-hidden="true"
                            />
                          )}
                        </DropdownMenuItem>
                        {tags.map((tag) => {
                          const active = selectedTagFilter === tag.id;
                          return (
                            <DropdownMenuItem
                              key={tag.id}
                              textValue={tag.name}
                              onSelect={() =>
                                onSelectTagFilter(active ? "" : tag.id)
                              }
                              className="min-h-8 justify-between"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: tag.color }}
                                  aria-hidden="true"
                                />
                                <span className="min-w-0 break-words">
                                  {tag.name}
                                </span>
                              </span>
                              {active && (
                                <Check
                                  size={13}
                                  className="shrink-0 text-accent"
                                  aria-hidden="true"
                                />
                              )}
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {activeTag && (
                      <button
                        type="button"
                        onClick={() => onSelectTagFilter("")}
                        aria-label="清除标签筛选"
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45"
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}

                <DirectoryTree
                  key={`${activeWorkspace?.id ?? "no-workspace"}:${currentUser.id}`}
                  nodes={selectedTagFilter ? filteredDocs : treeData}
                  selectedDocId={selectedDocId}
                  currentUserId={currentUser.id}
                  canEditWorkspace={canCreateDoc}
                  currentUserRole={activeRole}
                  isFiltered={Boolean(selectedTagFilter)}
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

              <DesktopRailHint narrow={isMobileViewport} label="系统与空间设置">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-9 w-9 md:h-7 md:w-7"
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
                  className="h-9 w-9 md:h-7 md:w-7"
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
        {isOpen && (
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
