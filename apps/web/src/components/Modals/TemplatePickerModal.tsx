import React, { useState, useEffect, useId } from 'react';
import { LayoutTemplate, ArrowRight, Sparkles } from 'lucide-react';
import { KB_TEMPLATES, KbTemplate } from '../../config/kbTemplates';
import { DocEmblemIcon } from '../Editor/emblems';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Badge,
  Button,
  Input,
  ScrollArea,
} from '../ui';

export interface TemplatePickerModalProps {
  isOpen: boolean;
  parentTitle?: string | null;
  isCreating?: boolean;
  onClose: () => void;
  onSelectTemplate: (template: KbTemplate, customTitle?: string) => void;
}

export const TemplatePickerModal: React.FC<TemplatePickerModalProps> = ({
  isOpen,
  parentTitle,
  isCreating = false,
  onClose,
  onSelectTemplate,
}) => {
  const [selectedId, setSelectedId] = useState<string>('sop');
  const [customTitle, setCustomTitle] = useState('');
  const titleInputId = useId();

  const selectedTemplate =
    KB_TEMPLATES.find((tpl) => tpl.id === selectedId) || KB_TEMPLATES[0];

  useEffect(() => {
    if (isOpen) {
      setSelectedId('sop');
      setCustomTitle('');
    }
  }, [isOpen]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isCreating) return;
    onSelectTemplate(selectedTemplate, customTitle.trim() || undefined);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl overflow-hidden p-0">
        <div className="border-b border-line bg-surface px-5 py-4 pr-12">
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <LayoutTemplate size={14} aria-hidden="true" />
            <span>团队知识模板中心</span>
          </div>
          <DialogTitle className="mt-1 text-base font-semibold text-ink">
            {parentTitle ? `在「${parentTitle}」下从模板新建章节` : '从团队模板新建知识页面'}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-ink-muted">
            按标准化结构沉淀规范、设计方案与复盘记录，减少重复排版与信息遗漏。
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col">
          <div className="border-b border-line bg-canvas px-5 py-3">
            <label
              htmlFor={titleInputId}
              className="mb-1.5 block text-xs font-medium text-ink-muted"
            >
              页面标题（留空则使用所选模板默认标题）
            </label>
            <Input
              id={titleInputId}
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder={`例如：${selectedTemplate.defaultTitle}`}
              maxLength={200}
            />
          </div>

          <ScrollArea className="max-h-[380px] overscroll-contain px-5 py-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {KB_TEMPLATES.map((tpl) => {
                const active = tpl.id === selectedId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedId(tpl.id)}
                    className={`group flex flex-col justify-between rounded-lg border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      active
                        ? 'border-accent bg-accent-soft/60 shadow-ambient'
                        : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
                    }`}
                  >
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${
                            active
                              ? 'border-accent-border bg-accent-soft text-accent'
                              : 'border-line bg-subtle text-ink-muted'
                          }`}
                        >
                          <DocEmblemIcon icon={tpl.icon} size={15} />
                        </span>
                        <Badge variant={active ? 'accent' : 'neutral'} className="text-[10.5px]">
                          {tpl.category}
                        </Badge>
                      </div>
                      <div className="text-[13.5px] font-semibold text-ink">{tpl.name}</div>
                      <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-ink-muted">
                        {tpl.description}
                      </p>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1 border-t border-line/70 pt-2">
                      {tpl.sections.map((sec) => (
                        <span
                          key={sec}
                          className="rounded bg-subtle px-1.5 py-0.5 text-[10px] text-ink-subtle"
                        >
                          {sec}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </ScrollArea>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-sidebar px-5 py-3">
            <div className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">
              <Sparkles size={13} className="text-accent" aria-hidden="true" />
              <span>
                已选模板：<strong className="font-medium text-ink">{selectedTemplate.name}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                取消
              </Button>
              <Button type="submit" variant="accent" disabled={isCreating}>
                <span>{isCreating ? '创建中…' : '使用此模板创建'}</span>
                <ArrowRight size={13} />
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
