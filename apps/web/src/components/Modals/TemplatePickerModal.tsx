import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Check, FilePlus2, LayoutTemplate, Trash2, Upload, X } from 'lucide-react';
import MarkdownIt from 'markdown-it';
import { generateJSON } from '@tiptap/core';
import { UserRole, type WorkspaceTemplateDto } from '@syncnote/shared';
import { KB_TEMPLATES, type KbTemplate } from '../../config/kbTemplates';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { cn } from '../../lib/utils';
import { apiClient } from '../../services/apiClient';
import { kbStore } from '../../services/knowledgeBaseStore';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
import { buildContentExtensions } from '../Editor/extensions';
import { DocEmblemIcon } from '../Editor/emblems';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from '../ui';

const mdParser = new MarkdownIt({ html: false, breaks: true });
const OFFLINE_TEMPLATES_STORAGE_KEY = 'noter_offline_templates';
const DEFAULT_TEMPLATE_ID = 'sop';
const NO_TEMPLATES: WorkspaceTemplateDto[] = [];

function readOfflineTemplates(workspaceId?: string): WorkspaceTemplateDto[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(OFFLINE_TEMPLATES_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WorkspaceTemplateDto =>
        Boolean(
          item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string',
        ) &&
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
      className="inline-flex w-fit max-w-full items-start gap-1.5 rounded-md text-[13px] font-medium text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span className="min-w-0 break-words">来源知识页：{source.title || '未命名知识页'}</span>
      <ArrowUpRight size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
    </a>
  );
}

type PreviewNode = { type?: string; text?: string; content?: PreviewNode[] };

/** Read the actual draft AST, not the template metadata (which can differ from its contents). */
export function summarizeTemplateContent(ast?: PreviewNode) {
  const headings: string[] = [];
  let lead = '';
  let visited = 0;
  const plain = (node: PreviewNode): string => {
    let text = '';
    let budget = 160;
    const walk = (item: PreviewNode, depth: number) => {
      if (!item || --budget < 0 || depth >= 16 || text.length >= 200) return;
      if (typeof item.text === 'string') text += item.text.slice(0, 200 - text.length);
      if (Array.isArray(item.content))
        for (const child of item.content) {
          if (budget < 0 || text.length >= 200) break;
          walk(child, depth + 1);
        }
    };
    walk(node, 0);
    return text;
  };
  const traverse = (node?: PreviewNode, depth = 0) => {
    if (!node || ++visited > 160 || depth >= 12 || (headings.length >= 6 && lead)) return;
    if (node.type === 'heading' && headings.length < 6) {
      const label = plain(node).trim().slice(0, 80);
      if (label) headings.push(label);
      return;
    }
    if ((node.type === 'paragraph' || node.type === 'blockquote') && !lead) {
      lead = plain(node).trim().slice(0, 130);
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        if (visited >= 160 || (headings.length >= 6 && lead)) break;
        traverse(child, depth + 1);
      }
    }
  };
  traverse(ast);
  return { headings, lead };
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

