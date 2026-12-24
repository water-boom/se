import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { kbStore, LockState } from '../../../services/knowledgeBaseStore';
import { computeReviewAtAfterDays, dateInputToReviewAtIso } from '../DocumentMetaBar';
import type { LockReviewPreset } from '../EditorHeader';

export interface UseDocumentLockActionsParams {
  docId: string;
  myUserId: string;
  currentUserName: string;
  onReviewAtUpdated?: (reviewAt: string | null) => void;
}

export function useDocumentLockActions({
  docId,
  myUserId,
  currentUserName,
  onReviewAtUpdated,
}: UseDocumentLockActionsParams) {
  const [lockState, setLockState] = useState<LockState>(() => kbStore.getLockState(docId));
  const [lockReasonInput, setLockReasonInput] = useState('');
  const [lockReviewPreset, setLockReviewPreset] = useState<LockReviewPreset>('none');
  const [lockReviewDateInput, setLockReviewDateInput] = useState('');
  const [lockPopoverOpen, setLockPopoverOpen] = useState(false);
  const [isLockSubmitting, setIsLockSubmitting] = useState(false);
  const lockInFlightRef = React.useRef(false);

  useEffect(() => {
    const updateLock = () => setLockState({ ...kbStore.getLockState(docId) });
    updateLock();
    return kbStore.subscribe(updateLock);
  }, [docId]);

  const handleLockConfirm = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (lockInFlightRef.current) return;
      let resolvedReviewAt: string | undefined;
      if (lockReviewPreset === '30d') {
        resolvedReviewAt = computeReviewAtAfterDays(30);
      } else if (lockReviewPreset === '90d') {
        resolvedReviewAt = computeReviewAtAfterDays(90);
      } else if (lockReviewPreset === '180d') {
        resolvedReviewAt = computeReviewAtAfterDays(180);
      } else if (lockReviewPreset === 'custom') {
        const iso = dateInputToReviewAtIso(lockReviewDateInput);
        if (!iso) {
          toast.error('请选择有效的自定义复审到期日');
          return;
        }
        resolvedReviewAt = iso;
      }

      lockInFlightRef.current = true;
      setIsLockSubmitting(true);
      try {
        await kbStore.acquireLock(
          docId,
          myUserId,
          currentUserName,
          lockReasonInput.trim() || undefined,
          resolvedReviewAt,
        );
        setLockReasonInput('');
        setLockReviewPreset('none');
        setLockReviewDateInput('');
        const updatedLock = kbStore.getLockState(docId);
        setLockState({ ...updatedLock });
        onReviewAtUpdated?.(kbStore.findDoc(docId)?.reviewAt ?? updatedLock.reviewAt ?? null);
        setLockPopoverOpen(false);
        toast.success('已开启定稿治理锁定');
      } catch (error) {
        toast.error(`定稿锁定失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      } finally {
        lockInFlightRef.current = false;
        setIsLockSubmitting(false);
      }
    },
    [
      currentUserName,
      docId,
      lockReasonInput,
      lockReviewDateInput,
      lockReviewPreset,
      myUserId,
      onReviewAtUpdated,
    ],
  );

  const handleUnlock = useCallback(async () => {
    try {
      await kbStore.unlock(docId, myUserId);
      setLockState({ ...kbStore.getLockState(docId) });
      toast.success('已解除定稿锁定');
    } catch (error) {
      toast.error(`解除定稿失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  }, [docId, myUserId]);

  const toggleLockPopover = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    setLockPopoverOpen((prev) => !prev);
  }, []);

  const closeLockPopover = useCallback(() => {
    setLockPopoverOpen(false);
    setLockReviewPreset('none');
    setLockReviewDateInput('');
  }, []);

  return {
    lockState,
    lockReasonInput,
    setLockReasonInput,
    lockReviewPreset,
    setLockReviewPreset,
    lockReviewDateInput,
    setLockReviewDateInput,
    lockPopoverOpen,
    isLockSubmitting,
    handleLockConfirm,
    handleUnlock,
    toggleLockPopover,
    closeLockPopover,
  };
}
