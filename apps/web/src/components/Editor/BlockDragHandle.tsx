import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Editor } from '@tiptap/react';
import { GripVertical, Plus, ArrowUp, ArrowDown, Copy, Trash2 } from 'lucide-react';
import {
  BlockRect,
  computeBlockDropTarget,
  deleteTopLevelBlock,
  duplicateTopLevelBlock,
  getTopLevelBlockRanges,
  moveTopLevelBlock,
} from './blockReorder';

export interface BlockDragHandleProps {
  editor: Editor | null;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  readOnly?: boolean;
  onInsertBlockAfter?: (blockIndex: number, anchorRect: DOMRect) => void;
}

interface HoveredBlockState {
  index: number;
  top: number;
  left: number;
  blockWidth: number;
  blockHeight: number;
  label: string;
}

interface DragOverlayState {
  fromIndex: number;
  targetIndex: number;
  sourceTop: number;
  sourceLeft: number;
  sourceWidth: number;
  sourceHeight: number;
  indicatorTop: number;
  indicatorLeft: number;
  indicatorWidth: number;
  ghostTop: number;
  ghostLeft: number;
  label: string;
}

const BLOCK_LABELS: Record<string, string> = {
  paragraph: '正文段落',
  heading: '标题块',
  bulletList: '无序列表',
  orderedList: '有序列表',
  taskList: '待办清单',
  table: '基础表格',
  bitable: '多维表格',
  blockquote: '引用块',
  codeBlock: '代码块',
  callout: '提示框',
  horizontalRule: '分割线',
  image: '图片块',
};

const DRAG_ACTIVATION_PX = 4;

