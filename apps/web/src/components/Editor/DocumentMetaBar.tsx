import React, { useState } from 'react';
import { Image as ImageIcon, Tag as TagIcon, Plus, X, Lock, Unlock } from 'lucide-react';
import { TagItem, LockState } from '../../services/knowledgeBaseStore';
import { COVER_PLATE_OPTIONS } from './coverPlates';
import { GEOMETRIC_EMBLEMS, DocEmblemIcon } from './emblems';

export interface DocumentMetaBarProps {
  docEmoji: string;
  coverGradient: string | null;
  localTitle: string;
  isEditorReadOnly: boolean;
  charCount: number;
  isConnected: boolean;
  isSynced: boolean;
  lockState: LockState;
  canUnlock: boolean;
  workspaceTags: TagItem[];
  attachedTagIds: string[];
  showEmojiPicker: boolean;
  showCoverPicker: boolean;
  onToggleEmojiPicker: (e: React.MouseEvent) => void;
  onToggleCoverPicker: (e: React.MouseEvent) => void;
  onSelectEmoji: (emoji: string) => void;
  onSelectCover: (gradient: string | null) => void;
  onTitleChange: (nextTitle: string) => void;
  onTitleFocus: () => void;
  onTitleBlur: () => void;
  onTitleEnter: () => void;
  titleTextareaRef: React.RefObject<HTMLTextAreaElement>;
  onAttachTag: (tagId: string) => void;
  onDetachTag: (tagId: string) => void;
  onUnlock: () => void;
}

const SYMBOL_OPTIONS = ['§', '◆', '❖', '✦', '◎', '△'];

