import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Editor } from '@tiptap/react';
import {
  ListTree,
  Search,
  X,
  ChevronDown,
  ChevronRight,
  BookOpen,
  ChevronsUpDown,
  Compass,
} from 'lucide-react';

export interface OutlineHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  pos: number;
}

/**
 * Pure helper function to extract H1, H2, H3 headings from a ProseMirror document.
 */
export function extractOutlineHeadings(doc: any): OutlineHeading[] {
  if (!doc || typeof doc.descendants !== 'function') {
    return [];
  }
  const headings: OutlineHeading[] = [];
  doc.descendants((node: any, pos: number) => {
    if (node?.type?.name === 'heading') {
      const level = (node.attrs?.level || 1) as 1 | 2 | 3;
      const text = (node.textContent || '').trim();
      if (text) {
        headings.push({
          id: `heading-${pos}`,
          level,
          text,
          pos,
        });
      }
    }
  });
  return headings;
}

/**
 * Filter headings by search query (case-insensitive).
 */
export function filterOutlineHeadings(headings: OutlineHeading[], query: string): OutlineHeading[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return headings;
  return headings.filter((h) => h.text.toLowerCase().includes(trimmed));
}

/**
 * Compute reading progress percentage (0 - 100).
 */
export function calculateReadingProgress(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): number {
  const maxScroll = scrollHeight - clientHeight;
  if (maxScroll <= 0) return 100;
  const progress = (scrollTop / maxScroll) * 100;
  return Math.min(100, Math.max(0, Math.round(progress)));
}

export interface DocumentOutlineProps {
  editor: Editor | null;
  isOpen: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}

