import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { astToMarkdown, UserRole, type WorkspaceSummary } from '@syncnote/shared';
import type { CollabUser } from '../components/Editor/CollabEditor';
import { markdownToHtml } from '../components/Editor/markdownToHtml';
import type { SearchResultIntent } from '../components/Modals/searchSession';
import type { KbTemplate } from '../config/kbTemplates';
import { formatApiErrorMessage } from '../lib/errorMessage';
import { apiClient } from '../services/apiClient';
import { downloadDocument, type ExportFormat } from '../services/downloadDocument';
import {
  kbStore,
  type CreateDocOptions,
  type ExtendedDocNode,
} from '../services/knowledgeBaseStore';
import type { NavigationStatus } from './useWorkspaceUrlSync';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

export interface UseWorkspaceActionsOptions {
  activeWorkspace: WorkspaceSummary | null;
  currentUser: CollabUser;
  selectedDocId: string;
  selectedNode: ExtendedDocNode | null;
  navigationStatus: NavigationStatus;
  getNavSeq: () => number;
  refreshTree: () => void;
  setActiveWorkspace: (ws: WorkspaceSummary | null) => void;
  setAllWorkspaces: (list: WorkspaceSummary[]) => void;
  clearTagFilter: () => void;
  navigateToWorkspace: (
    workspaceId: string | null,
    docId?: string | null,
    editNewDoc?: boolean,
    mode?: 'push' | 'replace',
    options?: { searchResult?: SearchResultIntent; discussion?: boolean; view?: 'files' },
  ) => void;
  onCloseTemplatesOverlay: () => void;
  onCloseNewWorkspaceOverlay: () => void;
}

/**
 * 封装工作空间与文档的核心写操作：建空间、建/复制/删/移/重命名文档、
 * 模板创建、受限权限切换、收藏、定稿锁与离线/在线导出。
 */