export const DocumentMetaBar: React.FC<DocumentMetaBarProps> = ({
  docEmoji,
  coverGradient,
  localTitle,
  isEditorReadOnly,
  charCount,
  isConnected,
  isSynced,
  lockState,
  canUnlock,
  workspaceTags,
  attachedTagIds,
  showEmojiPicker,
  showCoverPicker,
  onToggleEmojiPicker,
  onToggleCoverPicker,
  onSelectEmoji,
  onSelectCover,
  onTitleChange,
  onTitleFocus,
  onTitleBlur,
  onTitleEnter,
  titleTextareaRef,
  onAttachTag,
  onDetachTag,
  onUnlock,
}) => {
  const [tagPickerOpen, setTagPickerOpen] = useState(false);

  const attachedTags = workspaceTags.filter((t) => attachedTagIds.includes(t.id));
  const availableTags = workspaceTags.filter((t) => !attachedTagIds.includes(t.id));
  const estimatedMins = Math.max(1, Math.ceil(charCount / 350));

  return (
    <div className="group mb-7">
      {lockState.isLocked && (
        <div className="mb-5 px-3.5 py-2.5 rounded-[7px] bg-[var(--nt-accent-soft)] border border-[var(--nt-accent-border)] text-xs text-[var(--nt-ink)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Lock size={13} className="text-[var(--nt-accent)] flex-shrink-0" />
            <div className="truncate">
              <span className="font-medium text-[var(--nt-accent)]">已定稿只读</span>
              <span className="text-[var(--nt-muted)] ml-2">
                由 {lockState.lockedByName || '协作者'} 锁定
                {lockState.lockReason ? ` · ${lockState.lockReason}` : ''}
              </span>
            </div>
          </div>
          {canUnlock && (
            <button
              type="button"
              onClick={onUnlock}
              className="flex items-center gap-1 px-2.5 py-1 rounded-[5px] bg-[var(--nt-surface)] border border-[var(--nt-line-strong)] hover:border-[var(--nt-accent-border)] text-[11px] font-medium flex-shrink-0 transition-colors"
            >
              <Unlock size={11} />
              <span>解除锁定</span>
            </button>
          )}
        </div>
      )}

      {/* Emblem & Typographic Index Strip */}
      <div className="flex items-center justify-between gap-3 mb-4 select-none">
        <div className="flex items-center gap-3 relative">
          <button
            type="button"
            disabled={isEditorReadOnly}
            onClick={onToggleEmojiPicker}
            className="w-[34px] h-[34px] rounded-[8px] border border-[var(--nt-line-strong)] bg-[var(--nt-surface)] text-[var(--nt-ink)] hover:border-[var(--nt-accent-border)] hover:text-[var(--nt-accent)] inline-flex items-center justify-center shadow-[var(--nt-shadow-ambient)] transition-all duration-150"
            title="更换文稿徽章"
          >
            <DocEmblemIcon icon={docEmoji} size={16} />
          </button>

          <div className="flex items-center gap-2 text-[11.5px] font-mono-tabular tracking-wider uppercase text-[var(--nt-subtle)]">
            <span>§ FOLIO</span>
            <span>·</span>
            <span>协同手稿</span>
          </div>

          {showEmojiPicker && !isEditorReadOnly && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="nt-popover absolute left-0 top-full mt-2 p-3 z-50 w-64 space-y-2.5"
            >
              <div className="text-[10.5px] font-medium uppercase tracking-wider text-[var(--nt-subtle)]">
                几何徽章
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {GEOMETRIC_EMBLEMS.map((em) => {
                  const active = docEmoji === em.value;
                  return (
                    <button
                      key={em.id}
                      type="button"
                      onClick={() => onSelectEmoji(em.value)}
                      className={`px-2 py-1.5 rounded-[6px] border text-xs flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[var(--nt-accent-soft)] border-[var(--nt-accent-border)] text-[var(--nt-accent)] font-medium'
                          : 'bg-[var(--nt-surface)] border-[var(--nt-line)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)] hover:bg-[var(--nt-hover)]'
                      }`}
                    >
                      <DocEmblemIcon icon={em.value} size={13} />
                      <span>{em.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-[var(--nt-line)]">
                <div className="text-[10.5px] font-medium uppercase tracking-wider text-[var(--nt-subtle)] mb-1.5">
                  印记符号
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {SYMBOL_OPTIONS.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => onSelectEmoji(sym)}
                      className="h-7 rounded-[5px] hover:bg-[var(--nt-hover)] text-sm text-[var(--nt-ink)] font-serif-editorial flex items-center justify-center transition-colors"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {!isEditorReadOnly && !coverGradient && (
          <button
            type="button"
            onClick={onToggleCoverPicker}
            className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] px-2 py-1 rounded-[5px] opacity-75 hover:opacity-100 transition-all"
          >
            <ImageIcon size={12.5} />
            <span>添加版画封面</span>
          </button>
        )}
      </div>

      {showCoverPicker && !isEditorReadOnly && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="nt-popover p-3 z-50 mb-5 w-80"
        >
          <div className="text-[10.5px] font-medium text-[var(--nt-subtle)] uppercase tracking-wider mb-2">
            选择版画封面
          </div>
          <div className="grid grid-cols-2 gap-2">
            {COVER_PLATE_OPTIONS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCover(c.value)}
                style={{ background: c.previewBg }}
                className="h-12 rounded-[7px] border border-[var(--nt-line-strong)] hover:border-[var(--nt-accent)] transition-colors duration-150 flex items-end p-1.5"
              >
                <span className="text-[10.5px] font-medium bg-[var(--nt-popover)] text-[var(--nt-ink)] px-1.5 py-0.5 rounded-[4px] border border-[var(--nt-line)]">
                  {c.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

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
        placeholder="无标题文稿"
        className="font-serif-editorial text-[clamp(26px,3.2vw,36px)] font-semibold text-[var(--nt-ink)] border-none outline-none focus:ring-0 placeholder:text-[var(--nt-subtle)]/40 w-full tracking-[-0.02em] bg-transparent p-0 block leading-[1.24] mb-5 resize-none overflow-hidden [field-sizing:content]"
      />

      {/* Editorial Colophon Metadata Strip (Hairline Separated) */}
      <section
        aria-label="文稿题记元数据"
        className="grid grid-cols-1 sm:grid-cols-2 gap-x-7 gap-y-2.5 py-3.5 border-y border-[var(--nt-line)] text-xs select-none"
      >
        <div className="flex items-center gap-3.5 min-h-[24px]">
          <span className="w-11 flex-shrink-0 text-[11.5px] text-[var(--nt-subtle)]">状态</span>
          <span className="inline-flex items-center gap-1.5 text-[var(--nt-ink)] font-medium">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                lockState.isLocked
                  ? 'bg-[var(--nt-accent)]'
                  : isConnected && isSynced
                    ? 'bg-[var(--nt-status-ready)]'
                    : 'bg-[var(--nt-status-wip)]'
              }`}
            />
            <span>
              {lockState.isLocked
                ? '已定稿归档'
                : isConnected && isSynced
                  ? '协同编辑中'
                  : '草稿 / 本地缓存'}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-3.5 min-h-[24px]">
          <span className="w-11 flex-shrink-0 text-[11.5px] text-[var(--nt-subtle)]">篇幅</span>
          <span className="font-mono-tabular text-[var(--nt-muted)]">
            {charCount.toLocaleString()} 字 · 约 {estimatedMins} 分钟阅读
          </span>
        </div>

        <div className="sm:col-span-2 flex items-center gap-3.5 min-h-[24px]">
          <span className="w-11 flex-shrink-0 text-[11.5px] text-[var(--nt-subtle)] flex items-center gap-1">
            <TagIcon size={11} />
            <span>标签</span>
          </span>
          <div className="flex items-center gap-1.5 flex-wrap relative">
            {attachedTags.map((tag) => (
              <span
                key={tag.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--nt-line)] bg-[var(--nt-surface)] text-[var(--nt-muted)] text-[11px]"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: tag.color }}
                />
                <span>{tag.name}</span>
                {!isEditorReadOnly && (
                  <button
                    type="button"
                    onClick={() => onDetachTag(tag.id)}
                    className="hover:text-[var(--nt-ink)] ml-0.5"
                    title="移除标签"
                  >
                    <X size={10} />
                  </button>
                )}
              </span>
            ))}

            {!isEditorReadOnly && availableTags.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTagPickerOpen((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] text-[11px] text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] border border-dashed border-[var(--nt-line)] transition-colors"
                >
                  <Plus size={10} />
                  <span>添加标签</span>
                </button>
                {tagPickerOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="nt-popover absolute left-0 top-full mt-1 w-40 py-1 z-40"
                  >
                    {availableTags.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onAttachTag(t.id);
                          setTagPickerOpen(false);
                        }}
                        className="w-full px-2.5 py-1.5 text-left text-xs text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] flex items-center gap-2"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                          style={{ backgroundColor: t.color }}
                        />
                        <span className="truncate">{t.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {attachedTags.length === 0 && (isEditorReadOnly || availableTags.length === 0) && (
              <span className="text-[11px] text-[var(--nt-subtle)]">未分类</span>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
