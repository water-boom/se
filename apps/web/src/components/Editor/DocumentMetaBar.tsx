import React, { useState } from 'react';
import {
  Image as ImageIcon,
  Tag as TagIcon,
  Plus,
  X,
  Lock,
  Unlock,
  ShieldAlert,
  CalendarClock,
  ChevronRight,
  Settings2,
  AlertCircle,
} from 'lucide-react';
import { TagItem, LockState } from '../../services/knowledgeBaseStore';
import { isDocReviewDue } from '../KnowledgeReview/knowledgeReviewStatus';
import { KnowledgeReviewPanel } from '../KnowledgeReview/KnowledgeReviewPanel';
import { COVER_PLATE_OPTIONS } from './coverPlates';
import { GEOMETRIC_EMBLEMS, DocEmblemIcon } from './emblems';
import { Button, Badge, Popover, PopoverTrigger, PopoverContent, DateTimeField } from '../ui';
import { cn } from '../../lib/utils';

export function formatReviewAtDate(reviewAt: string | null | undefined): string {
  if (!reviewAt) return '';
  const parsed = new Date(reviewAt);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

export function computeReviewAtAfterDays(days: number, nowMs = Date.now()): string {
  return new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
}

export function dateInputToReviewAtIso(dateValue: string): string | null {
  const trimmed = dateValue.trim();
  if (!trimmed) return null;
  const parsed = new Date(`${trimmed}T23:59:59.000Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export interface DocumentMetaBarProps {
  docEmoji: string;
  coverGradient: string | null;
  localTitle: string;
  isEditorReadOnly: boolean;
  canEdit?: boolean;
  charCount: number;
  isConnected: boolean;
  isSynced: boolean;
  knowledgeContentChanging?: boolean;
  knowledgeContentConnecting?: boolean;
  knowledgeSnapshotKey?: string;
  canSaveReviewSnapshot?: boolean;
  knowledgePersistenceEpoch?: number;
  lockState: LockState;
  canUnlock: boolean;
  reviewAt?: string | null;
  workspaceTags: TagItem[];
  attachedTagIds: string[];
  ownerName?: string;
  workspaceId?: string;
  /** Space identity is rendered only by the breadcrumb. */
  workspaceName?: string;
  isRestricted?: boolean;
  canViewHistory?: boolean;
  onOpenAttachments?: () => void;
  onOpenVersions?: () => void;
  onOpenAudit?: () => void;
  onUpdateReviewAt?: (reviewAt: string | null) => void;
  showEmojiPicker?: boolean;
  showCoverPicker?: boolean;
  onToggleEmojiPicker?: (e: React.MouseEvent) => void;
  onToggleCoverPicker?: (e: React.MouseEvent) => void;
  onSelectEmoji: (emoji: string) => void;
  onSelectCover: (gradient: string | null) => void;
  onTitleChange: (nextTitle: string) => void;
  onTitleFocus: () => void;
  onTitleBlur: () => void;
  onTitleEnter: () => void;
  titleTextareaRef: React.RefObject<HTMLTextAreaElement>;
  onAttachTag: (tagId: string) => void;
  onCreateTag?: (name: string, color: string) => Promise<void>;
  onDetachTag: (tagId: string) => void;
  onUnlock: () => void;
}

const SYMBOL_OPTIONS = ['§', '◆', '❖', '✦', '◎', '△'];

export const DocumentMetaBar: React.FC<DocumentMetaBarProps> = ({
  docEmoji,
  coverGradient,
  localTitle,
  isEditorReadOnly,
  canEdit,
  charCount,
  isSynced,
  knowledgeContentChanging = false,
  knowledgeContentConnecting = false,
  knowledgeSnapshotKey = '',
  canSaveReviewSnapshot = false,
  knowledgePersistenceEpoch = 0,
  lockState,
  canUnlock,
  reviewAt,
  workspaceTags,
  attachedTagIds,
  ownerName,
  workspaceId,
  isRestricted = false,
  onUpdateReviewAt,
  onSelectEmoji,
  onSelectCover,
  onTitleChange,
  onTitleFocus,
  onTitleBlur,
  onTitleEnter,
  titleTextareaRef,
  onAttachTag,
  onCreateTag,
  onDetachTag,
  onUnlock,
}) => {
  const [emblemOpen, setEmblemOpen] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [tagName, setTagName] = useState('');
  const [tagError, setTagError] = useState('');
  const [savingTag, setSavingTag] = useState(false);

  const effectiveReviewAt = reviewAt !== undefined ? reviewAt : lockState.reviewAt;
  const reviewDateStr = formatReviewAtDate(effectiveReviewAt);
  const isReviewOverdue = isDocReviewDue(effectiveReviewAt);
  const canEditReview =
    (canEdit ?? !isEditorReadOnly) && !lockState.isLocked && Boolean(onUpdateReviewAt);
  const canChangeEmblem = (canEdit ?? !isEditorReadOnly) && !lockState.isLocked;

  const attachedTags = workspaceTags.filter((t) => attachedTagIds.includes(t.id));
  const availableTags = workspaceTags.filter((t) => !attachedTagIds.includes(t.id));
  const colors = ['#31766f', '#8360a0', '#95621f', '#3d6e9f', '#ad5252'];
  const matchingTags = availableTags.filter((tag) => tag.name.toLowerCase().includes(tagName.trim().toLowerCase()));
  const addNewTag = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = tagName.trim();
    if (!name || !onCreateTag || savingTag) return;
    setSavingTag(true);
    setTagError('');
    try {
      await onCreateTag(name, colors[workspaceTags.length % colors.length]);
      setTagOpen(false);
      setTagName('');
    } catch (error) {
      setTagError(error instanceof Error ? error.message : '保存标签失败，请重试。');
    } finally {
      setSavingTag(false);
    }
  };
  const estimatedMins = Math.max(1, Math.ceil(charCount / 350));

  return (
    <div className="noter-doc-heading">
      <div className="noter-doc-title-row">
        {!canChangeEmblem ? (
          <span className="noter-doc-emblem" aria-hidden="true">
            <DocEmblemIcon icon={docEmoji} size={16} />
          </span>
        ) : (
          <Popover open={emblemOpen} onOpenChange={setEmblemOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="更换文稿徽章"
                title="更换文稿徽章"
                className="noter-doc-emblem"
              >
                <DocEmblemIcon icon={docEmoji} size={16} />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 space-y-2.5">
              <div className="text-[10.5px] font-medium uppercase tracking-wider text-ink-subtle">
                几何徽章
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {GEOMETRIC_EMBLEMS.map((em) => {
                  const active = docEmoji === em.value;
                  return (
                    <button
                      key={em.id}
                      type="button"
                      aria-label={`选择徽章 ${em.label}`}
                      aria-pressed={active}
                      onClick={() => {
                        onSelectEmoji(em.value);
                        setEmblemOpen(false);
                      }}
                      className={cn(
                        'flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors',
                        active
                          ? 'border-accent-border bg-accent-soft font-medium text-accent'
                          : 'border-line bg-surface text-ink-muted hover:bg-hover hover:text-ink',
                      )}
                    >
                      <DocEmblemIcon icon={em.value} size={13} />
                      <span>{em.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="border-t border-line pt-2">
                <div className="mb-1.5 text-[10.5px] font-medium uppercase tracking-wider text-ink-subtle">
                  印记符号
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {SYMBOL_OPTIONS.map((sym) => {
                    const active = docEmoji === sym;
                    return (
                      <button
                        key={sym}
                        type="button"
                        aria-label={`选择符号 ${sym}`}
                        aria-pressed={active}
                        onClick={() => {
                          onSelectEmoji(sym);
                          setEmblemOpen(false);
                        }}
                        className={cn(
                          'font-serif-editorial flex h-7 items-center justify-center rounded-[5px] text-sm transition-colors',
                          active
                            ? 'bg-accent-soft font-medium text-accent'
                            : 'text-ink hover:bg-hover',
                        )}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
              </div>
            </PopoverContent>
          </Popover>
        )}

        <div className="noter-doc-title-stack">
          {isEditorReadOnly ? (
            <h1 className="noter-doc-title">{localTitle || '无标题知识页'}</h1>
          ) : (
            <textarea
              ref={titleTextareaRef}
              rows={1}
              value={localTitle}
              aria-label="文档标题"
              onChange={(e) => {
                onTitleChange(e.target.value);
                if (!window.CSS?.supports?.('field-sizing', 'content')) {
                  e.target.style.height = 'auto';
                  e.target.style.height = `${e.target.scrollHeight}px`;
                }
              }}
              onFocus={onTitleFocus}
              onBlur={onTitleBlur}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onTitleEnter();
                }
              }}
              placeholder="无标题知识页"
              className="noter-doc-title noter-doc-title-input"
            />
          )}
          {isRestricted && (
            <span className="noter-doc-access">
              <ShieldAlert size={13} aria-hidden="true" />受限访问
            </span>
          )}
        </div>

        {!isEditorReadOnly && (
          <Popover open={coverOpen} onOpenChange={setCoverOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={coverGradient ? '更换封面' : '添加封面'}
                title={coverGradient ? '更换封面' : '添加封面'}
                className="noter-doc-cover-action"
              >
                <ImageIcon size={15} aria-hidden="true" />
                <span>{coverGradient ? '更换封面' : '添加封面'}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
              <div className="mb-2 text-[10.5px] font-medium uppercase tracking-wider text-ink-subtle">
                选择版画封面
              </div>
              <div className="grid grid-cols-2 gap-2">
                {COVER_PLATE_OPTIONS.map((c) => {
                  const active = coverGradient === c.value;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={`选择封面 ${c.name}`}
                      aria-pressed={active}
                      onClick={() => {
                        onSelectCover(c.value);
                        setCoverOpen(false);
                      }}
                      style={{ background: c.previewBg }}
                      className={cn(
                        'flex h-12 items-end rounded-md border p-1.5 transition-colors hover:border-accent',
                        active ? 'border-accent ring-1 ring-accent' : 'border-line-strong',
                      )}
                    >
                      <span className="rounded-[4px] border border-line bg-[var(--nt-popover)] px-1.5 py-0.5 text-[10.5px] font-medium text-ink">
                        {c.name}
                      </span>
                    </button>
                  );
                })}
              </div>
              {coverGradient && (
                <div className="mt-2 border-t border-line pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      onSelectCover(null);
                      setCoverOpen(false);
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                    移除封面
                  </Button>
                </div>
              )}
            </PopoverContent>
          </Popover>
        )}
      </div>

      {lockState.isLocked && (
        <div className="noter-doc-lock" aria-label="定稿锁定章节">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <Lock size={14} aria-hidden="true" />已定稿只读
            </span>
            {lockState.lockedByName && <span className="text-ink-muted">由 {lockState.lockedByName} 锁定</span>}
          </div>
          {canUnlock && (
            <Button variant="ghost" size="sm" onClick={onUnlock} className="shrink-0">
              <Unlock size={14} aria-hidden="true" />解除锁定
            </Button>
          )}
        </div>
      )}

      <KnowledgeReviewPanel
        key={lockState.docId}
        docId={lockState.docId}
        workspaceId={workspaceId}
        isReading={isEditorReadOnly}
        contentChanging={knowledgeContentChanging}
        contentConnecting={knowledgeContentConnecting}
        canSaveSnapshot={canSaveReviewSnapshot}
        isLocked={lockState.isLocked}
        canUnlock={canUnlock}
        freshnessKey={`${lockState.isLocked}:${lockState.lockedAt ?? ''}:${isSynced}:${isEditorReadOnly}:${knowledgePersistenceEpoch}:${knowledgeSnapshotKey}:${localTitle}`}
      />

      <details className="noter-doc-properties">
        <summary>
          <ChevronRight size={14} aria-hidden="true" className="noter-doc-property-chevron" />
          <Settings2 size={14} aria-hidden="true" />
          <span>页面属性</span>
          {!lockState.isLocked && <span className="noter-doc-property-caption">{isEditorReadOnly ? '只读浏览' : '协同编辑'}</span>}
          {attachedTags.length > 0 && (
            <span className="noter-doc-property-caption truncate">
              {attachedTags.slice(0, 2).map((tag) => tag.name).join(' · ')}
              {attachedTags.length > 2 ? ` +${attachedTags.length - 2}` : ''}
            </span>
          )}
        </summary>
        <section aria-label="章节属性与治理入口" className="noter-doc-properties-body">
        {lockState.lockReason && lockState.isLocked && (
          <div className="flex min-h-[24px] gap-3.5">
            <span className="w-11 shrink-0 text-ink-muted">定稿备注</span>
            <span className="min-w-0 break-words">{lockState.lockReason}</span>
          </div>
        )}
        {ownerName && (
          <div className="flex min-h-[24px] min-w-0 items-center gap-3.5">
            <span className="w-11 shrink-0 text-xs text-ink-muted">创建者</span>
            <span className="truncate font-medium text-ink" title={ownerName}>{ownerName}</span>
          </div>
        )}

        <div className="flex min-h-[24px] items-center gap-3.5">
          <span className="flex w-11 shrink-0 items-center gap-1 text-[11.5px] text-ink-subtle">
            <TagIcon size={11} />
            <span>标签</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {attachedTags.map((tag) => (
              <Badge key={tag.id} variant="neutral" className="gap-1 py-0.5 text-[11px]">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: tag.color }}
                />
                <span>{tag.name}</span>
                {!isEditorReadOnly && (
                  <button
                    type="button"
                    onClick={() => onDetachTag(tag.id)}
                    className="ml-0.5 text-ink-subtle hover:text-ink"
                    aria-label={`移除标签 ${tag.name}`}
                    title="移除标签"
                  >
                    <X size={10} />
                  </button>
                )}
              </Badge>
            ))}

            {!isEditorReadOnly && (onCreateTag || availableTags.length > 0) && (
              <Popover open={tagOpen} onOpenChange={(open) => {
                setTagOpen(open);
                if (!open) {
                  setTagName('');
                  setTagError('');
                }
              }}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-[4px] border border-dashed border-line px-1.5 py-0.5 text-[11px] text-ink-subtle transition-colors hover:bg-hover hover:text-ink"
                  >
                    <Plus size={10} />
                    <span>添加标签</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-60 p-2">
                  {onCreateTag && (
                    <form onSubmit={addNewTag} className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          aria-label="标签名称"
                          placeholder="搜索或新建标签"
                          maxLength={50}
                          value={tagName}
                          onChange={(event) => { setTagName(event.target.value); setTagError(''); }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
                              event.preventDefault();
                            }
                          }}
                          className="nt-input h-8 min-w-0 flex-1 px-2 text-xs"
                        />
                        <Button size="sm" type="submit" disabled={!tagName.trim() || savingTag}>
                          {savingTag ? '保存中' : '添加'}
                        </Button>
                      </div>
                      {tagError && <p role="alert" className="px-1 text-xs text-accent">{tagError}</p>}
                    </form>
                  )}
                  <div className="mt-1 max-h-48 overflow-y-auto">
                  {matchingTags.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        onAttachTag(t.id);
                        setTagOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-ink transition-colors hover:bg-hover"
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="truncate">{t.name}</span>
                    </button>
                  ))}
                  </div>
                </PopoverContent>
              </Popover>
            )}

            {attachedTags.length === 0 && isEditorReadOnly && (
              <span className="text-[11px] text-ink-subtle">未分类</span>
            )}
          </div>
        </div>

        <div className="flex min-h-[24px] items-center gap-3.5">
          <span className="w-11 shrink-0 text-[11.5px] text-ink-subtle">篇幅</span>
          <span className="font-mono-tabular text-ink-muted">
            {charCount.toLocaleString()} 字 · 约 {estimatedMins} 分钟阅读
          </span>
        </div>

        {(reviewDateStr || canEditReview) && (
        <div className="flex min-h-[24px] min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1.5">
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-muted">
            <CalendarClock size={13} aria-hidden="true" />
            <span>文档复审提醒</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {reviewDateStr ? (
              <Badge
                variant={isReviewOverdue ? 'wip' : 'neutral'}
                className={cn(
                  'gap-1 py-0.5 text-[11px]',
                  !isReviewOverdue && 'border border-line bg-subtle text-ink-muted',
                )}
              >
                {isReviewOverdue && <AlertCircle size={10} />}
                {isReviewOverdue && <span>已到提醒日 · </span>}
                <time dateTime={effectiveReviewAt ?? undefined}>{reviewDateStr}</time>
              </Badge>
            ) : null}

            {canEditReview && (
              <Popover open={reviewOpen} onOpenChange={setReviewOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-[4px] border border-dashed border-line px-1.5 py-0.5 text-[11px] text-ink-subtle transition-colors hover:bg-hover hover:text-ink"
                  >
                    <CalendarClock size={10} />
                    <span>{reviewDateStr ? '调整提醒' : '设置提醒'}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-64 space-y-2.5 p-3">
                  <div className="text-xs font-medium text-ink">设置文档复审提醒</div>
                  <p className="text-xs text-ink-muted">设置后在文档属性中显示，不会更改此版核验结论或有效期。</p>
                  <DateTimeField
                    type="date"
                    size="sm"
                    value={reviewDateStr}
                    placeholder="选择复审日期"
                    aria-label="文档复审提醒日期"
                    onChange={(value) => {
                      const nextIso = dateInputToReviewAtIso(value);
                      onUpdateReviewAt?.(nextIso);
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([30, 90, 180] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => {
                          onUpdateReviewAt?.(computeReviewAtAfterDays(days));
                          setReviewOpen(false);
                        }}
                        className="rounded border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-muted transition-colors hover:border-accent-border hover:text-accent"
                      >
                        +{days}天
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateReviewAt?.(null);
                        setReviewOpen(false);
                      }}
                      className="rounded border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-subtle transition-colors hover:text-ink"
                    >
                      清除
                    </button>
                  </div>
                </PopoverContent>
              </Popover>
            )}
          </div>
        </div>
        )}

        </section>
      </details>
    </div>
  );
};
