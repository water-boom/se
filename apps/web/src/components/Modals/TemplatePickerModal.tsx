import React, { useState, useEffect, useId } from 'react';
import { LayoutTemplate, ArrowRight, Sparkles, Upload, Trash2, Users } from 'lucide-react';
import MarkdownIt from 'markdown-it';
import { generateJSON } from '@tiptap/core';
import { UserRole, WorkspaceTemplateDto } from '@syncnote/shared';
import { KB_TEMPLATES, KbTemplate } from '../../config/kbTemplates';
import { apiClient } from '../../services/apiClient';
import { kbStore } from '../../services/knowledgeBaseStore';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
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
const OFFLINE_TEMPLATES_STORAGE_KEY = 'noter_offline_templates';

function isKbStoreOnline(): boolean {
  const storeAny = kbStore as unknown as { isOnline?: () => boolean };
  if (typeof storeAny.isOnline === 'function') {
    return storeAny.isOnline();
  }
  return Boolean(
    apiClient.getToken() &&
      !kbStore.getIsDemoMode() &&
      (typeof navigator === 'undefined' || navigator.onLine !== false),
  );
}

function readOfflineTemplates(workspaceId?: string): WorkspaceTemplateDto[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WorkspaceTemplateDto =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string') &&
        (!workspaceId || !item.workspaceId || item.workspaceId === workspaceId),
    );
  } catch {
    return [];
  }
}

export function canDeleteWorkspaceTemplate(
  tpl: Pick<WorkspaceTemplateDto, 'createdBy'>,
  role?: UserRole,
  userId?: string,
): boolean {
  if (role === UserRole.ADMIN || role === UserRole.OWNER) return true;
  return role === UserRole.EDITOR && Boolean(userId && tpl.createdBy === userId);
}

export function workspaceTemplateToKbTemplate(tpl: WorkspaceTemplateDto): KbTemplate {
  return {
    id: tpl.id,
    name: tpl.title,
    category: tpl.category || '团队模板',
    description: tpl.description || '团队沉淀的自定义知识模板',
    defaultTitle: tpl.title,
    icon: tpl.icon || 'emblem:folio',
    sections: tpl.creatorName ? [`创建者：${tpl.creatorName}`] : ['团队自定义'],
    initialAst: tpl.contentAst,
    contentMd: '',
  };
}

export function WorkspaceTemplateOriginLink({
  template,
  workspaceId,
}: {
  template: Pick<WorkspaceTemplateDto, 'workspaceId' | 'sourceDocument'>;
  workspaceId?: string;
}) {
  const source = template.sourceDocument;
  if (!source || !workspaceId || workspaceId !== template.workspaceId) return null;
  return (
    <a
      href={buildWorkspacePath(workspaceId, source.id)}
      title="打开来源知识页的当前内容；模板可独立修改"
      className="mx-3.5 mb-3 w-fit max-w-[calc(100%-1.75rem)] truncate rounded text-[11px] text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      来源知识页：{source.title || '未命名知识页'}
    </a>
  );
}

export interface TemplatePickerModalProps {
  isOpen: boolean;
  parentTitle?: string | null;
  isCreating?: boolean;
  workspaceId?: string;
  currentUserRole?: UserRole;
  currentUserId?: string;
  initialCustomTemplates?: WorkspaceTemplateDto[];
  onClose: () => void;
  onSelectTemplate: (template: KbTemplate, customTitle?: string) => void | Promise<void>;
}

