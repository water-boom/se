import React, { useCallback, useRef, useState } from 'react';
import { Editor } from '@tiptap/react';
import MarkdownIt from 'markdown-it';
import { toast } from 'sonner';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';

const mdImporter = new MarkdownIt({ html: false, breaks: true });

export interface UseEditorAttachmentsParams {
  docId: string;
  token: string;
  editor: Editor | null;
  isEditorReadOnly: boolean;
  isLocked: boolean;
  onAttachmentsUploaded?: (hasStandaloneFiles: boolean) => void;
}

export function useEditorAttachments({
  docId,
  token,
  editor,
  isEditorReadOnly,
  isLocked,
  onAttachmentsUploaded,
}: UseEditorAttachmentsParams) {
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const uploadInFlight = useRef(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mdImportInputRef = useRef<HTMLInputElement>(null);

  const openAttachmentPicker = useCallback(() => {
    if (isEditorReadOnly || uploadInFlight.current) return;
    if (!token) {
      setUploadError('请连接服务并登录后上传附件。');
      return;
    }
    fileInputRef.current?.click();
  }, [isEditorReadOnly, token]);

  const triggerImportMarkdown = useCallback(() => {
    mdImportInputRef.current?.click();
  }, []);

  const handleAttachmentUpload = useCallback(
    async (files: File[]) => {
      if (!editor || isEditorReadOnly || uploadInFlight.current || files.length === 0) return;
      if (!token) {
        setUploadError('请连接服务并登录后上传附件。');
        return;
      }

      const workspaceId = kbStore.getActiveWorkspace()?.id;
      uploadInFlight.current = true;
      setIsUploadingAttachment(true);
      setUploadError(null);
      const failures: string[] = [];
      let uploaded = 0;
      let hasStandaloneFiles = false;
      try {
        for (const file of files) {
          if (editor.isDestroyed) break;
          if (!editor.isEditable) {
            failures.push('当前文档已切换为只读，剩余文件暂停上传。');
            break;
          }
          let confirmed = false;
          try {
            const attachment = await apiClient.uploadAttachment(file, workspaceId, docId);
            confirmed = true;
            uploaded++;
            const content = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i.test(file.type)
              ? { type: 'image', attrs: { alt: attachment.filename, attachmentId: attachment.attachmentId } }
              : { type: 'attachmentFile', attrs: {
                  filename: attachment.filename, attachmentId: attachment.attachmentId, mimeType: file.type,
                } };
            const inserted =
              !editor.isDestroyed &&
              editor.isEditable &&
              editor
                .chain()
                .focus()
                .insertContent(content)
                .run();
            if (!inserted) hasStandaloneFiles = true;
          } catch (err) {
            if (confirmed) hasStandaloneFiles = true;
            const reason = err instanceof Error ? err.message : '请重试';
            failures.push(
              confirmed ? `${file.name} 已上传，插入附件失败：${reason}` : `${file.name}：${reason}`,
            );
          }
        }
        if (!editor.isDestroyed) {
          if (uploaded > 0) {
            onAttachmentsUploaded?.(hasStandaloneFiles);
            toast.success(`已上传 ${uploaded} 个附件`);
          }
          if (failures.length > 0) setUploadError(failures.join('；'));
        }
      } finally {
        uploadInFlight.current = false;
        if (!editor.isDestroyed) setIsUploadingAttachment(false);
      }
    },
    [docId, editor, isEditorReadOnly, onAttachmentsUploaded, token],
  );

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.currentTarget.files ?? []);
      e.currentTarget.value = '';
      void handleAttachmentUpload(files);
    },
    [handleAttachmentUpload],
  );

  const handleImportMarkdown = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !editor || isEditorReadOnly) return;
      try {
        const text = await file.text();
        const html = mdImporter.render(text);
        editor.chain().focus().insertContent(html).run();
        toast.success(`已导入 ${file.name}`);
      } catch (err) {
        toast.error(`导入 Markdown 失败：${err instanceof Error ? err.message : '格式解析异常'}`);
      }
    },
    [editor, isEditorReadOnly],
  );

  const handlePasteCapture = useCallback(
    (e: React.ClipboardEvent) => {
      const files = Array.from(e.clipboardData.files);
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      if (isEditorReadOnly) {
        toast.info(
          isLocked ? '文稿已定稿锁定，解锁后才可粘贴上传文件' : '当前为只读模式，无法粘贴上传文件',
        );
        return;
      }
      void handleAttachmentUpload(files);
    },
    [handleAttachmentUpload, isEditorReadOnly, isLocked],
  );

  const handleDragOverCapture = useCallback(
    (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = isEditorReadOnly ? 'none' : 'copy';
      }
    },
    [isEditorReadOnly],
  );

  const handleDropCapture = useCallback(
    (e: React.DragEvent) => {
      const files = Array.from(e.dataTransfer.files);
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      if (isEditorReadOnly) {
        toast.info(
          isLocked ? '文稿已定稿锁定，解锁后才可拖入上传文件' : '当前为只读模式，无法拖入上传文件',
        );
        return;
      }
      void handleAttachmentUpload(files);
    },
    [handleAttachmentUpload, isEditorReadOnly, isLocked],
  );

  return {
    isUploadingAttachment,
    uploadError,
    setUploadError,
    fileInputRef,
    mdImportInputRef,
    openAttachmentPicker,
    triggerImportMarkdown,
    handleFileInputChange,
    handleImportMarkdown,
    handlePasteCapture,
    handleDragOverCapture,
    handleDropCapture,
  };
}