export function useWorkspaceActions(options: UseWorkspaceActionsOptions) {
  const {
    activeWorkspace,
    currentUser,
    selectedDocId,
    selectedNode,
    navigationStatus,
    getNavSeq,
    refreshTree,
    setActiveWorkspace,
    setAllWorkspaces,
    clearTagFilter,
    navigateToWorkspace,
    onCloseTemplatesOverlay,
    onCloseNewWorkspaceOverlay,
  } = options;

  const [isCreatingDoc, setIsCreatingDoc] = useState(false);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const creatingDocRef = useRef(false);

  const handleCreateWorkspace = useCallback(
    async (name: string, slug: string): Promise<boolean> => {
      const trimmedName = name.trim();
      const trimmedSlug = slug.trim();
      if (!trimmedName || !trimmedSlug || isCreatingWorkspace) return false;
      setIsCreatingWorkspace(true);
      try {
        const ws = await kbStore.createWorkspace(trimmedName, trimmedSlug);
        setAllWorkspaces([...kbStore.getWorkspaces()]);
        setActiveWorkspace(ws);
        clearTagFilter();
        navigateToWorkspace(ws.id);
        onCloseNewWorkspaceOverlay();
        refreshTree();
        toast.success(`已创建工作空间《${ws.name}》`);
        return true;
      } catch (error) {
        toast.error(`创建工作空间失败：${error instanceof Error ? error.message : '请稍后重试'}`);
        return false;
      } finally {
        setIsCreatingWorkspace(false);
      }
    },
    [
      clearTagFilter,
      isCreatingWorkspace,
      navigateToWorkspace,
      onCloseNewWorkspaceOverlay,
      refreshTree,
      setActiveWorkspace,
      setAllWorkspaces,
    ],
  );

  const handleAddDoc = useCallback(
    async (
      parentId: string | null = null,
      isRestricted = false,
      titleOverride?: string,
      docOptions?: CreateDocOptions,
    ) => {
      const workspace = kbStore.getActiveWorkspace();
      if (
        creatingDocRef.current ||
        !workspace ||
        workspace.role === UserRole.VIEWER ||
        navigationStatus !== 'ready'
      ) {
        return;
      }
      if (!kbStore.getIsDemoMode() && typeof navigator !== 'undefined' && navigator.onLine === false) {
        toast.error('网络已断开，恢复后可新建文档。');
        return;
      }
      creatingDocRef.current = true;
      setIsCreatingDoc(true);
      const navigationBeforeCreate = getNavSeq();
      try {
        const doc = await kbStore.createDoc(
          parentId,
          titleOverride || (parentId ? '新建子章节' : isRestricted ? '未命名受限页面' : '未命名知识页'),
          isRestricted,
          docOptions,
        );
        if (kbStore.getActiveWorkspace()?.id === doc.workspaceId) {
          refreshTree();
          if (navigationBeforeCreate === getNavSeq() && kbStore.findDoc(doc.id)) {
            // 新建未打标页面不应被旧标签筛选隐藏
            clearTagFilter();
            navigateToWorkspace(doc.workspaceId, doc.id, true);
          }
        }
        onCloseTemplatesOverlay();
      } catch (error) {
        toast.error(`新建文档失败：${formatApiErrorMessage(error, '请稍后重试')}`);
      } finally {
        creatingDocRef.current = false;
        setIsCreatingDoc(false);
      }
    },
    [clearTagFilter, getNavSeq, navigateToWorkspace, navigationStatus, onCloseTemplatesOverlay, refreshTree],
  );

  const handleCreateFromTemplate = useCallback(
    async (template: KbTemplate, customTitle?: string, parentId: string | null = null) => {
      await handleAddDoc(parentId, false, customTitle || template.defaultTitle, {
        initialAst: template.initialAst,
        icon: template.icon,
        contentMd: template.contentMd,
      });
    },
    [handleAddDoc],
  );

  const handleDuplicateDoc = useCallback(
    async (docId: string, includeChildren = false) => {
      if (creatingDocRef.current || activeWorkspace?.role === UserRole.VIEWER) return;
      const source = kbStore.findDoc(docId);
      if (!source) return;
      creatingDocRef.current = true;
      setIsCreatingDoc(true);
      const navigationBeforeCreate = getNavSeq();
      try {
        let createdId: string;
        let createdWorkspaceId: string;
        if (kbStore.isOnline() && apiClient.getToken() && !kbStore.getIsDemoMode()) {
          const duplicated = await apiClient.duplicateDocument(docId, {
            includeChildren,
          });
          await kbStore.refreshWorkspaceData(duplicated.workspaceId, false);
          createdId = duplicated.id;
          createdWorkspaceId = duplicated.workspaceId;
        } else {
          let initialAst = kbStore.getDocContentAst(docId);
          let contentMd = source.contentMd;
          if (!initialAst && kbStore.isOnline()) {
            try {
              const detail = await apiClient.getDocument(docId);
              initialAst = detail.contentAst;
              contentMd = detail.contentMd || contentMd;
            } catch {
              // 详情拉取失败时回退本地元数据
            }
          }
          const duplicated = await kbStore.createDoc(
            source.parentId ?? null,
            `${source.title || '未命名知识页'} (副本)`,
            Boolean(source.isRestricted),
            {
              ...(initialAst ? { initialAst } : {}),
              ...(source.icon !== undefined ? { icon: source.icon } : {}),
              ...(source.cover !== undefined ? { cover: source.cover } : {}),
              ...(contentMd ? { contentMd } : {}),
            },
          );
          createdId = duplicated.id;
          createdWorkspaceId = duplicated.workspaceId;
        }
        if (kbStore.getActiveWorkspace()?.id === createdWorkspaceId) {
          refreshTree();
          if (navigationBeforeCreate === getNavSeq() && kbStore.findDoc(createdId)) {
            navigateToWorkspace(createdWorkspaceId, createdId, true);
          }
        }
        toast.success(includeChildren ? '已复制目录及可见子页面' : '已复制为新页面');
      } catch (error) {
        toast.error(`复制页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      } finally {
        creatingDocRef.current = false;
        setIsCreatingDoc(false);
      }
    },
    [activeWorkspace?.role, getNavSeq, navigateToWorkspace, refreshTree],
  );

  const handleToggleRestricted = useCallback(
    async (docId: string) => {
      try {
        await kbStore.toggleRestricted(docId);
        refreshTree();
      } catch (error) {
        toast.error(`权限设置失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      }
    },
    [refreshTree],
  );

  const handleRenameDoc = useCallback(
    async (docId: string, newTitle: string): Promise<boolean> => {
      try {
        await kbStore.updateTitle(docId, newTitle);
        refreshTree();
        return true;
      } catch (error) {
        toast.error(`保存标题失败：${error instanceof Error ? error.message : '请稍后重试'}`);
        return false;
      }
    },
    [refreshTree],
  );

  const handleMoveDoc = useCallback(
    async (
      docId: string,
      targetParentId: string | null,
      prevDocId?: string | null,
      nextDocId?: string | null,
    ) => {
      try {
        await kbStore.moveDoc(docId, targetParentId, prevDocId, nextDocId);
        refreshTree();
        toast.success('目录排序已更新');
      } catch (error) {
        toast.error(`移动页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      }
    },
    [refreshTree],
  );

  const handleDeleteDoc = useCallback(
    async (docId: string) => {
      const navigationBeforeDelete = getNavSeq();
      try {
        await kbStore.deleteDoc(docId);
        refreshTree();
        if (
          navigationBeforeDelete === getNavSeq() &&
          selectedDocId &&
          !kbStore.findDoc(selectedDocId)
        ) {
          navigateToWorkspace(kbStore.getActiveWorkspace()?.id || null, null, false, 'replace');
        }
        toast.success('已移入回收站');
      } catch (error) {
        toast.error(`删除页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      }
    },
    [getNavSeq, navigateToWorkspace, refreshTree, selectedDocId],
  );

  const handleToggleFavorite = useCallback(
    async (docId: string) => {
      try {
        await kbStore.toggleFavorite(docId);
        refreshTree();
      } catch (error) {
        toast.error(`收藏操作失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      }
    },
    [refreshTree],
  );

  const handleToggleLock = useCallback(
    async (docId: string) => {
      const lockState = kbStore.getLockState(docId);
      const myUserId = currentUser.id || 'user-demo';
      const isLockedByMe =
        lockState.isLocked &&
        (lockState.lockedBy === myUserId ||
          lockState.lockedBy === 'user-current' ||
          (apiClient.getCurrentUser()?.id && lockState.lockedBy === apiClient.getCurrentUser()?.id));
      const canAdminUnlock =
        activeWorkspace?.role === UserRole.OWNER || activeWorkspace?.role === UserRole.ADMIN;
      try {
        if (lockState.isLocked) {
          if (!isLockedByMe && !canAdminUnlock) {
            throw new Error('仅加锁本人或空间管理员/所有者可解除定稿锁');
          }
          await kbStore.unlock(docId, myUserId);
          toast.success('已解除定稿锁定');
        } else {
          await kbStore.acquireLock(docId, myUserId, currentUser.name);
          toast.success('已开启定稿锁定');
        }
        refreshTree();
      } catch (error) {
        toast.error(`锁操作失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      }
    },
    [activeWorkspace?.role, currentUser.id, currentUser.name, refreshTree],
  );

  const handleExport = useCallback(
    async (format: ExportFormat) => {
      if (!selectedNode) return;
      if (!kbStore.isOnline()) {
        const contentAst = kbStore.getDocContentAst(selectedNode.id);
        const md = selectedNode.contentMd || (contentAst ? astToMarkdown(contentAst) : '');
        const baseName = selectedNode.title || 'Noter文稿';
        if (format === 'markdown') {
          triggerBlobDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${baseName}.md`);
          toast.success(`已导出《${baseName}》`);
          return;
        }
        if (format === 'html') {
          const bodyHtml = markdownToHtml(md);
          const safeTitle = escapeHtml(baseName);
          const docHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${safeTitle}</title></head><body><h1>${safeTitle}</h1>${bodyHtml}</body></html>`;
          triggerBlobDownload(new Blob([docHtml], { type: 'text/html;charset=utf-8' }), `${baseName}.html`);
          toast.success(`已导出《${baseName}》`);
          return;
        }
        if (format === 'pdf') {
          window.print();
          return;
        }
        toast.info('Word (.docx) 导出需连接后端服务，离线模式可使用 Markdown / HTML / 打印视图');
        return;
      }

      try {
        await downloadDocument(selectedNode.id, selectedNode.title, format);
        toast.success(`已导出《${selectedNode.title}》`);
      } catch (error) {
        toast.error(`导出失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      }
    },
    [selectedNode],
  );

  return {
    isCreatingDoc,
    isCreatingWorkspace,
    handleCreateWorkspace,
    handleAddDoc,
    handleCreateFromTemplate,
    handleDuplicateDoc,
    handleToggleRestricted,
    handleRenameDoc,
    handleMoveDoc,
    handleDeleteDoc,
    handleToggleFavorite,
    handleToggleLock,
    handleExport,
  };
}
