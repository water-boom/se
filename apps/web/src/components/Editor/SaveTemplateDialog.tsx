import React from 'react';
import { kbStore } from '../../services/knowledgeBaseStore';
import { SAVE_TEMPLATE_CATEGORIES } from './hooks/useSaveAsTemplate';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '../ui';

export interface SaveTemplateDialogProps {
  open: boolean;
  savingTemplate: boolean;
  templateTitle: string;
  templateCategory: string;
  templateDescription: string;
  saveTemplateError: string;
  onOpenChange: (open: boolean) => void;
  onTitleChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
}

export const SaveTemplateDialog: React.FC<SaveTemplateDialogProps> = ({
  open,
  savingTemplate,
  templateTitle,
  templateCategory,
  templateDescription,
  saveTemplateError,
  onOpenChange,
  onTitleChange,
  onCategoryChange,
  onDescriptionChange,
  onSubmit,
}) => (
  <Dialog open={open} onOpenChange={(next) => !savingTemplate && onOpenChange(next)}>
    <DialogContent className="max-w-md overflow-hidden rounded-xl bg-surface p-0">
      <div className="border-b border-line bg-surface px-5 py-4 pr-10">
        <DialogTitle className="text-sm font-semibold text-ink">存为空间模板</DialogTitle>
        <DialogDescription className="mt-1 text-xs text-ink-muted">
          {kbStore.isOnline()
            ? '使用已保存的正文创建独立空间模板。空间成员可使用模板，打开来源页仍需原文档权限。请确认正文适合在此空间复用。'
            : '将当前正文保存为仅此浏览器可用的体验模板。'}
        </DialogDescription>
      </div>
      <form onSubmit={onSubmit} className="space-y-3.5 p-5">
        <div className="space-y-1.5">
          <label htmlFor="save-tpl-title" className="block text-xs font-medium text-ink-muted">
            模板名称
          </label>
          <Input
            id="save-tpl-title"
            type="text"
            maxLength={80}
            value={templateTitle}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="输入模板名称"
            disabled={savingTemplate}
            className="h-9"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="save-tpl-category" className="block text-xs font-medium text-ink-muted">
            模板分类
          </label>
          <Select
            value={templateCategory}
            onValueChange={onCategoryChange}
            disabled={savingTemplate}
          >
            <SelectTrigger id="save-tpl-category" className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SAVE_TEMPLATE_CATEGORIES.map((cat) => (
                <SelectItem key={cat} value={cat} className="text-xs">
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="save-tpl-desc" className="block text-xs font-medium text-ink-muted">
            适用场景描述（可选）
          </label>
          <Textarea
            id="save-tpl-desc"
            rows={2}
            maxLength={240}
            value={templateDescription}
            onChange={(e) => onDescriptionChange(e.target.value)}
            placeholder="简要说明何时使用该模板及包含的章节结构"
            disabled={savingTemplate}
            className="resize-none"
          />
        </div>

        {saveTemplateError && (
          <p role="alert" className="rounded-md border border-status-danger/30 bg-status-danger/10 px-3 py-2 text-xs text-status-danger">
            {saveTemplateError}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={savingTemplate}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button type="submit" variant="accent" size="sm" disabled={savingTemplate}>
            {savingTemplate ? '保存中…' : '保存为空间模板'}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
);
