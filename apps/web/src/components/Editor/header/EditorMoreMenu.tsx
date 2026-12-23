import React from 'react';
import { CheckboxItem as MenuCheckboxItem, ItemIndicator as MenuItemIndicator } from '@radix-ui/react-dropdown-menu';
import {
  Focus,
  Paperclip,
  PanelRight,
  Check,
  Copy,
  CopyPlus,
  Download,
  LayoutTemplate,
  Lock,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pilcrow,
  Printer,
  Star,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui';

export interface EditorMoreMenuProps {
  onOpenAttachments?: () => void;
  onToggleFocusMode?: () => void;
  isFocusMode?: boolean;
  onToggleOutline?: () => void;
  moreButtonRef: React.RefObject<HTMLButtonElement>;
  isFullWidth: boolean;
  showFormattingBar: boolean;
  isLocked: boolean;
  canUnlock: boolean;
  canViewHistory: boolean;
  isEditorReadOnly: boolean;
  isFavorite: boolean;
  readFirstEnabled?: boolean;
  canSaveAsTemplate: boolean;
  canDuplicate: boolean;
  onReadFirstPreferenceChange?: (enabled: boolean) => void;
  onToggleFullWidth: () => void;
  onToggleLockPopover: (e?: React.MouseEvent) => void;
  onUnlock: () => void;
  onToggleFavorite?: () => void;
  onCopyPageLink: () => void;
  onDuplicateDoc?: () => void;
  onToggleFormattingBar: () => void;
  onOpenSaveAsTemplate?: () => void;
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  onTriggerImportMarkdown: () => void;
}

export const EditorMoreMenu: React.FC<EditorMoreMenuProps> = ({
  onOpenAttachments, onToggleFocusMode, isFocusMode, onToggleOutline,
  moreButtonRef,
  isFullWidth,
  showFormattingBar,
  isLocked,
  canUnlock,
  canViewHistory,
  isEditorReadOnly,
  isFavorite,
  readFirstEnabled,
  canSaveAsTemplate,
  canDuplicate,
  onReadFirstPreferenceChange,
  onToggleFullWidth,
  onToggleLockPopover,
  onUnlock,
  onToggleFavorite,
  onCopyPageLink,
  onDuplicateDoc,
  onToggleFormattingBar,
  onOpenSaveAsTemplate,
  onExport,
  onTriggerImportMarkdown,
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button ref={moreButtonRef} variant="ghost" size="icon" aria-label="更多文稿操作" className="noter-docbar-control">
        <MoreHorizontal size={19} aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      align="end"
      className="w-60 max-w-[calc(100vw-1.25rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto"
      data-noter-document-menu
    >
      <DropdownMenuLabel>本页查看</DropdownMenuLabel>
      {onOpenAttachments && (
        <DropdownMenuItem className="min-[390px]:hidden" onSelect={onOpenAttachments}>
          <Paperclip size={16} />文档附件资产
        </DropdownMenuItem>
      )}
      {onToggleOutline && (
        <DropdownMenuItem className="md:hidden" onSelect={onToggleOutline}>
          <PanelRight size={16} />本页大纲与信息
        </DropdownMenuItem>
      )}
      {onToggleFocusMode && (
        <DropdownMenuItem className="md:hidden" onSelect={onToggleFocusMode}>
          <Focus size={16} />{isFocusMode ? '退出专注模式' : '进入专注模式'}
        </DropdownMenuItem>
      )}
      {onReadFirstPreferenceChange && (
        <MenuCheckboxItem
          checked={readFirstEnabled}
          className="noter-docbar-menu-check"
          onCheckedChange={onReadFirstPreferenceChange}
          onSelect={(event) => event.preventDefault()}
        >
          <span className="noter-docbar-menu-indicator"><MenuItemIndicator><Check size={14} /></MenuItemIndicator></span>
          以阅读模式打开文档
        </MenuCheckboxItem>
      )}
      <DropdownMenuItem onSelect={onToggleFullWidth}>
        {isFullWidth ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
        <span>{isFullWidth ? '恢复标准阅读宽度' : '切换宽幅阅读'}</span>
      </DropdownMenuItem>

      <DropdownMenuSeparator />
      <DropdownMenuLabel>文稿操作</DropdownMenuLabel>
      {!isLocked && canViewHistory && (
        <DropdownMenuItem onSelect={() => onToggleLockPopover()}>
          <Lock size={15} aria-hidden="true" /><span>定稿锁定</span>
        </DropdownMenuItem>
      )}
      {isLocked && canUnlock && (
        <DropdownMenuItem onSelect={onUnlock}>
          <Unlock size={15} aria-hidden="true" /><span>解除定稿锁定</span>
        </DropdownMenuItem>
      )}
      {onToggleFavorite && (
        <DropdownMenuItem onSelect={onToggleFavorite}>
          <Star
            size={13}
            className={isFavorite ? 'text-accent fill-accent' : 'text-ink-muted'}
          />
          <span>{isFavorite ? '取消星标收藏' : '加入星标收藏'}</span>
        </DropdownMenuItem>
      )}

      <DropdownMenuItem onSelect={onCopyPageLink}>
        <Copy size={13} className="text-ink-muted" />
        <span>复制页面链接</span>
      </DropdownMenuItem>

      {canDuplicate && onDuplicateDoc && (
        <DropdownMenuItem onSelect={onDuplicateDoc}>
          <CopyPlus size={13} className="text-ink-muted" />
          <span>复制为新页面</span>
        </DropdownMenuItem>
      )}

      {!isEditorReadOnly && (
        <DropdownMenuItem onSelect={onToggleFormattingBar}>
          <Pilcrow size={13} className="text-ink-muted" />
          <span>{showFormattingBar ? '隐藏顶部格式栏' : '显示顶部格式栏'}</span>
        </DropdownMenuItem>
      )}

      {canSaveAsTemplate && onOpenSaveAsTemplate && (
        <DropdownMenuItem onSelect={onOpenSaveAsTemplate}>
          <LayoutTemplate size={13} className="text-ink-muted" />
          <span>存为空间模板</span>
        </DropdownMenuItem>
      )}

      <DropdownMenuSeparator />
      <DropdownMenuLabel>导出与打印</DropdownMenuLabel>
      {(
        [
          { fmt: 'markdown', label: '导出 Markdown', ext: '.md' },
          { fmt: 'html', label: '导出 HTML', ext: '.html' },
          { fmt: 'pdf', label: '导出 PDF', ext: '.pdf' },
          { fmt: 'docx', label: '导出 Word', ext: '.docx' },
        ] as const
      ).map((item) => (
        <DropdownMenuItem
          key={item.fmt}
          onSelect={() => onExport?.(item.fmt)}
          className="justify-between"
        >
          <span className="flex items-center gap-2">
            <Download size={13} className="text-ink-muted" />
            <span>{item.label}</span>
          </span>
          <span className="font-mono-tabular text-[10.5px] text-ink-subtle">
            {item.ext}
          </span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem onSelect={() => window.print()}>
        <Printer size={13} className="text-ink-muted" />
        <span>打印视图</span>
      </DropdownMenuItem>

      {!isEditorReadOnly && (
        <DropdownMenuItem onSelect={onTriggerImportMarkdown}>
          <Upload size={13} className="text-ink-muted" />
          <span>导入 Markdown (.md)</span>
        </DropdownMenuItem>
      )}
    </DropdownMenuContent>
  </DropdownMenu>
);
