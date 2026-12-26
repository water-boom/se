import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useOverlaySidebar } from '../components/Layout/workspaceChrome';

const SIDEBAR_WIDTH_KEY = 'noter:sidebar-width';
const LEGACY_SIDEBAR_WIDTH_KEY = 'syncnote:sidebar-width';
const DEFAULT_SIDEBAR_WIDTH = 260;
const MIN_SIDEBAR_WIDTH = 210;
const MAX_SIDEBAR_WIDTH = 420;

function readInitialSidebarWidth(): number {
  if (typeof window === 'undefined') return DEFAULT_SIDEBAR_WIDTH;
  try {
    const saved =
      window.localStorage.getItem(SIDEBAR_WIDTH_KEY) ||
      window.localStorage.getItem(LEGACY_SIDEBAR_WIDTH_KEY);
    if (saved) {
      const parsed = parseInt(saved, 10);
      if (!Number.isNaN(parsed) && parsed >= MIN_SIDEBAR_WIDTH && parsed <= MAX_SIDEBAR_WIDTH) {
        return parsed;
      }
    }
  } catch {
    // 忽略沙箱环境 localStorage 访问异常
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

function persistSidebarWidth(width: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
  } catch {
    // 忽略存储写入异常
  }
}

export interface UseSidebarLayoutOptions {
  hasOverlay: boolean;
  isSearchOverlayOpen: boolean;
  canToggleFocus: boolean;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onBeforeOpenMobileSidebar?: () => void;
  onBeforeEnterFocusMode?: () => void;
}

/**
 * 统一管理左侧边栏展开/收起、宽度拖拽调节、专注写作模式、移动端抽屉与快捷键。
 */
export function useSidebarLayout(options: UseSidebarLayoutOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [sidebarPinned, setSidebarPinned] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const isMobileViewport = useOverlaySidebar();
  const isSidebarOpen = !isFocusMode && (isMobileViewport ? mobileSidebarOpen : sidebarPinned);
  const mobileSidebarOpenerRef = useRef<HTMLElement | null>(null);

  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const endSidebarResizeRef = useRef<(() => void) | null>(null);

  useEffect(() => () => endSidebarResizeRef.current?.(), []);

  // 不跨视口断点携带移动抽屉展开态，同时保留桌面端固定偏好
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [isMobileViewport]);

  const closeSidebar = useCallback(() => {
    if (isMobileViewport) setMobileSidebarOpen(false);
    else setSidebarPinned(false);
  }, [isMobileViewport]);

  const closeMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const toggleSidebar = useCallback(() => {
    setIsFocusMode(false);
    if (isMobileViewport) {
      if (!isSidebarOpen) {
        mobileSidebarOpenerRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      optionsRef.current.onBeforeOpenMobileSidebar?.();
      setMobileSidebarOpen(!isSidebarOpen);
    } else {
      setSidebarPinned(!isSidebarOpen);
    }
  }, [isMobileViewport, isSidebarOpen]);

  const toggleFocus = useCallback(() => {
    setMobileSidebarOpen(false);
    if (!isFocusMode) {
      optionsRef.current.onBeforeEnterFocusMode?.();
    }
    setIsFocusMode(!isFocusMode);
  }, [isFocusMode]);

  const handleSplitterMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    endSidebarResizeRef.current?.();
    setIsResizingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidthRef.current;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + deltaX),
      );
      setSidebarWidth(newWidth);
    };

    const detach = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
      endSidebarResizeRef.current = null;
    };

    const handleMouseUp = () => {
      detach();
      setIsResizingSidebar(false);
      persistSidebarWidth(sidebarWidthRef.current);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
    endSidebarResizeRef.current = detach;
  }, []);

  const handleChangeSidebarWidth = useCallback((width: number) => {
    const clamped = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
    setSidebarWidth(clamped);
    sidebarWidthRef.current = clamped;
    persistSidebarWidth(clamped);
  }, []);

  const handleResetSidebarWidth = useCallback(() => {
    handleChangeSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    toast.info(`侧栏宽度已复位至 ${DEFAULT_SIDEBAR_WIDTH}px`);
  }, [handleChangeSidebarWidth]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented || e.altKey || e.shiftKey || e.repeat) {
        return;
      }
      const opts = optionsRef.current;
      if (e.key.toLowerCase() === 'k') {
        if (opts.hasOverlay && !opts.isSearchOverlayOpen) return;
        e.preventDefault();
        if (opts.isSearchOverlayOpen) opts.onCloseSearch();
        else opts.onOpenSearch();
      } else if (!opts.hasOverlay && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      } else if (!opts.hasOverlay && e.key === '.' && opts.canToggleFocus) {
        e.preventDefault();
        toggleFocus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleFocus, toggleSidebar]);

  return {
    isSidebarOpen,
    isMobileViewport,
    isFocusMode,
    setIsFocusMode,
    mobileSidebarOpenerRef,
    sidebarWidth,
    isResizingSidebar,
    closeSidebar,
    closeMobileSidebar,
    toggleSidebar,
    toggleFocus,
    handleSplitterMouseDown,
    handleChangeSidebarWidth,
    handleResetSidebarWidth,
  };
}