export const DocumentOutline: React.FC<DocumentOutlineProps> = ({
  editor,
  isOpen,
  onOpen,
  onClose,
  scrollContainerRef,
  className = '',
}) => {
  const [headings, setHeadings] = useState<OutlineHeading[]>(() => {
    if (!editor?.state?.doc) return [];
    try {
      return extractOutlineHeadings(editor.state.doc);
    } catch {
      return [];
    }
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [readingProgress, setReadingProgress] = useState(0);
  const [collapsedH2Ids, setCollapsedH2Ids] = useState<Set<string>>(new Set());
  const [minimapHovered, setMinimapHovered] = useState(false);
  const rafIdRef = useRef<number | null>(null);

  // 1. Scan headings on editor mount and updates
  useEffect(() => {
    if (!editor) return;

    const updateHeadings = () => {
      try {
        const extracted = extractOutlineHeadings(editor.state.doc);
        setHeadings(extracted);
      } catch {
        // Safe fallback in non-standard editor states
      }
    };

    updateHeadings();
    editor.on('update', updateHeadings);
    editor.on('transaction', updateHeadings);

    return () => {
      editor.off('update', updateHeadings);
      editor.off('transaction', updateHeadings);
    };
  }, [editor]);

  // 2. Two-way ScrollSpy & reading progress tracking (also powers collapsed minimap)
  useEffect(() => {
    if (!editor || (!isOpen && headings.length === 0)) return;

    const findContainer = (): HTMLElement | null => {
      if (scrollContainerRef?.current) return scrollContainerRef.current;
      if (typeof editor.view?.dom?.closest === 'function') {
        const parentScroll = editor.view.dom.closest('.overflow-y-auto') as HTMLElement | null;
        if (parentScroll) return parentScroll;
      }
      return null;
    };

    const container = findContainer();
    if (!container) return;

    const handleScroll = () => {
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);

      rafIdRef.current = requestAnimationFrame(() => {
        const progress = calculateReadingProgress(
          container.scrollTop,
          container.scrollHeight,
          container.clientHeight,
        );
        setReadingProgress(progress);

        if (!editor.view?.dom) return;
        const headingElements = Array.from(
          editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3'),
        );

        if (headingElements.length === 0) return;

        const containerRect = container.getBoundingClientRect();
        let currentActive: OutlineHeading | null = null;

        for (let i = 0; i < headingElements.length; i++) {
          const el = headingElements[i];
          const rect = el.getBoundingClientRect();
          const relativeTop = rect.top - containerRect.top;

          if (relativeTop <= 140) {
            const headingText = (el.textContent || '').trim();
            const matched = headings.find((h) => h.text === headingText);
            if (matched) {
              currentActive = matched;
            }
          } else {
            break;
          }
        }

        if (currentActive) {
          setActiveHeadingId(currentActive.id);
        } else if (headings.length > 0 && container.scrollTop < 60) {
          setActiveHeadingId(headings[0].id);
        }
      });
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      container.removeEventListener('scroll', handleScroll);
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    };
  }, [editor, isOpen, headings, scrollContainerRef]);

  // 3. Smooth click-to-scroll & heading visual pulse cue
  const handleHeadingClick = useCallback(
    (heading: OutlineHeading) => {
      if (!editor || !editor.view) return;

      let domNode: HTMLElement | null = null;

      try {
        const node = editor.view.nodeDOM(heading.pos);
        if (node instanceof HTMLElement) {
          domNode = node;
        } else if (node && (node as any).parentElement) {
          domNode = (node as any).parentElement;
        }
      } catch {
        // Fallback
      }

      if (!domNode && editor.view.dom) {
        const elements = editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3');
        for (const el of Array.from(elements)) {
          if ((el.textContent || '').trim() === heading.text) {
            domNode = el;
            break;
          }
        }
      }

      if (domNode) {
        domNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
        domNode.classList.remove('heading-pulsing');
        void domNode.offsetWidth;
        domNode.classList.add('heading-pulsing');
        setTimeout(() => {
          domNode?.classList.remove('heading-pulsing');
        }, 1600);
      }

      setActiveHeadingId(heading.id);
    },
    [editor],
  );

  // 4. Toggle collapse for H3 children under H2
  const toggleH2Collapse = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsedH2Ids((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleAllH2 = useCallback(() => {
    setCollapsedH2Ids((prev) => {
      if (prev.size > 0) {
        return new Set();
      }
      const allH2 = headings.filter((h) => h.level === 2).map((h) => h.id);
      return new Set(allH2);
    });
  }, [headings]);

  const filteredHeadings = useMemo(() => {
    return filterOutlineHeadings(headings, searchQuery);
  }, [headings, searchQuery]);

  const estimatedReadTime = useMemo(() => {
    if (!editor) return 1;
    const charCount = editor.state?.doc?.textContent?.length || 0;
    return Math.max(1, Math.ceil(charCount / 350));
  }, [editor, headings]);

  // Collapsed state: render floating reading minimap when document has headings
  if (!isOpen) {
    if (headings.length === 0) return null;

    return (
      <div
        role="navigation"
        aria-label="悬浮阅读目录导航"
        data-testid="floating-outline-minimap"
        onMouseEnter={() => setMinimapHovered(true)}
        onMouseLeave={() => setMinimapHovered(false)}
        className="hidden md:flex fixed right-4 top-1/2 -translate-y-1/2 z-30 flex-col items-end gap-1.5 select-none"
      >
        {/* Minimalist Tick Strip */}
        <div className="flex flex-col items-end gap-1.5 px-2 py-2.5 rounded-xl bg-[var(--nt-canvas)]/88 backdrop-blur-md border border-[var(--nt-line)] shadow-sm">
          {onOpen && (
            <button
              type="button"
              onClick={onOpen}
              className="w-5 h-5 rounded-md flex items-center justify-center text-[var(--nt-muted)] hover:text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] transition-colors mb-0.5"
              title="展开完整大纲"
              aria-label="展开完整大纲"
            >
              <ListTree size={12} />
            </button>
          )}
          {headings.slice(0, 20).map((h) => {
            const isActive = activeHeadingId === h.id;
            const widthClass = h.level === 1 ? 'w-4' : h.level === 2 ? 'w-2.5' : 'w-1.5';
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => handleHeadingClick(h)}
                title={h.text}
                aria-label={`跳转到 ${h.text}`}
                className="py-0.5 pl-1 flex items-center justify-end group"
              >
                <span
                  className={`block h-[3px] rounded-full transition-all ${widthClass} ${
                    isActive
                      ? 'bg-[var(--nt-accent)] w-5'
                      : 'bg-[var(--nt-subtle)]/40 group-hover:bg-[var(--nt-ink)]/70'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Hover Frosted Preview Popover */}
        {minimapHovered && (
          <div className="nt-popover absolute right-full mr-2.5 top-1/2 -translate-y-1/2 w-60 max-h-[340px] overflow-y-auto p-3 text-xs">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--nt-line)]">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--nt-muted)]">
                快速目录跳转
              </span>
              <span className="font-mono text-[10.5px] font-semibold text-[var(--nt-accent)]">
                {readingProgress}%
              </span>
            </div>
            <div className="space-y-0.5">
              {headings.map((h) => {
                const isActive = activeHeadingId === h.id;
                const indent = h.level === 1 ? 'pl-1.5' : h.level === 2 ? 'pl-4' : 'pl-6';
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => handleHeadingClick(h)}
                    className={`w-full text-left py-1 pr-2 rounded-md truncate transition-colors ${indent} ${
                      isActive
                        ? 'bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] font-semibold'
                        : 'text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
                    }`}
                  >
                    {h.text}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <aside
      role="navigation"
      aria-label="文档大纲导航"
      className={`sn-document-outline w-[272px] bg-[var(--nt-sidebar)] border-l border-[var(--nt-line)] flex flex-col h-full flex-shrink-0 z-20 select-none transition-all duration-200 ${className}`}
    >
      {/* Header */}
      <div className="px-3.5 py-3 border-b border-[var(--nt-line)] flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--nt-ink)] tracking-tight">
          <ListTree size={14} className="text-[var(--nt-accent)]" />
          <span>文档大纲</span>
          {headings.length > 0 && (
            <span className="px-1.5 py-0.2 bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] rounded-full text-[10px] font-mono">
              {headings.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {headings.some((h) => h.level === 2) && (
            <button
              type="button"
              onClick={toggleAllH2}
              className="nt-icon-btn p-1"
              title={collapsedH2Ids.size > 0 ? '全部展开二级大纲' : '全部折叠二级大纲'}
              aria-label="折叠或展开大纲"
            >
              <ChevronsUpDown size={13} />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="nt-icon-btn p-1"
              title="收起大纲，切换悬浮 Minimap"
              aria-label="关闭文档大纲"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Reading Progress Radar */}
      <div className="px-3.5 py-2.5 bg-[var(--nt-canvas)]/70 border-b border-[var(--nt-line)]">
        <div className="flex items-center justify-between text-[11px] mb-1.5">
          <span className="text-[var(--nt-muted)] flex items-center gap-1 font-medium">
            <Compass size={11} className="text-[var(--nt-accent)]" />
            <span>阅读进度</span>
          </span>
          <span className="font-mono font-semibold text-[var(--nt-accent)]">{readingProgress}%</span>
        </div>
        <div className="w-full h-1.5 bg-[var(--nt-hover)] rounded-full overflow-hidden mb-1.5">
          <div
            className="h-full bg-[var(--nt-accent)] transition-all duration-150 rounded-full"
            style={{ width: `${readingProgress}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] text-[var(--nt-subtle)]">
          <span className="flex items-center gap-1">
            <BookOpen size={10} />
            预计阅读 {estimatedReadTime} 分钟
          </span>
          <span>{headings.length} 个章节</span>
        </div>
      </div>

      {/* Search Filter Input */}
      <div className="px-3 py-2 border-b border-[var(--nt-line)]">
        <div className="relative flex items-center">
          <Search size={12} className="absolute left-2.5 text-[var(--nt-subtle)] pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="检索大纲章节..."
            className="nt-input w-full pl-7 pr-6 py-1 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 text-[var(--nt-subtle)] hover:text-[var(--nt-ink)]"
              aria-label="清除大纲检索"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      {/* Outline Tree List */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5">
        {filteredHeadings.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <div className="w-8 h-8 rounded-full bg-[var(--nt-hover)] flex items-center justify-center mx-auto mb-2 text-[var(--nt-subtle)]">
              <ListTree size={15} />
            </div>
            <p className="text-xs font-medium text-[var(--nt-muted)] mb-1">
              {searchQuery ? '未匹配到相关章节' : '暂无大纲内容'}
            </p>
            <p className="text-[11px] text-[var(--nt-subtle)] leading-relaxed">
              {searchQuery
                ? '尝试使用更短的关键词检索'
                : '在正文中使用 / 快捷插入 H1、H2 或 H3 标题，目录大纲将自动生成'}
            </p>
          </div>
        ) : (
          <div className="space-y-0.5 relative">
            <div className="absolute left-3 top-1 bottom-1 w-[1px] bg-[var(--nt-line)] pointer-events-none" />

            {filteredHeadings.map((heading, idx) => {
              const isActive = activeHeadingId === heading.id;
              const isH2 = heading.level === 2;
              const isCollapsed = isH2 && collapsedH2Ids.has(heading.id);

              if (!searchQuery && heading.level === 3) {
                let precedingH2Id: string | null = null;
                for (let i = idx - 1; i >= 0; i--) {
                  if (filteredHeadings[i].level === 2) {
                    precedingH2Id = filteredHeadings[i].id;
                    break;
                  }
                  if (filteredHeadings[i].level === 1) break;
                }
                if (precedingH2Id && collapsedH2Ids.has(precedingH2Id)) {
                  return null;
                }
              }

              const levelIndentClass =
                heading.level === 1 ? 'pl-2' : heading.level === 2 ? 'pl-5' : 'pl-8';

              return (
                <div
                  key={heading.id}
                  onClick={() => handleHeadingClick(heading)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleHeadingClick(heading);
                    }
                  }}
                  className={`group relative flex items-center gap-1.5 pr-2 py-1.5 rounded-lg text-xs cursor-pointer transition-all duration-150 ${levelIndentClass} ${
                    isActive
                      ? 'bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] font-semibold'
                      : 'text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
                  }`}
                >
                  {isActive && (
                    <span className="absolute left-1 top-1.5 bottom-1.5 w-[3px] bg-[var(--nt-accent)] rounded-full" />
                  )}

                  <span
                    className={`inline-flex items-center justify-center px-1 py-0.2 rounded-[4px] text-[9px] font-mono-tabular font-semibold flex-shrink-0 transition-colors ${
                      heading.level === 1
                        ? 'bg-[var(--nt-ink)] text-[var(--nt-canvas)]'
                        : heading.level === 2
                          ? 'bg-[var(--nt-accent-soft)] text-[var(--nt-accent)]'
                          : 'bg-[var(--nt-hover)] text-[var(--nt-muted)]'
                    }`}
                  >
                    H{heading.level}
                  </span>

                  <span className="truncate flex-1 min-w-0 tracking-tight" title={heading.text}>
                    {heading.text}
                  </span>

                  {isH2 && (
                    <button
                      type="button"
                      onClick={(e) => toggleH2Collapse(heading.id, e)}
                      className="p-0.5 text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] rounded transition-colors"
                      title={isCollapsed ? '展开子章节' : '折叠子章节'}
                    >
                      {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer hint */}
      <div className="px-3.5 py-2 border-t border-[var(--nt-line)] bg-[var(--nt-canvas)]/60 text-[10px] text-[var(--nt-subtle)] flex items-center justify-between">
        <span>点击快速直达正文</span>
        <kbd className="px-1 py-0.5 rounded bg-[var(--nt-hover)] font-mono text-[9px] text-[var(--nt-muted)]">
          平滑定位
        </kbd>
      </div>
    </aside>
  );
};
