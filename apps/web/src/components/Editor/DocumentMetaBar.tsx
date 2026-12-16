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
  AlertCircle,
} from 'lucide-react';
import { TagItem, LockState } from '../../services/knowledgeBaseStore';
import { isDocReviewDue } from '../KnowledgeReview/knowledgeReviewStatus';
import { KnowledgeReviewPanel } from '../KnowledgeReview/KnowledgeReviewPanel';
import { COVER_PLATE_OPTIONS } from './coverPlates';
import { GEOMETRIC_EMBLEMS, DocEmblemIcon } from './emblems';
import { Button, Badge, Popover, PopoverTrigger, PopoverContent } from '../ui';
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
  knowledgePersistenceEpoch?: number;
  lockState: LockState;
  canUnlock: boolean;
  reviewAt?: string | null;
  workspaceTags: TagItem[];
  attachedTagIds: string[];
  ownerName?: string;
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
  isConnected,
  isSynced,
  knowledgeContentChanging = false,
  knowledgePersistenceEpoch = 0,
  lockState,
  canUnlock,
  reviewAt,
  workspaceTags,
  attachedTagIds,
  ownerName = '未记录',
  workspaceName,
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
    <div className="mb-7">
      {lockState.isLocked && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-md border border-accent-border bg-accent-soft px-3.5 py-2.5 text-xs text-ink">
          <div className="flex min-w-0 items-center gap-2">
            <Lock size={13} className="shrink-0 text-accent" />
            <div className="truncate">
              <span className="font-medium text-accent">已定稿只读</span>
              <span className="ml-2 text-ink-muted">
                由 {lockState.lockedByName || '协作者'} 锁定
                {lockState.lockReason ? ` · ${lockState.lockReason}` : ''}
              </span>
            </div>
          </div>
          {canUnlock && (
            <Button variant="outline" size="sm" onClick={onUnlock} className="h-6 px-2 text-[11px]">
              <Unlock size={11} />
              <span>解除锁定</span>
            </Button>
          )}
        </div>
      )}

      {/* Emblem & Typographic Index Strip + Functional Radix Cover Popover */}
      <div className="mb-4 flex select-none items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Popover open={emblemOpen} onOpenChange={setEmblemOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={isEditorReadOnly}
                title="更换文稿徽章"
                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-line-strong bg-surface text-ink shadow-ambient transition-all hover:border-accent-border hover:text-accent disabled:cursor-default disabled:opacity-80"
              >
                <DocEmblemIcon icon={docEmoji} size={16} />
              </button>
            </PopoverTrigger>
            {!isEditorReadOnly && (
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
                    {SYMBOL_OPTIONS.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => {
                          onSelectEmoji(sym);
                          setEmblemOpen(false);
                        }}
                        className="font-serif-editorial flex h-7 items-center justify-center rounded-[5px] text-sm text-ink transition-colors hover:bg-hover"
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                </div>
              </PopoverContent>
            )}
          </Popover>

          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-subtle">
            <span className="font-medium text-ink-muted">
              {workspaceName || '团队知识库'}
            </span>
            <span aria-hidden="true">·</span>
            {lockState.isLocked ? (
              <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-medium text-accent">
                <Lock size={10} />
                <span>定稿锁定章节</span>
              </span>
            ) : isRestricted ? (
              <span className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0.5 text-[10.5px] font-medium text-ink-muted">
                <ShieldAlert size={10} />
                <span>受限访问章节</span>
              </span>
            ) : (
              <span>团队共享章节</span>
            )}
          </div>
        </div>

        {!isEditorReadOnly && !coverGradient && (
          <Popover open={coverOpen} onOpenChange={setCoverOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-[5px] px-2 py-1 text-[11.5px] text-ink-subtle transition-colors hover:bg-hover hover:text-ink"
              >
                <ImageIcon size={12.5} />
                <span>添加版画封面</span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80">
              <div className="mb-2 text-[10.5px] font-medium uppercase tracking-wider text-ink-subtle">
                选择版画封面
              </div>
              <div className="grid grid-cols-2 gap-2">
                {COVER_PLATE_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      onSelectCover(c.value);
                      setCoverOpen(false);
                    }}
                    style={{ background: c.previewBg }}
                    className="flex h-12 items-end rounded-md border border-line-strong p-1.5 transition-colors hover:border-accent"
                  >
                    <span className="rounded-[4px] border border-line bg-[var(--nt-popover)] px-1.5 py-0.5 text-[10.5px] font-medium text-ink">
                      {c.name}
                    </span>
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {/* Editorial Serif Main Title */}
      <textarea
        ref={titleTextareaRef}
        rows={1}
        value={localTitle}
        disabled={isEditorReadOnly}
        onChange={(e) => {
          onTitleChange(e.target.value);
          e.target.style.height = 'auto';
          e.target.style.height = `${e.target.scrollHeight}px`;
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
        className="font-serif-editorial mb-5 block w-full resize-none overflow-hidden border-none bg-transparent p-0 text-[clamp(26px,3.2vw,36px)] font-semibold leading-[1.24] tracking-[-0.02em] text-ink outline-none placeholder:text-ink-subtle/45 focus:ring-0 [field-sizing:content]"
      />

      {/* Knowledge Base Colophon Metadata & Governance Shortcuts */}
      <section
        aria-label="章节属性与治理入口"
        className="grid select-none grid-cols-1 gap-x-7 gap-y-2.5 border-y border-line py-3.5 text-xs sm:grid-cols-2"
      >
        <div className="flex min-h-[24px] items-center gap-3.5">
          <span className="w-11 shrink-0 text-[11.5px] text-ink-subtle">状态</span>
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                lockState.isLocked
                  ? 'bg-accent'
                  : isConnected && isSynced
                    ? 'bg-status-ready'
                    : 'bg-status-wip',
              )}
            />
            <span>
              {lockState.isLocked
                ? '已定稿只读'
                : isConnected && isSynced
                  ? isEditorReadOnly
                    ? '只读浏览'
                    : '协同编辑中'
                  : '草稿 / 本地缓存'}
            </span>
          </span>
        </div>

        <div className="flex min-h-[24px] items-center gap-3.5">
          <span className="w-11 shrink-0 text-[11.5px] text-ink-subtle">创建者</span>
          <span className="truncate font-medium text-ink">{ownerName}</span>
        </div>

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

        <div className="flex min-h-[24px] items-center gap-3.5">
          <span className="flex w-11 shrink-0 items-center gap-1 text-[11.5px] text-ink-subtle">
            <CalendarClock size={11} />
            <span>提醒</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {reviewDateStr ? (
              <Badge
                variant="neutral"
                className={cn(
                  'gap-1 py-0.5 text-[11px]',
                  isReviewOverdue
                    ? 'border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border border-line bg-subtle text-ink-muted',
                )}
              >
                {isReviewOverdue && <AlertCircle size={10} />}
                <span>
                  {isReviewOverdue
                    ? `已到复审期 · ${reviewDateStr}`
                    : `下次复审 · ${reviewDateStr}`}
                </span>
              </Badge>
            ) : (
              !canEditReview && (
                <span className="text-[11px] text-ink-subtle">未设定</span>
              )
            )}

            {canEditReview && (
              <Popover open={reviewOpen} onOpenChange={setReviewOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-[4px] border border-dashed border-line px-1.5 py-0.5 text-[11px] text-ink-subtle transition-colors hover:bg-hover hover:text-ink"
                  >
                    <CalendarClock size={10} />
                    <span>{reviewDateStr ? '调整' : '设置复审'}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-64 space-y-2.5 p-3">
                  <div className="text-[11px] font-medium text-ink">设置复审提醒日期</div>
                  <input
                    type="date"
                    aria-label="复审到期日"
                    value={reviewDateStr}
                    onChange={(event) => {
                      const nextIso = dateInputToReviewAtIso(event.target.value);
                      onUpdateReviewAt?.(nextIso);
                    }}
                    className="nt-input h-8 w-full px-2 text-xs"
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

      </section>
      <KnowledgeReviewPanel
        key={lockState.docId}
        docId={lockState.docId}
        reviewAt={reviewAt}
        isReading={isEditorReadOnly}
        contentChanging={knowledgeContentChanging}
        freshnessKey={`${lockState.isLocked}:${lockState.lockedAt ?? ''}:${isSynced}:${isEditorReadOnly}:${knowledgePersistenceEpoch}:${localTitle}`}
      />
    </div>
  );
};