export const BlockDragHandle: React.FC<BlockDragHandleProps> = ({
  editor,
  scrollContainerRef,
  readOnly = false,
  onInsertBlockAfter,
}) => {
  const [hovered, setHovered] = useState<HoveredBlockState | null>(null);
  const [dragState, setDragState] = useState<DragOverlayState | null>(null);
  const [menuOpenIndex, setMenuOpenIndex] = useState<number | null>(null);

  const isHoveringHandleRef = useRef(false);
  const activeDragRef = useRef<{
    fromIndex: number;
    startX: number;
    startY: number;
    activated: boolean;
    label: string;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const collectDomBlockRects = useCallback((): Array<BlockRect & { label: string }> => {
    const container = scrollContainerRef.current;
    if (!editor || !container || editor.isDestroyed) return [];
    const view = editor.view;
    if (!view || !view.dom) return [];

    const blocks = getTopLevelBlockRanges(editor.state.doc);
    const results: Array<BlockRect & { label: string }> = [];

    for (const block of blocks) {
      const domNode = view.nodeDOM(block.pos);
      if (!(domNode instanceof HTMLElement)) continue;
      const rect = domNode.getBoundingClientRect();
      if (rect.height <= 0 && rect.width <= 0) continue;
      results.push({
        index: block.index,
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        label: BLOCK_LABELS[block.node.type.name] || '内容块',
      });
    }
    return results;
  }, [editor, scrollContainerRef]);

  const toContainerCoords = useCallback(
    (clientTop: number, clientLeft: number) => {
      const container = scrollContainerRef.current;
      if (!container) return { top: 0, left: 0 };
      const cr = container.getBoundingClientRect();
      return {
        top: clientTop - cr.top + container.scrollTop,
        left: clientLeft - cr.left + container.scrollLeft,
      };
    },
    [scrollContainerRef],
  );

  useEffect(() => {
    if (readOnly || !editor) {
      setHovered(null);
      setDragState(null);
      setMenuOpenIndex(null);
      activeDragRef.current = null;
    }
  }, [readOnly, editor]);

  // Track mouse movement inside editor scroll container to align handle to hovered block
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !editor || readOnly) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!editor.isEditable || activeDragRef.current || menuOpenIndex !== null || isHoveringHandleRef.current) return;
      const pmDom = editor.view?.dom;
      if (!pmDom) return;
      const pmRect = pmDom.getBoundingClientRect();

      // Ignore pointer outside the vertical or horizontal neighborhood of ProseMirror canvas
      if (
        e.clientY < pmRect.top - 8 ||
        e.clientY > pmRect.bottom + 8 ||
        e.clientX < pmRect.left - 60 ||
        e.clientX > pmRect.right + 16
      ) {
        if (!isHoveringHandleRef.current) {
          setHovered(null);
        }
        return;
      }

      const rects = collectDomBlockRects();
      const matched = rects.find((r) => e.clientY >= r.top - 4 && e.clientY <= r.bottom + 4);
      if (!matched) {
        if (!isHoveringHandleRef.current) setHovered(null);
        return;
      }

      const containerPos = toContainerCoords(matched.top, matched.left);
      const handleLeft = Math.max(6, containerPos.left - 48);

      setHovered({
        index: matched.index,
        top: containerPos.top,
        left: handleLeft,
        blockWidth: matched.width,
        blockHeight: matched.bottom - matched.top,
        label: matched.label,
      });
    };

    const handleMouseLeave = () => {
      if (!isHoveringHandleRef.current && !activeDragRef.current && menuOpenIndex === null) {
        setHovered(null);
      }
    };

    const handleScroll = () => {
      if (!activeDragRef.current && menuOpenIndex === null) {
        setHovered(null);
      }
    };

    container.addEventListener('mousemove', handleMouseMove);
    container.addEventListener('mouseleave', handleMouseLeave);
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      container.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mouseleave', handleMouseLeave);
      container.removeEventListener('scroll', handleScroll);
    };
  }, [editor, scrollContainerRef, readOnly, menuOpenIndex, collectDomBlockRects, toContainerCoords]);

  // Close block action menu on outside click
  useEffect(() => {
    if (menuOpenIndex === null) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpenIndex(null);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [menuOpenIndex]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !hovered || !editor || readOnly || !editor.isEditable) return;
    e.preventDefault();
    e.stopPropagation();

    const startBlock = hovered;
    activeDragRef.current = {
      fromIndex: startBlock.index,
      startX: e.clientX,
      startY: e.clientY,
      activated: false,
      label: startBlock.label,
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const drag = activeDragRef.current;
      if (!drag || !scrollContainerRef.current) return;

      const dist = Math.hypot(moveEvent.clientX - drag.startX, moveEvent.clientY - drag.startY);
      if (!drag.activated) {
        if (dist < DRAG_ACTIVATION_PX) return;
        drag.activated = true;
        setMenuOpenIndex(null);
      }

      const container = scrollContainerRef.current;
      const cr = container.getBoundingClientRect();
      // Gentle edge auto-scroll during drag
      if (moveEvent.clientY < cr.top + 48) {
        container.scrollTop = Math.max(0, container.scrollTop - 14);
      } else if (moveEvent.clientY > cr.bottom - 48) {
        container.scrollTop = Math.min(container.scrollHeight, container.scrollTop + 14);
      }

      const rects = collectDomBlockRects();
      const sourceRect = rects.find((r) => r.index === drag.fromIndex) || rects[0];
      const drop = computeBlockDropTarget(rects, moveEvent.clientY);
      if (!drop || !sourceRect) return;

      const sourceCoords = toContainerCoords(sourceRect.top, sourceRect.left);
      const indicatorCoords = toContainerCoords(drop.indicatorClientY, sourceRect.left);
      const ghostCoords = toContainerCoords(moveEvent.clientY - 14, moveEvent.clientX + 12);

      setDragState({
        fromIndex: drag.fromIndex,
        targetIndex: drop.targetIndex,
        sourceTop: sourceCoords.top,
        sourceLeft: sourceCoords.left,
        sourceWidth: sourceRect.width,
        sourceHeight: sourceRect.bottom - sourceRect.top,
        indicatorTop: indicatorCoords.top,
        indicatorLeft: indicatorCoords.left,
        indicatorWidth: sourceRect.width,
        ghostTop: ghostCoords.top,
        ghostLeft: ghostCoords.left,
        label: drag.label,
      });
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('blur', cleanup);
      activeDragRef.current = null;
      setDragState(null);
    };

    const handleEscape = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        cleanup();
      }
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      const drag = activeDragRef.current;
      if (drag && !drag.activated) {
        cleanup();
        setMenuOpenIndex((prev) => (prev === startBlock.index ? null : startBlock.index));
        return;
      }

      if (drag?.activated && editor && !editor.isDestroyed) {
        const rects = collectDomBlockRects();
        const drop = computeBlockDropTarget(rects, upEvent.clientY);
        if (drop) {
          const moved = moveTopLevelBlock(editor.view, drag.fromIndex, drop.targetIndex);
          if (moved) {
            setHovered(null);
          }
        }
      }
      cleanup();
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('pointercancel', cleanup);
    window.addEventListener('blur', cleanup);
  };

  if (readOnly || !editor) {
    return null;
  }

  const totalBlocks = editor.state.doc.childCount;
  const activeMenuBlockIndex = menuOpenIndex;

  return (
    <>
      {hovered && (
        <div
          style={{
            position: 'absolute',
            top: `${hovered.top + 3}px`,
            left: `${hovered.left}px`,
            zIndex: 35,
          }}
          onMouseEnter={() => {
            isHoveringHandleRef.current = true;
          }}
          onMouseLeave={() => {
            isHoveringHandleRef.current = false;
          }}
          className="flex items-center gap-0.5 select-none"
        >
          {onInsertBlockAfter && (
            <button
              type="button"
              aria-label="在下方插入内容块"
              title="在下方插入内容块"
              onClick={(e) => {
                e.stopPropagation();
                onInsertBlockAfter(hovered.index, e.currentTarget.getBoundingClientRect());
              }}
              className="flex h-5 w-5 items-center justify-center rounded-[4px] text-ink-subtle transition-colors hover:bg-hover hover:text-ink"
            >
              <Plus size={12.5} />
            </button>
          )}
          <button
            type="button"
            data-testid="block-drag-handle"
            aria-label="拖动调整块顺序或点击操作块"
            title="拖动调整顺序 · 点击打开块菜单"
            onPointerDown={handlePointerDown}
            onClick={(event) => {
              if (event.detail === 0) setMenuOpenIndex((index) => index === hovered.index ? null : hovered.index);
            }}
            style={{ touchAction: 'none' }}
            className="flex h-5 w-5 cursor-grab items-center justify-center rounded-[4px] text-ink-subtle transition-colors hover:bg-hover hover:text-ink active:cursor-grabbing"
          >
            <GripVertical size={13} />
          </button>

          {activeMenuBlockIndex === hovered.index && (
            <div
              ref={menuRef}
              role="menu"
              aria-label="块操作菜单"
              className="nt-popover absolute left-0 top-7 w-36 py-1 text-xs z-50 select-none"
            >
              <button
                type="button"
                disabled={hovered.index <= 0}
                onClick={() => {
                  moveTopLevelBlock(editor.view, hovered.index, hovered.index - 1);
                  setMenuOpenIndex(null);
                  setHovered(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[var(--nt-hover)] disabled:opacity-40 disabled:pointer-events-none"
              >
                <ArrowUp size={13} />
                <span>上移一块</span>
              </button>
              <button
                type="button"
                disabled={hovered.index >= totalBlocks - 1}
                onClick={() => {
                  moveTopLevelBlock(editor.view, hovered.index, hovered.index + 2);
                  setMenuOpenIndex(null);
                  setHovered(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[var(--nt-hover)] disabled:opacity-40 disabled:pointer-events-none"
              >
                <ArrowDown size={13} />
                <span>下移一块</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  duplicateTopLevelBlock(editor.view, hovered.index);
                  setMenuOpenIndex(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[var(--nt-hover)]"
              >
                <Copy size={13} />
                <span>创建副本</span>
              </button>
              <div className="my-1 border-t border-[var(--nt-line)]" />
              <button
                type="button"
                onClick={() => {
                  deleteTopLevelBlock(editor.view, hovered.index);
                  setMenuOpenIndex(null);
                  setHovered(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 size={13} />
                <span>删除块</span>
              </button>
            </div>
          )}
        </div>
      )}

      {dragState && (
        <>
          {/* Source Block Dim Highlight */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: `${dragState.sourceTop}px`,
              left: `${dragState.sourceLeft}px`,
              width: `${dragState.sourceWidth}px`,
              height: `${dragState.sourceHeight}px`,
              zIndex: 30,
            }}
            className="pointer-events-none rounded-md bg-[var(--nt-accent-soft)] border border-dashed border-[var(--nt-accent)]"
          />

          {/* Magnetic Drop Line Indicator */}
          <div
            data-testid="block-drop-indicator"
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: `${dragState.indicatorTop}px`,
              left: `${dragState.indicatorLeft}px`,
              width: `${dragState.indicatorWidth}px`,
              zIndex: 40,
            }}
            className="pointer-events-none h-[1.5px] bg-[var(--nt-accent)] relative"
          >
            <span className="absolute -left-[3px] -top-[2.25px] w-1.5 h-1.5 rounded-full bg-[var(--nt-accent)]" />
          </div>

          {/* Compact Drag Ghost Pill */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: `${dragState.ghostTop}px`,
              left: `${dragState.ghostLeft}px`,
              zIndex: 50,
            }}
            className="nt-popover pointer-events-none px-3 py-1.5 rounded-[7px] text-[var(--nt-ink)] text-xs font-medium flex items-center gap-2"
          >
            <GripVertical size={12} />
            <span>移动{dragState.label}</span>
          </div>
        </>
      )}
    </>
  );
};
