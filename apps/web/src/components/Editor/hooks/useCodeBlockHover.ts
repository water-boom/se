import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { copyTextToClipboard } from '../../../lib/clipboard';

const COPY_FEEDBACK_DURATION_MS = 1500;

export interface HoveredCodePre {
  pre: HTMLPreElement;
  top: number;
  right: number;
  code: string;
}

export function useCodeBlockHover(scrollContainerRef: React.RefObject<HTMLDivElement>) {
  const [hoveredCodePre, setHoveredCodePre] = useState<HoveredCodePre | null>(null);
  const [copiedCodeSuccess, setCopiedCodeSuccess] = useState(false);

  useEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!hoveredCodePre || !scroller) return;
    const syncRect = () => {
      const pre = hoveredCodePre.pre;
      if (!pre.isConnected) {
        setHoveredCodePre(null);
        return;
      }
      const rect = pre.getBoundingClientRect();
      if (rect.bottom < 80 || rect.top > window.innerHeight - 24) {
        setHoveredCodePre(null);
        return;
      }
      setHoveredCodePre((prev) =>
        prev && prev.pre === pre
          ? {
              ...prev,
              top: Math.max(60, rect.top + 8),
              right: Math.max(12, window.innerWidth - rect.right + 8),
            }
          : prev,
      );
    };
    scroller.addEventListener('scroll', syncRect, { passive: true });
    window.addEventListener('resize', syncRect, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', syncRect);
      window.removeEventListener('resize', syncRect);
    };
  }, [hoveredCodePre?.pre, scrollContainerRef]);

  const handleEditorMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement;
      const pre = target.closest('pre') as HTMLPreElement | null;
      if (pre && pre.closest('.ProseMirror')) {
        if (hoveredCodePre?.pre === pre) return;
        const rect = pre.getBoundingClientRect();
        const codeEl = pre.querySelector('code');
        setHoveredCodePre({
          pre,
          top: Math.max(60, rect.top + 8),
          right: Math.max(12, window.innerWidth - rect.right + 8),
          code: codeEl?.textContent || pre.textContent || '',
        });
      } else if (hoveredCodePre && !target.closest('.code-floating-copy-btn')) {
        setHoveredCodePre(null);
      }
    },
    [hoveredCodePre],
  );

  const handleCopyHoveredCode = useCallback(async () => {
    if (!hoveredCodePre) return;
    const copied = await copyTextToClipboard(hoveredCodePre.code);
    if (!copied) {
      toast.error('复制代码失败，请手动全选复制');
      return;
    }
    setCopiedCodeSuccess(true);
    setTimeout(() => setCopiedCodeSuccess(false), COPY_FEEDBACK_DURATION_MS);
  }, [hoveredCodePre]);

  return {
    hoveredCodePre,
    copiedCodeSuccess,
    handleEditorMouseMove,
    handleCopyHoveredCode,
  };
}
