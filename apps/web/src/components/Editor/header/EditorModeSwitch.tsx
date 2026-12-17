import React from 'react';
import { Eye, Pencil } from 'lucide-react';
import { Button } from '../../ui';

export interface EditorModeSwitchProps {
  isViewOnlyMode: boolean;
  onToggleViewOnlyMode: (readOnly: boolean) => void;
}

export const EditorModeSwitch: React.FC<EditorModeSwitchProps> = ({
  isViewOnlyMode,
  onToggleViewOnlyMode,
}) => (
  <div role="group" aria-label="文档读写模式">
    <Button
      type="button"
      variant="default"
      size="sm"
      onClick={() => onToggleViewOnlyMode(!isViewOnlyMode)}
      aria-label={isViewOnlyMode ? '进入编辑模式' : '完成编辑'}
      title={isViewOnlyMode ? '进入编辑模式 (Ctrl/⌘+E)' : '返回阅读模式 (Ctrl/⌘+E)'}
      data-noter-primary-action={isViewOnlyMode ? 'edit' : 'finish'}
      className="noter-docbar-control noter-docbar-primary"
    >
      {isViewOnlyMode ? <Pencil size={15} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      <span className="noter-docbar-label">{isViewOnlyMode ? '编辑' : '完成编辑'}</span>
    </Button>
  </div>
);