function TemplateOption({
  name,
  detail,
  icon,
  selected,
  disabled,
  onSelect,
  trailing,
}: {
  name: string;
  detail: string;
  icon: ReactNode;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  trailing?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-center gap-0.5">
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        disabled={disabled}
        className={cn(
          'flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-md border px-2 py-1.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
          selected
            ? 'border-accent-border bg-accent-soft text-accent'
            : 'border-transparent text-ink hover:bg-hover',
        )}
      >
        <span
          className={cn(
            'grid h-7 w-7 shrink-0 place-items-center rounded-md',
            selected ? 'bg-surface' : 'bg-subtle text-ink-muted',
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="break-words text-[13px] font-semibold leading-snug">{name}</div>
          <p className="text-xs leading-snug text-ink-muted">{detail}</p>
        </div>
        {selected && <Check size={15} className="shrink-0" aria-hidden="true" />}
      </button>
      {trailing}
    </li>
  );
}

export function TemplatePickerModal({
  isOpen,
  parentTitle,
  isCreating = false,
  workspaceId,
  currentUserRole,
  currentUserId,
  initialCustomTemplates = NO_TEMPLATES,
  onClose,
  onSelectTemplate,
}: TemplatePickerModalProps) {
  const activeWorkspace = kbStore.getActiveWorkspace();
  const resolvedWorkspaceId = workspaceId || activeWorkspace?.id;
  const resolvedRole = currentUserRole ?? activeWorkspace?.role;
  const resolvedUserId = currentUserId ?? apiClient.getCurrentUser()?.id;
  const online = Boolean(resolvedWorkspaceId && apiClient.getToken() && kbStore.isOnline());
  const canCreate = Boolean(resolvedWorkspaceId && resolvedRole !== UserRole.VIEWER);
  const scopeKey = JSON.stringify([resolvedWorkspaceId ?? null, resolvedUserId ?? null]);

  const [selectedId, setSelectedId] = useState(DEFAULT_TEMPLATE_ID);
  const [customTitle, setCustomTitle] = useState('');
  const [mdFile, setMdFile] = useState<File | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    scope: string;
    templates: WorkspaceTemplateDto[];
    server: boolean;
    error?: string;
  }>();
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceTemplateDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const submitRef = useRef(false);
  const deleteRef = useRef(false);
  const currentScope = useRef(scopeKey);
  const deleteHeadingRef = useRef<HTMLParagraphElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  currentScope.current = scopeKey;

  const titleInputId = useId();
  const fileInputId = useId();
  const deletePromptId = useId();
  const catalogKey = JSON.stringify([scopeKey, attempt, online]);
  const matchingCatalog = loaded?.scope === catalogKey ? loaded : undefined;
  const customTemplates =
    matchingCatalog?.templates ??
    (online
      ? NO_TEMPLATES
      : initialCustomTemplates.filter(
          (item) => !resolvedWorkspaceId || item.workspaceId === resolvedWorkspaceId,
        ));
  const loadingTemplates = Boolean(online && !matchingCatalog);
  const isImportMode = selectedId === 'import-md';
  const selectedCustomTemplate = selectedId.startsWith('custom:')
    ? customTemplates.find((tpl) => `custom:${tpl.id}` === selectedId)
    : undefined;
  const selectedTemplate = selectedCustomTemplate
    ? workspaceTemplateToKbTemplate(selectedCustomTemplate)
    : KB_TEMPLATES.find((tpl) => tpl.id === selectedId) || KB_TEMPLATES[0];
  const summary = useMemo(
    () => summarizeTemplateContent(selectedTemplate.initialAst),
    [selectedTemplate.initialAst],
  );

  useEffect(() => {
    if (!isOpen) return;
    setSelectedId(DEFAULT_TEMPLATE_ID);
    setCustomTitle('');
    setMdFile(null);
    setError('');
    setDeleteTarget(null);
  }, [isOpen, scopeKey]);

  useEffect(() => {
    if (!isOpen) return;
    if (!online || !resolvedWorkspaceId) {
      const local = readOfflineTemplates(resolvedWorkspaceId);
      setLoaded({
        scope: catalogKey,
        templates: local.length
          ? local
          : initialCustomTemplates.filter(
              (item) => !resolvedWorkspaceId || item.workspaceId === resolvedWorkspaceId,
            ),
        server: false,
      });
      return;
    }
    let active = true;
    void apiClient
      .listWorkspaceTemplates(resolvedWorkspaceId)
      .then((list) => {
        if (!Array.isArray(list)) throw new Error('模板列表响应不完整');
        if (active)
          setLoaded({
            scope: catalogKey,
            templates: list.filter((item) => item.workspaceId === resolvedWorkspaceId),
            server: true,
          });
      })
      .catch((reason: unknown) => {
        if (active)
          setLoaded({
            scope: catalogKey,
            templates: [],
            server: false,
            error: formatApiErrorMessage(reason, '无法读取团队模板'),
          });
      });
    return () => {
      active = false;
    };
  }, [isOpen, online, resolvedWorkspaceId, catalogKey, initialCustomTemplates]);

  useEffect(() => {
    if (deleteTarget) deleteHeadingRef.current?.focus();
  }, [deleteTarget]);

  const busy = isCreating || preparing || deleting;
  const missingSelection = selectedId.startsWith('custom:') && !selectedCustomTemplate;

  function selectTemplate(id: string) {
    setSelectedId(id);
    setError('');
    setDeleteTarget(null);
  }

  const handleDelete = async () => {
    const tpl = deleteTarget;
    if (
      !tpl ||
      !resolvedWorkspaceId ||
      deleteRef.current ||
      !canDeleteWorkspaceTemplate(tpl, resolvedRole, resolvedUserId)
    )
      return;
    deleteRef.current = true;
    setDeleting(true);
    setError('');
    try {
      if (online) {
        const result = await apiClient.deleteWorkspaceTemplate(resolvedWorkspaceId, tpl.id);
        if (!result.success) throw new Error('服务端未确认删除');
      } else {
        const remaining = readOfflineTemplates().filter(
          (item) => item.id !== tpl.id || item.workspaceId !== tpl.workspaceId,
        );
        window.localStorage.setItem(OFFLINE_TEMPLATES_STORAGE_KEY, JSON.stringify(remaining));
      }
      if (currentScope.current !== scopeKey) return;
      setLoaded((prev) => ({
        scope: catalogKey,
        templates: (prev?.scope === catalogKey ? prev.templates : customTemplates).filter(
          (item) => item.id !== tpl.id,
        ),
        server: online,
      }));
      if (selectedId === `custom:${tpl.id}`) setSelectedId(DEFAULT_TEMPLATE_ID);
      setDeleteTarget(null);
    } catch (reason) {
      if (currentScope.current === scopeKey)
        setError(formatApiErrorMessage(reason, '删除团队模板失败，请重试'));
    } finally {
      deleteRef.current = false;
      setDeleting(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || submitRef.current || !canCreate || missingSelection || deleteTarget) return;
    setError('');
    if (isImportMode && !mdFile) return;
    submitRef.current = true;
    setPreparing(true);
    try {
      if (isImportMode && mdFile) {
        const contentMd = await mdFile.text();
        if (!contentMd.trim()) throw new Error('所选 Markdown 文件内容为空，请另选文件');
        if (currentScope.current !== scopeKey) return;
        const initialAst = generateJSON(mdParser.render(contentMd), buildContentExtensions());
        const defaultTitle = mdFile.name.replace(/\.(md|markdown)$/i, '').trim() || '导入知识页';
        await onSelectTemplate(
          {
            id: 'import-md',
            name: '导入 Markdown',
            category: '文件导入',
            description: '从本地 Markdown 文件生成知识页',
            defaultTitle,
            icon: 'emblem:folio',
            sections: [],
            initialAst,
            contentMd,
          },
          customTitle.trim() || defaultTitle,
        );
        return;
      }
      await onSelectTemplate(selectedTemplate, customTitle.trim() || undefined);
    } catch (reason) {
      if (currentScope.current === scopeKey)
        setError(formatApiErrorMessage(reason, isImportMode ? '导入未完成，请重试' : '创建未完成，请重试'));
    } finally {
      submitRef.current = false;
      setPreparing(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="flex max-h-[min(770px,calc(100dvh-2rem))] w-[calc(100vw-1rem)] max-w-[820px] flex-col overflow-hidden rounded-lg bg-surface p-0">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-accent-soft text-accent"
              aria-hidden="true"
            >
              <LayoutTemplate size={16} />
            </span>
            <div className="min-w-0">
              <DialogTitle className="break-words text-[16px] font-semibold text-ink">
                按模板创建页面
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs text-ink-muted">
                {parentTitle
                  ? `新页面将建在「${parentTitle}」下面。`
                  : '选择模板、空白页或导入文件。套用后得到一份可独立编辑的页面。'}
              </DialogDescription>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} disabled={busy} aria-label="关闭模板中心">
            <X size={16} aria-hidden="true" />
          </Button>
        </header>

        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <div className="grid min-h-0 flex-1 overflow-y-auto overscroll-contain sm:grid-cols-[minmax(224px,36%)_minmax(0,1fr)] sm:overflow-hidden">
            <div
              className="max-h-[min(240px,32dvh)] min-w-0 overflow-y-auto border-b border-line bg-sidebar p-2.5 sm:max-h-none sm:border-b-0 sm:border-r sm:p-3"
              aria-label="模板目录"
            >
              <ul className="space-y-0.5">
                <TemplateOption
                  name="空白知识页"
                  detail="不预填内容"
                  icon={<FilePlus2 size={15} />}
                  selected={selectedId === 'blank'}
                  disabled={busy}
                  onSelect={() => selectTemplate('blank')}
                />
                <TemplateOption
                  name="导入 Markdown (.md)"
                  detail="从本地文件创建"
                  icon={<Upload size={15} />}
                  selected={isImportMode}
                  disabled={busy}
                  onSelect={() => selectTemplate('import-md')}
                />
              </ul>

              {resolvedWorkspaceId && (
                <section className="mt-2 border-t border-line pt-2">
                  <h3 className="px-2 pb-1 text-xs font-semibold text-ink-muted">团队自定义模板</h3>
                  {loadingTemplates && (
                    <p className="px-2 py-1.5 text-xs text-ink-muted" role="status">
                      正在读取团队模板…
                    </p>
                  )}
                  {matchingCatalog?.error ? (
                    <div className="px-2 text-xs text-ink-muted" role="alert">
                      <p>{matchingCatalog.error}</p>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="px-0 text-accent"
                        onClick={() => setAttempt((value) => value + 1)}
                        disabled={busy}
                      >
                        重试读取团队模板
                      </Button>
                    </div>
                  ) : customTemplates.length > 0 ? (
                    <ul className="space-y-0.5">
                      {customTemplates.map((tpl) => {
                        const key = `custom:${tpl.id}`;
                        return (
                          <TemplateOption
                            key={tpl.id}
                            name={tpl.title}
                            detail={tpl.category || '团队模板'}
                            icon={<DocEmblemIcon icon={tpl.icon || 'emblem:folio'} size={15} />}
                            selected={selectedId === key}
                            disabled={busy}
                            onSelect={() => selectTemplate(key)}
                            trailing={
                              canDeleteWorkspaceTemplate(tpl, resolvedRole, resolvedUserId) && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={(event) => {
                                    deleteTriggerRef.current = event.currentTarget;
                                    selectTemplate(key);
                                    setDeleteTarget(tpl);
                                  }}
                                  disabled={busy}
                                  aria-label={`删除团队模板 ${tpl.title}`}
                                  title="删除团队模板"
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                </Button>
                              )
                            }
                          />
                        );
                      })}
                    </ul>
                  ) : (
                    !loadingTemplates && (
                      <p className="px-2 pb-1 text-xs leading-relaxed text-ink-muted">
                        暂无团队自定义模板。可在文档操作菜单中将页面保存为模板。
                      </p>
                    )
                  )}
                </section>
              )}

              <section className="mt-2 border-t border-line pt-2">
                <h3 className="px-2 pb-1 text-xs font-semibold text-ink-muted">内置模板</h3>
                <ul className="space-y-0.5">
                  {KB_TEMPLATES.filter((tpl) => tpl.id !== 'blank').map((tpl) => (
                    <TemplateOption
                      key={tpl.id}
                      name={tpl.name}
                      detail={tpl.category}
                      icon={<DocEmblemIcon icon={tpl.icon} size={15} />}
                      selected={selectedId === tpl.id}
                      disabled={busy}
                      onSelect={() => selectTemplate(tpl.id)}
                    />
                  ))}
                </ul>
              </section>
            </div>

            <div className="min-w-0 p-4 sm:overflow-y-auto sm:p-5">
              {isImportMode ? (
                <section aria-label="Markdown 文件导入" className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-ink">选择 Markdown 文件</h3>
                  <p className="text-[13px] leading-relaxed text-ink-muted">
                    导入本地文件的标题、段落、列表和表格，生成可编辑页面。原文件不会被修改。
                  </p>
                  <label htmlFor={fileInputId} className="sr-only">
                    选择本地 Markdown 文件（.md / .markdown）
                  </label>
                  <input
                    id={fileInputId}
                    type="file"
                    accept=".md,.markdown,text/markdown"
                    disabled={busy || !canCreate}
                    onChange={(event) => {
                      setMdFile(event.target.files?.[0] || null);
                      setError('');
                    }}
                    className="block w-full min-w-0 rounded-md border border-line bg-canvas p-2 text-xs text-ink-muted focus-visible:outline focus-visible:outline-accent file:mr-2 file:rounded-md file:border file:border-line-strong file:bg-surface file:px-2.5 file:py-1.5 file:text-xs file:text-ink"
                  />
                </section>
              ) : (
                <section aria-label="模板预览" className="space-y-2.5">
                  <div>
                    <p className="text-xs font-medium text-accent">{selectedTemplate.category}</p>
                    <h3 className="mt-1 break-words text-[18px] font-semibold leading-snug text-ink">
                      {selectedTemplate.name}
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
                      {selectedTemplate.description}
                    </p>
                  </div>
                  {selectedCustomTemplate && matchingCatalog?.server && (
                    <WorkspaceTemplateOriginLink
                      template={selectedCustomTemplate}
                      workspaceId={resolvedWorkspaceId}
                    />
                  )}
                  {selectedCustomTemplate?.creatorName && (
                    <p className="text-xs text-ink-muted">模板创建者：{selectedCustomTemplate.creatorName}</p>
                  )}
                  {(summary.lead || summary.headings.length > 0) && (
                    <div className="rounded-md border border-line bg-canvas p-3">
                      <p className="text-xs font-semibold text-ink">
                        {summary.headings.length ? '正文结构预览' : '正文预览'}
                      </p>
                      {summary.lead && (
                        <p className="mt-1.5 break-words text-xs leading-relaxed text-ink-muted">
                          {summary.lead}
                        </p>
                      )}
                      {summary.headings.length > 0 && (
                        <ol className="mt-1.5 list-none space-y-1 text-xs text-ink">
                          {summary.headings.map((heading, i) => (
                            <li key={i} className="break-words border-l border-accent-border pl-2">
                              {heading}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}
                </section>
              )}

              {canCreate ? (
                <div className="mt-4 border-t border-line pt-3">
                  <label htmlFor={titleInputId} className="mb-1.5 block text-[13px] font-medium text-ink">
                    页面标题（可选）
                  </label>
                  <Input
                    id={titleInputId}
                    type="text"
                    value={customTitle}
                    onChange={(event) => setCustomTitle(event.target.value)}
                    placeholder={isImportMode ? '默认使用文件名' : selectedTemplate.defaultTitle}
                    maxLength={200}
                    disabled={busy}
                  />
                </div>
              ) : (
                <p className="mt-4 text-xs text-ink-muted">当前空间仅允许你阅读，不能创建新页面。</p>
              )}

              {deleteTarget && (
                <section
                  aria-labelledby={deletePromptId}
                  className="mt-3 rounded-md border border-line-strong bg-canvas p-2.5"
                >
                  <p
                    id={deletePromptId}
                    ref={deleteHeadingRef}
                    tabIndex={-1}
                    className="break-words text-[13px] font-medium text-ink focus:outline-none"
                  >
                    删除模板「{deleteTarget.title}」？
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">已经创建的页面不受影响。</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setDeleteTarget(null);
                        deleteTriggerRef.current?.focus();
                      }}
                      disabled={deleting}
                    >
                      保留模板
                    </Button>
                    <Button
                      variant="destructive-outline"
                      onClick={() => void handleDelete()}
                      disabled={deleting}
                    >
                      {deleting ? '正在删除…' : '确认删除'}
                    </Button>
                  </div>
                </section>
              )}
              {error && (
                <p
                  role="alert"
                  className="mt-3 break-words rounded-md border border-status-danger/30 bg-status-danger/10 px-3 py-2 text-xs text-status-danger"
                >
                  {error}
                </p>
              )}
            </div>
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 sm:px-5">
            <p className="min-w-0 break-words text-xs text-ink-muted">
              已选择：{isImportMode ? mdFile?.name || '导入 Markdown' : selectedTemplate.name}
            </p>
            <div className="ml-auto flex shrink-0 gap-2">
              <Button variant="ghost" disabled={busy} onClick={onClose}>
                取消
              </Button>
              {canCreate && (
                <Button
                  type="submit"
                  variant="accent"
                  disabled={busy || missingSelection || Boolean(deleteTarget) || (isImportMode && !mdFile)}
                >
                  {busy ? '处理中…' : isImportMode ? '导入并创建' : '使用此模板创建'}
                  <ArrowRight size={14} aria-hidden="true" />
                </Button>
              )}
            </div>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
