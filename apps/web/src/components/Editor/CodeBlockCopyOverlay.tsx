import React from 'react';
import { Code } from 'lucide-react';
import type { HoveredCodePre } from './hooks/useCodeBlockHover';

export interface CodeBlockCopyOverlayProps {
  hoveredCodePre: HoveredCodePre | null;
  copiedCodeSuccess: boolean;
  onCopy: () => void;
}

export const CodeBlockCopyOverlay: React.FC<CodeBlockCopyOverlayProps> = ({
  hoveredCodePre,
  copiedCodeSuccess,
  onCopy,
}) => {
  if (!hoveredCodePre) return null;

  return (
    <button
      type="button"
      aria-label="复制代码块"
      style={{
        position: 'fixed',
        top: `${hoveredCodePre.top}px`,
        right: `${hoveredCodePre.right}px`,
        zIndex: 40,
      }}
      onClick={onCopy}
      className="code-floating-copy-btn px-2.5 py-1 rounded-md bg-surface/95 hover:bg-hover text-ink text-xs font-mono shadow-ambient border border-line-strong backdrop-blur-sm flex items-center gap-1.5 transition-colors"
    >
      {copiedCodeSuccess ? (
        <span className="text-status-ready font-sans font-medium">已复制 ✓</span>
      ) : (
        <>
          <Code size={12} className="text-ink-subtle" />
          <span>复制代码</span>
        </>
      )}
    </button>
  );
};
