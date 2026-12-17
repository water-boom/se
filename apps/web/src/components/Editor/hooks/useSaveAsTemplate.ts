import React, { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { WorkspaceTemplateDto } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { formatApiErrorMessage } from '../../../lib/errorMessage';

export const OFFLINE_TEMPLATES_STORAGE_KEY = 'noter_offline_templates';
export const SAVE_TEMPLATE_CATEGORIES = [
  '团队规范',
  '技术方案',
  '产品需求',
  '事故复盘',
  '会议纪要',
  '其他',
] as const;

export interface UseSaveAsTemplateParams {
  docId: string;
  title: string;
  localTitle: string;
  docEmoji: string;
  myUserId: string;
  creatorName: string;
  getContentAst: () => any;
}

export function useSaveAsTemplate({
  docId,
  title,
  localTitle,
  docEmoji,
  myUserId,
  creatorName,
  getContentAst,
}: UseSaveAsTemplateParams) {
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [templateTitle, setTemplateTitle] = useState('');
  const [templateCategory, setTemplateCategory] = useState<string>(SAVE_TEMPLATE_CATEGORIES[0]);
  const [templateDescription, setTemplateDescription] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [saveTemplateError, setSaveTemplateError] = useState('');

  const openSaveAsTemplate = useCallback(() => {
    setTemplateTitle(localTitle.trim() || title || '未命名模板');
    setTemplateCategory(SAVE_TEMPLATE_CATEGORIES[0]);
    setTemplateDescription('');
    setSaveTemplateError('');
    setSaveTemplateOpen(true);
  }, [localTitle, title]);

  const handleSaveAsTemplateSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (savingTemplate) return;
      const cleanTitle = templateTitle.trim();
      if (!cleanTitle) {
        setSaveTemplateError('请填写模板名称');
        return;
      }
      const workspaceId =
        kbStore.findDoc(docId)?.workspaceId || kbStore.getActiveWorkspace()?.id || 'ws-default';
      if (!kbStore.isOnline()) {
        setSavingTemplate(true);
        setSaveTemplateError('');
        try {
          const now = new Date().toISOString();
          const offlineTemplate: WorkspaceTemplateDto = {
            id: `offline-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            workspaceId,
            title: cleanTitle,
            description: templateDescription.trim(),
            category: templateCategory,
            icon: docEmoji || kbStore.findDoc(docId)?.icon || null,
            contentAst: getContentAst(),
            createdBy: myUserId,
            creatorName,
            createdAt: now,
            updatedAt: now,
          };
          let existing: WorkspaceTemplateDto[] = [];
          try {
            const raw = window.localStorage.getItem(OFFLINE_TEMPLATES_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed)) existing = parsed;
          } catch {
            existing = [];
          }
          window.localStorage.setItem(
            OFFLINE_TEMPLATES_STORAGE_KEY,
            JSON.stringify([offlineTemplate, ...existing]),
          );
          setSaveTemplateOpen(false);
          toast.success('已保存为本地体验模板');
        } catch {
          setSaveTemplateError('保存本地体验模板失败，请检查浏览器本地存储空间');
        } finally {
          setSavingTemplate(false);
        }
        return;
      }

      setSavingTemplate(true);
      setSaveTemplateError('');
      try {
        await apiClient.createWorkspaceTemplate(workspaceId, {
          sourceDocId: docId,
          title: cleanTitle,
          category: templateCategory,
          description: templateDescription.trim() || undefined,
          icon: docEmoji || kbStore.findDoc(docId)?.icon || null,
        });
        setSaveTemplateOpen(false);
        toast.success('已保存为空间模板');
      } catch (error) {
        const message = formatApiErrorMessage(error, '保存空间模板失败，请稍后重试');
        setSaveTemplateError(message);
        toast.error(message);
      } finally {
        setSavingTemplate(false);
      }
    },
    [
      creatorName,
      docEmoji,
      docId,
      getContentAst,
      myUserId,
      savingTemplate,
      templateCategory,
      templateDescription,
      templateTitle,
    ],
  );

  return {
    saveTemplateOpen,
    setSaveTemplateOpen,
    templateTitle,
    setTemplateTitle,
    templateCategory,
    setTemplateCategory,
    templateDescription,
    setTemplateDescription,
    savingTemplate,
    saveTemplateError,
    openSaveAsTemplate,
    handleSaveAsTemplateSubmit,
  };
}
