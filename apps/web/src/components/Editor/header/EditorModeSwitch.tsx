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
      variant={isViewOnlyMode ? 'outline' : 'subtle'}
      size="sm"
      onClick={() => onToggleViewOnlyMode(!isViewOnlyMode)}
      aria-label={isViewOnlyMode ? '进入编辑模式' : '切换只读模式'}
      title="切换阅读 / 编辑模式 (Ctrl+E)"
      className="noter-docbar-control"
    >
      {isViewOnlyMode ? <Pencil size={15} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      <span className="noter-docbar-label">{isViewOnlyMode ? '编辑' : '阅读'}</span>
    </Button>
  </div>
);
