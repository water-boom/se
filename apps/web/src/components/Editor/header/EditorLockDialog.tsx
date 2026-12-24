import React from 'react';
import type { LockReviewPreset } from '../EditorHeader';
import {
  Button,
  DateTimeField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
} from '../../ui';

export interface EditorLockDialogProps {
  open: boolean;
  returnFocusRef: React.RefObject<HTMLButtonElement>;
  lockReasonInput?: string;
  lockReviewPreset?: LockReviewPreset;
  lockReviewDateInput?: string;
  onLockReasonChange?: (val: string) => void;
  onLockReviewPresetChange?: (preset: LockReviewPreset) => void;
  onLockReviewDateChange?: (dateStr: string) => void;
  onLockConfirm: (e: React.FormEvent) => void;
  onCloseLockPopover: () => void;
  isSubmitting?: boolean;
}

export const EditorLockDialog: React.FC<EditorLockDialogProps> = ({
  open,
  returnFocusRef,
  lockReasonInput,
  lockReviewPreset = 'none',
  lockReviewDateInput = '',
  onLockReasonChange,
  onLockReviewPresetChange,
  onLockReviewDateChange,
  onLockConfirm,
  onCloseLockPopover,
  isSubmitting = false,
}) => (
  <Dialog
    open={open}
    onOpenChange={(nextOpen) => {
      if (!nextOpen) onCloseLockPopover();
    }}
  >
    <DialogContent
      className="p-5"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        returnFocusRef.current?.focus();
      }}
    >
      <form onSubmit={onLockConfirm} className="space-y-4">
        <DialogTitle className="text-lg font-semibold">定稿锁定</DialogTitle>
        <DialogDescription className="text-sm text-ink-muted">
          锁定后所有成员都不能修改正文，但仍可按权限讨论。定稿不代表此版已核验。
        </DialogDescription>
        <label className="block space-y-1.5 text-sm">
          <span>定稿备注（可选）</span>
          <Input
            className="h-9 text-[13px]"
            placeholder="如：经评审通过，作为正式基线"
            value={lockReasonInput ?? ''}
            maxLength={200}
            onChange={(event) => onLockReasonChange?.(event.target.value)}
          />
        </label>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">复审提醒</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'none', label: '不设置' },
                { id: '30d', label: '30 日后' },
                { id: '90d', label: '90 日后' },
                { id: '180d', label: '180 日后' },
                { id: 'custom', label: '自定义日期' },
              ] as const
            ).map(({ id, label }) => (
              <Button
                key={id}
                type="button"
                size="sm"
                aria-pressed={lockReviewPreset === id}
                variant={lockReviewPreset === id ? 'subtle' : 'outline'}
                onClick={() => onLockReviewPresetChange?.(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          {lockReviewPreset === 'custom' && (
            <DateTimeField
              type="date"
              aria-label="自定义复审到期日"
              placeholder="选择复审日期"
              className="mt-2 w-full"
              value={lockReviewDateInput}
              onChange={(value) => onLockReviewDateChange?.(value)}
            />
          )}
        </fieldset>
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onCloseLockPopover}>
            取消
          </Button>
          <Button type="submit" variant="accent" disabled={isSubmitting}>
            {isSubmitting ? '锁定中…' : '确认定稿'}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
);
