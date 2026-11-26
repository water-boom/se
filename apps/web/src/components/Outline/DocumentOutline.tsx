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
  clientHeight: number
): number {
  const maxScroll = scrollHeight - clientHeight;
  if (maxScroll <= 0) return 100;
  const progress = (scrollTop / maxScroll) * 100;
  return Math.min(100, Math.max(0, Math.round(progress)));
}

export interface DocumentOutlineProps {
  editor: Editor | null;
  isOpen: boolean;
  onClose?: () => void;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}

export const DocumentOutline: React.FC<DocumentOutlineProps> = ({
  editor,
  isOpen,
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

  // 2. Two-way ScrollSpy & reading progress tracking
  useEffect(() => {
    if (!editor || !isOpen) return;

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
        // Calculate reading progress
        const progress = calculateReadingProgress(
          container.scrollTop,
          container.scrollHeight,
          container.clientHeight
        );
        setReadingProgress(progress);

        // Detect active visible heading
        if (!editor.view?.dom) return;
        const headingElements = Array.from(
          editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3')
        );

        if (headingElements.length === 0) return;

        const containerRect = container.getBoundingClientRect();
        let currentActive: OutlineHeading | null = null;

        for (let i = 0; i < headingElements.length; i++) {
          const el = headingElements[i];
          const rect = el.getBoundingClientRect();
          const relativeTop = rect.top - containerRect.top;

          // Target heading near the top reading margin (<= 140px)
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
        // Force reflow
        void domNode.offsetWidth;
        domNode.classList.add('heading-pulsing');
        setTimeout(() => {
          domNode?.classList.remove('heading-pulsing');
        }, 1600);
      }

      setActiveHeadingId(heading.id);
    },
    [editor]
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

  // Estimate reading time in minutes based on document length
  const estimatedReadTime = useMemo(() => {
    if (!editor) return 1;
    const charCount = editor.state?.doc?.textContent?.length || 0;
    return Math.max(1, Math.ceil(charCount / 350));
  }, [editor, headings]);

  if (!isOpen) return null;

  return (
    <aside
      role="navigation"
      aria-label="文档大纲导航"
      className={`sn-document-outline w-[280px] bg-[#f9faf7] border-l border-[#e2e8e1] flex flex-col h-full flex-shrink-0 z-20 select-none shadow-[-4px_0_16px_rgba(28,63,45,0.03)] transition-all duration-200 ${className}`}
    >
      {/* Top Header: Title, Controls, Close */}
      <div className="flex items-center justify-between px-3.5 py-3 border-b border-[#e2e8e1] bg-white/70 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-[#287d67]/10 flex items-center justify-center text-[#287d67]">
            <ListTree size={13} />
          </div>
          <span className="text-xs font-semibold text-[#203d32] tracking-tight">文档大纲</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#e6f0e8] text-[#195a47] font-mono font-medium">
            {headings.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {headings.some((h) => h.level === 2) && (
            <button
              type="button"
              onClick={toggleAllH2}
              className="p-1 hover:bg-[#e6f0e8] rounded text-[#78867d] hover:text-[#203d32] transition-colors"
              title="全部折叠 / 展开"
              aria-label="折叠全部二级标题"
            >
              <ChevronsUpDown size={13} />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 hover:bg-[#e6f0e8] rounded text-[#78867d] hover:text-[#203d32] transition-colors"
              title="收起大纲"
              aria-label="关闭大纲"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Reading Progress Radar Card */}
      <div className="px-3.5 py-2.5 bg-white/50 border-b border-[#edf2eb] space-y-2">
        <div className="flex items-center justify-between text-[11px] text-[#78867d]">
          <div className="flex items-center gap-1.5">
            <Compass size={12} className="text-[#287d67]" />
            <span className="font-medium text-[#203d32]">阅读进度</span>
          </div>
          <div className="flex items-center gap-2 font-mono">
            <span>{readingProgress}%</span>
            <span className="text-[#c2cbc5]">•</span>
            <span className="flex items-center gap-1">
              <BookOpen size={10} className="text-[#78867d]" />
              {estimatedReadTime} 分钟
            </span>
          </div>
        </div>
        {/* Progress Bar */}
        <div className="h-1.5 w-full bg-[#e6ede8] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#287d67] transition-all duration-150 ease-out rounded-full"
            style={{ width: `${readingProgress}%` }}
          />
        </div>
      </div>

      {/* Search Input Bar */}
      <div className="px-3 py-2 border-b border-[#edf2eb]">
        <div className="relative flex items-center">
          <Search size={12} className="absolute left-2.5 text-[#9aa59d] pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="检索大纲章节..."
            className="w-full pl-7 pr-7 py-1 text-xs bg-white border border-[#e2e8e1] rounded-lg outline-none text-[#203d32] placeholder-[#9aa59d] focus:border-[#287d67] focus:ring-1 focus:ring-[#287d67] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 p-0.5 text-[#9aa59d] hover:text-[#203d32] rounded"
              title="清除搜索"
              aria-label="清除搜索"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      {/* Outline TOC Rail & List */}
      <div className="flex-1 overflow-y-auto px-2 py-2 min-h-0 relative">
        {filteredHeadings.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <div className="w-9 h-9 mx-auto mb-2.5 rounded-full bg-[#e6f0e8] flex items-center justify-center text-[#287d67]">
              <ListTree size={16} />
            </div>
            <p className="text-xs font-medium text-[#203d32] mb-1">
              {searchQuery ? '未找到匹配章节' : '暂无大纲内容'}
            </p>
            <p className="text-[11px] text-[#78867d] leading-relaxed">
              {searchQuery
                ? '尝试使用更短的关键词检索'
                : '在正文中使用 / 快捷插入 H1、H2 或 H3 标题，目录大纲将自动生成'}
            </p>
          </div>
        ) : (
          <div className="space-y-0.5 relative">
            {/* Vertical Connector Rail */}
            <div className="absolute left-3 top-1 bottom-1 w-[1px] bg-[#e2e8e1] pointer-events-none" />

            {filteredHeadings.map((heading, idx) => {
              const isActive = activeHeadingId === heading.id;
              const isH2 = heading.level === 2;
              const isCollapsed = isH2 && collapsedH2Ids.has(heading.id);

              // Check if heading should be hidden due to collapsed H2 parent
              if (!searchQuery && heading.level === 3) {
                // Find nearest preceding H2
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

              // Indentation & styling based on heading level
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
                      ? 'bg-[#e6f0e8] text-[#195a47] font-semibold shadow-2xs'
                      : 'text-[#55655c] hover:bg-[#eef3eb] hover:text-[#203d32]'
                  }`}
                >
                  {/* Active Indicator Bar */}
                  {isActive && (
                    <span className="absolute left-1 top-1.5 bottom-1.5 w-[3px] bg-[#287d67] rounded-full shadow-[0_0_6px_rgba(40,125,103,0.5)]" />
                  )}

                  {/* Level Badge */}
                  <span
                    className={`inline-flex items-center justify-center px-1 py-0.2 rounded text-[9px] font-mono font-bold flex-shrink-0 transition-colors ${
                      heading.level === 1
                        ? 'bg-[#287d67] text-white'
                        : heading.level === 2
                        ? 'bg-[#287d67]/15 text-[#195a47]'
                        : 'bg-[#9aa59d]/20 text-[#55655c]'
                    }`}
                  >
                    H{heading.level}
                  </span>

                  {/* Heading Title */}
                  <span className="truncate flex-1 min-w-0 tracking-tight" title={heading.text}>
                    {heading.text}
                  </span>

                  {/* Expand/Collapse Caret for H2 */}
                  {isH2 && (
                    <button
                      type="button"
                      onClick={(e) => toggleH2Collapse(heading.id, e)}
                      className="p-0.5 text-[#9aa59d] hover:text-[#203d32] rounded transition-colors"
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
      <div className="px-3.5 py-2 border-t border-[#e2e8e1] bg-white/60 text-[10px] text-[#9aa59d] flex items-center justify-between">
        <span>点击快速直达正文</span>
        <kbd className="px-1 py-0.5 rounded bg-[#edf2eb] font-mono text-[9px] text-[#78867d]">
          平滑定位
        </kbd>
      </div>
    </aside>
  );
};
