import React, { useState, useEffect, useId } from 'react';
import { LayoutTemplate, ArrowRight, Sparkles, Upload } from 'lucide-react';
import MarkdownIt from 'markdown-it';
import { generateJSON } from '@tiptap/core';
import { KB_TEMPLATES, KbTemplate } from '../../config/kbTemplates';
import { buildContentExtensions } from '../Editor/extensions';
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

const mdParser = new MarkdownIt({ html: false, breaks: true });

export interface TemplatePickerModalProps {
  isOpen: boolean;
  parentTitle?: string | null;
  isCreating?: boolean;
  onClose: () => void;
  onSelectTemplate: (template: KbTemplate, customTitle?: string) => void | Promise<void>;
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
  const [mdFile, setMdFile] = useState<File | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const titleInputId = useId();
  const fileInputId = useId();

  const isImportMode = selectedId === 'import-md';
  const selectedTemplate =
    KB_TEMPLATES.find((tpl) => tpl.id === selectedId) || KB_TEMPLATES[0];

  useEffect(() => {
    if (isOpen) {
      setSelectedId('sop');
      setCustomTitle('');
      setMdFile(null);
      setPreparing(false);
      setError('');
    }
  }, [isOpen]);

  const busy = isCreating || preparing;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');

    if (isImportMode) {
      if (!mdFile) {
        setError('请先选择需要导入的 Markdown 文件');
        return;
      }
      setPreparing(true);
      try {
        const text = await mdFile.text();
        if (!text.trim()) {
          throw new Error('所选 Markdown 文件内容为空');
        }
        const initialAst = generateJSON(mdParser.render(text), buildContentExtensions());
        const fileBaseName = mdFile.name.replace(/\.(md|markdown)$/i, '').trim();
        await onSelectTemplate(
          {
            id: 'import-md',
            name: '导入 Markdown',
            category: '文件导入',
            description: '从本地 Markdown 文件解析导入结构化页面',
            defaultTitle: fileBaseName || '导入知识页',
            icon: 'emblem:folio',
            sections: ['正文解析'],
            initialAst,
            contentMd: text,
          },
          customTitle.trim() || fileBaseName || '导入知识页',
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : '导入 Markdown 失败，请重试');
      } finally {
        setPreparing(false);
      }
      return;
    }

    await onSelectTemplate(selectedTemplate, customTitle.trim() || undefined);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-2xl overflow-hidden p-0">
        <div className="border-b border-line bg-surface px-5 py-4 pr-12">
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <LayoutTemplate size={14} aria-hidden="true" />
            <span>团队知识模板与导入中心</span>
          </div>
          <DialogTitle className="mt-1 text-base font-semibold text-ink">
            {parentTitle ? `在「${parentTitle}」下新建章节` : '从团队模板或 Markdown 新建知识页'}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-ink-muted">
            按标准化结构沉淀规范、方案与复盘记录，或直接导入本地 `.md` 文档并生成协作页面。
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col">
          <div className="border-b border-line bg-canvas px-5 py-3">
            <label
              htmlFor={titleInputId}
              className="mb-1.5 block text-xs font-medium text-ink-muted"
            >
              页面标题（留空则使用模板默认标题或导入文件名）
            </label>
            <Input
              id={titleInputId}
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder={
                isImportMode
                  ? '例如：项目上线检查清单（默认读取文件名）'
                  : `例如：${selectedTemplate.defaultTitle}`
              }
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
                    onClick={() => {
                      setSelectedId(tpl.id);
                      setError('');
                    }}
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

              {/* Import Markdown Option */}
              <button
                type="button"
                aria-pressed={isImportMode}
                onClick={() => {
                  setSelectedId('import-md');
                  setError('');
                }}
                className={`group flex flex-col justify-between rounded-lg border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isImportMode
                    ? 'border-accent bg-accent-soft/60 shadow-ambient'
                    : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
                }`}
              >
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${
                        isImportMode
                          ? 'border-accent-border bg-accent-soft text-accent'
                          : 'border-line bg-subtle text-ink-muted'
                      }`}
                    >
                      <Upload size={15} />
                    </span>
                    <Badge variant={isImportMode ? 'accent' : 'neutral'} className="text-[10.5px]">
                      本地导入
                    </Badge>
                  </div>
                  <div className="text-[13.5px] font-semibold text-ink">导入 Markdown (.md)</div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-ink-muted">
                    从本地 `.md` / `.markdown` 文件解析标题、表格、任务列表并转为在线协作页面。
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap gap-1 border-t border-line/70 pt-2">
                  <span className="rounded bg-subtle px-1.5 py-0.5 text-[10px] text-ink-subtle">
                    自动转换 AST
                  </span>
                  <span className="rounded bg-subtle px-1.5 py-0.5 text-[10px] text-ink-subtle">
                    保留标题与列表
                  </span>
                </div>
              </button>
            </div>

            {isImportMode && (
              <div className="mt-3 rounded-lg border border-line bg-subtle/60 p-3">
                <label
                  htmlFor={fileInputId}
                  className="mb-1.5 block text-xs font-medium text-ink"
                >
                  选择本地 Markdown 文件（.md / .markdown）
                </label>
                <input
                  id={fileInputId}
                  type="file"
                  accept=".md,.markdown,text/markdown"
                  onChange={(event) => {
                    setMdFile(event.target.files?.[0] || null);
                    setError('');
                  }}
                  className="block w-full text-xs text-ink-muted file:mr-3 file:rounded-md file:border file:border-line-strong file:bg-surface file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink hover:file:bg-hover"
                />
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="mt-3 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400"
              >
                {error}
              </p>
            )}
          </ScrollArea>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-sidebar px-5 py-3">
            <div className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">
              <Sparkles size={13} className="text-accent" aria-hidden="true" />
              <span>
                已选择：
                <strong className="font-medium text-ink">
                  {isImportMode ? '导入 Markdown (.md)' : selectedTemplate.name}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
                取消
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={busy || (isImportMode && !mdFile)}
              >
                <span>{busy ? '处理中…' : isImportMode ? '导入并创建' : '使用此模板创建'}</span>
                <ArrowRight size={13} />
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
