import React from 'react';
import {
  Eye,
  Focus,
  Link2,
  Lock,
  Maximize2,
  Minimize2,
  Pencil,
  Pilcrow,
} from 'lucide-react';
import { cn } from '../../lib/utils';

export interface EditorStatusBarProps {
  charCount: number;
  isLocked: boolean;
  isEditorReadOnly: boolean;
  showFormattingBar: boolean;
  isFullWidth: boolean;
  isFocusMode: boolean;
  onToggleFormattingBar: () => void;
  onToggleFullWidth: () => void;
  onToggleFocusMode?: () => void;
  onCopyPageLink: () => void;
}

export const EditorStatusBar: React.FC<EditorStatusBarProps> = ({
  charCount,
  isLocked,
  isEditorReadOnly,
  showFormattingBar,
  isFullWidth,
  isFocusMode,
  onToggleFormattingBar,
  onToggleFullWidth,
  onToggleFocusMode,
  onCopyPageLink,
}) => {
  const estimatedMins = Math.max(1, Math.ceil(charCount / 350));
  const modeLabel = isLocked ? '已定稿只读' : isEditorReadOnly ? '阅读模式' : '协同编辑';

  return (
    <footer className="noter-statusbar print:hidden" aria-label="文档状态与快捷工具">
      <div className="noter-statusbar-group">
        <span className={cn('noter-statusbar-mode', isLocked && 'text-accent-deep')}>
          {isLocked ? (
            <Lock size={12} aria-hidden="true" />
          ) : isEditorReadOnly ? (
            <Eye size={12} aria-hidden="true" />
          ) : (
            <Pencil size={12} aria-hidden="true" />
          )}
          <span>{modeLabel}</span>
        </span>
        <span className="noter-statusbar-sep" aria-hidden="true" />
        <span className="noter-statusbar-stat font-mono-tabular">
          {charCount.toLocaleString()} 字
          <span className="noter-statusbar-readtime"> · 约 {estimatedMins} 分钟</span>
        </span>
      </div>

      <div className="noter-statusbar-actions">
        {!isEditorReadOnly && (
          <button
            type="button"
            className="noter-statusbar-btn"
            aria-label={showFormattingBar ? '隐藏顶部格式栏' : '显示顶部格式栏'}
            aria-pressed={showFormattingBar}
            title={showFormattingBar ? '隐藏顶部格式栏' : '显示顶部格式栏'}
            onClick={onToggleFormattingBar}
          >
            <Pilcrow size={12} aria-hidden="true" />
            <span className="noter-statusbar-btn-label">格式栏</span>
          </button>
        )}
        <button
          type="button"
          className="noter-statusbar-btn"
          aria-label={isFullWidth ? '恢复标准阅读宽度' : '切换宽幅阅读'}
          aria-pressed={isFullWidth}
          title={isFullWidth ? '恢复标准阅读宽度' : '切换宽幅阅读'}
          onClick={onToggleFullWidth}
        >
          {isFullWidth ? (
            <Minimize2 size={12} aria-hidden="true" />
          ) : (
            <Maximize2 size={12} aria-hidden="true" />
          )}
          <span className="noter-statusbar-btn-label">{isFullWidth ? '标准' : '宽幅'}</span>
        </button>
        {onToggleFocusMode && (
          <button
            type="button"
            className="noter-statusbar-btn"
            aria-label={isFocusMode ? '退出专注模式' : '进入专注模式'}
            aria-pressed={isFocusMode}
            title={isFocusMode ? '退出专注模式 (Ctrl+.)' : '进入专注模式 (Ctrl+.)'}
            onClick={onToggleFocusMode}
          >
            <Focus size={12} aria-hidden="true" />
            <span className="noter-statusbar-btn-label">专注</span>
          </button>
        )}
        <button
          type="button"
          className="noter-statusbar-btn"
          aria-label="复制页面链接"
          title="复制页面链接"
          onClick={onCopyPageLink}
        >
          <Link2 size={12} aria-hidden="true" />
          <span className="noter-statusbar-btn-label">复制链接</span>
        </button>
      </div>
    </footer>
  );
};