export const TemplatePickerModal: React.FC<TemplatePickerModalProps> = ({
  isOpen,
  parentTitle,
  isCreating = false,
  workspaceId,
  currentUserRole,
  currentUserId,
  initialCustomTemplates = [],
  onClose,
  onSelectTemplate,
}) => {
  const [selectedId, setSelectedId] = useState<string>('sop');
  const [customTitle, setCustomTitle] = useState('');
  const [mdFile, setMdFile] = useState<File | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const [customTemplates, setCustomTemplates] = useState<WorkspaceTemplateDto[]>(
    initialCustomTemplates,
  );
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [serverTemplateWorkspace, setServerTemplateWorkspace] = useState<string>();
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);
  const titleInputId = useId();
  const fileInputId = useId();

  const activeWorkspace = kbStore.getActiveWorkspace();
  const resolvedWorkspaceId = workspaceId || activeWorkspace?.id;
  const resolvedRole = currentUserRole ?? activeWorkspace?.role;
  const resolvedUserId = currentUserId ?? apiClient.getCurrentUser()?.id;

  const isImportMode = selectedId === 'import-md';
  const selectedCustomTemplate = selectedId.startsWith('custom:')
    ? customTemplates.find((tpl) => `custom:${tpl.id}` === selectedId) || null
    : null;
  const selectedTemplate = selectedCustomTemplate
    ? workspaceTemplateToKbTemplate(selectedCustomTemplate)
    : KB_TEMPLATES.find((tpl) => tpl.id === selectedId) || KB_TEMPLATES[0];

  useEffect(() => {
    setServerTemplateWorkspace(undefined);
    if (!isOpen) return;
    setSelectedId('sop');
    setCustomTitle('');
    setMdFile(null);
    setPreparing(false);
    setError('');
    setDeletingTemplateId(null);

    if (!resolvedWorkspaceId || !apiClient.getToken() || !isKbStoreOnline()) {
      const offlineTemplates = readOfflineTemplates(resolvedWorkspaceId);
      setCustomTemplates(
        offlineTemplates.length > 0 ? offlineTemplates : initialCustomTemplates,
      );
      setLoadingTemplates(false);
      return;
    }

    let active = true;
    setLoadingTemplates(true);
    apiClient
      .listWorkspaceTemplates(resolvedWorkspaceId)
      .then((list) => {
        if (active) {
          setCustomTemplates(Array.isArray(list) ? list : []);
          setServerTemplateWorkspace(resolvedWorkspaceId);
        }
      })
      .catch(() => {
        if (active) setCustomTemplates([]);
      })
      .finally(() => {
        if (active) setLoadingTemplates(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, resolvedWorkspaceId]);

  const busy = isCreating || preparing;

  const handleDeleteCustomTemplate = async (
    event: React.MouseEvent,
    tpl: WorkspaceTemplateDto,
  ) => {
    event.stopPropagation();
    if (!resolvedWorkspaceId || deletingTemplateId) return;
    setDeletingTemplateId(tpl.id);
    setError('');
    try {
      if (!apiClient.getToken() || !isKbStoreOnline()) {
        if (typeof window !== 'undefined' && window.localStorage) {
          const remaining = readOfflineTemplates().filter((item) => item.id !== tpl.id);
          window.localStorage.setItem(OFFLINE_TEMPLATES_STORAGE_KEY, JSON.stringify(remaining));
        }
        setCustomTemplates((prev) => prev.filter((item) => item.id !== tpl.id));
        if (selectedId === `custom:${tpl.id}`) {
          setSelectedId('sop');
        }
        return;
      }
      await apiClient.deleteWorkspaceTemplate(resolvedWorkspaceId, tpl.id);
      setCustomTemplates((prev) => prev.filter((item) => item.id !== tpl.id));
      if (selectedId === `custom:${tpl.id}`) {
        setSelectedId('sop');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除团队模板失败，请重试');
    } finally {
      setDeletingTemplateId(null);
    }
  };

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

          <ScrollArea
            className="max-h-[380px] overscroll-contain"
            viewportClassName="max-h-[380px] px-5 py-4"
          >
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

            {/* 团队自定义模板 */}
            {(loadingTemplates || customTemplates.length > 0 || resolvedWorkspaceId) && (
              <div className="mt-5 space-y-2.5 border-t border-line pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Users size={13} className="text-accent" aria-hidden="true" />
                    <span>团队自定义模板</span>
                    <Badge variant="neutral" className="px-1.5 py-0 text-[10px]">
                      {customTemplates.length}
                    </Badge>
                  </div>
                  {loadingTemplates && (
                    <span className="text-[11px] text-ink-subtle">加载中…</span>
                  )}
                </div>

                {customTemplates.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {customTemplates.map((tpl) => {
                      const customKey = `custom:${tpl.id}`;
                      const active = selectedId === customKey;
                      const canDelete = canDeleteWorkspaceTemplate(tpl, resolvedRole, resolvedUserId);
                      return (
                        <div
                          key={tpl.id}
                          className={`group relative flex flex-col justify-between rounded-lg border transition-all ${
                            active
                              ? 'border-accent bg-accent-soft/60 shadow-ambient'
                              : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSelectedId(customKey);
                              setError('');
                            }}
                            className="flex w-full flex-1 flex-col justify-between rounded-lg p-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            <div>
                              <div className="mb-2 flex items-center justify-between gap-2 pr-6">
                                <span
                                  className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${
                                    active
                                      ? 'border-accent-border bg-accent-soft text-accent'
                                      : 'border-line bg-subtle text-ink-muted'
                                  }`}
                                >
                                  <DocEmblemIcon icon={tpl.icon || 'emblem:folio'} size={15} />
                                </span>
                                <Badge variant={active ? 'accent' : 'neutral'} className="text-[10.5px]">
                                  {tpl.category || '团队模板'}
                                </Badge>
                              </div>
                              <div className="text-[13.5px] font-semibold text-ink">{tpl.title}</div>
                              <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-ink-muted">
                                {tpl.description || '团队沉淀的自定义知识模板'}
                              </p>
                            </div>

                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-line/70 pt-2 text-[10.5px] text-ink-subtle">
                              <span>创建者：{tpl.creatorName || '团队成员'}</span>
                            </div>
                          </button>

                          {serverTemplateWorkspace && serverTemplateWorkspace === resolvedWorkspaceId && (
                            <WorkspaceTemplateOriginLink template={tpl} workspaceId={serverTemplateWorkspace} />
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={(e) => void handleDeleteCustomTemplate(e, tpl)}
                              disabled={deletingTemplateId === tpl.id}
                              aria-label={`删除团队模板 ${tpl.title}`}
                              title="删除团队模板"
                              className="absolute right-2.5 top-2.5 rounded p-1 text-ink-subtle transition-colors hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-40 dark:hover:text-rose-400"
                            >
                              <Trash2 size={12.5} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : !loadingTemplates ? (
                  <p className="rounded-md border border-dashed border-line bg-surface px-3 py-2.5 text-[11.5px] text-ink-subtle">
                    暂无团队自定义模板，可在文档右上角菜单中将常用页面「保存为模板」。
                  </p>
                ) : null}
              </div>
            )}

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
