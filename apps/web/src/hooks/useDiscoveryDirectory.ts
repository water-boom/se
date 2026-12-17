import { useCallback, useEffect, useState } from 'react';
import type { DocumentTreeNode } from '@syncnote/shared';
import { apiClient } from '../services/apiClient';
import { kbStore, type ExtendedDocNode, type TagItem } from '../services/knowledgeBaseStore';
import { updateDirectoryExclusions } from '../services/sidebarDirectoryProjection';
import type { TeamAvailability } from './useTeamAvailability';

const READ_TIMEOUT_MS = 10_000;
type DirectoryData = { docs: ExtendedDocNode[]; tags: TagItem[] };
export type DirectoryAuthority = DirectoryData & { cachedAtCheck?: ReadonlySet<string> };
type RemoteDirectory =
  | { status: 'checking' | 'unavailable' }
  | ({ status: 'ready' } & DirectoryAuthority);

export type DiscoveryDirectory =
  ({ status: 'local' | 'offline' } | RemoteDirectory) & {
    workspaceId?: string;
    retry: () => void;
    excludedDocIds?: ReadonlySet<string>;
    lastConfirmed?: DirectoryAuthority;
  };

/** Read-only discovery projection. It never merges back into the editor's live tree or locks. */
export function projectDiscoveryDirectory(tree: DocumentTreeNode[], workspaceId: string): DirectoryData {
  if (!Array.isArray(tree)) throw new Error('无法确认目录权限');
  const docs: ExtendedDocNode[] = [];
  const tagsById = new Map<string, TagItem>();
  const seen = new Set<string>();
  const stack = [...tree].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (!node || node.workspaceId !== workspaceId || typeof node.id !== 'string' || !node.id) {
      throw new Error('目录响应不属于当前工作空间');
    }
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    const { tags, children, ...fields } = node;
    const tagIds: string[] = [];
    for (const tag of Array.isArray(tags) ? tags : []) {
      if (!tag?.id) continue;
      tagIds.push(tag.id);
      tagsById.set(tag.id, { id: tag.id, name: tag.name, color: tag.color });
    }
    docs.push({ ...fields, tags: tagIds, children: [] });
    if (Array.isArray(children)) {
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
  return { docs, tags: [...tagsById.values()] };
}

/** Refresh at discovery entry and on foreground return, with one request for the active workspace. */
export function useDiscoveryDirectory({
  workspaceId,
  userId,
  role,
  availability,
  enabled,
}: {
  workspaceId?: string;
  userId?: string;
  role?: string;
  availability: TeamAvailability;
  enabled: boolean;
}): DiscoveryDirectory {
  const key = JSON.stringify([workspaceId, userId, role]);
  const [stored, setStored] = useState<{ key: string; state: RemoteDirectory } | null>(null);
  const [excluded, setExcluded] = useState<{ key: string; docIds: ReadonlySet<string> } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (availability !== 'ready' || !workspaceId) {
      setStored(null);
      return;
    }
    if (!enabled) return;
    let active = true;
    let inFlight: AbortController | null = null;
    const stillInWorkspace = () => active && kbStore.getActiveWorkspace()?.id === workspaceId;
    const canRead = () => stillInWorkspace() && Boolean(userId && apiClient.getToken()) && apiClient.getCurrentUser()?.id === userId;
    const fail = () => setStored({ key, state: { status: 'unavailable' } });

    const refresh = () => {
      if (!stillInWorkspace() || inFlight || document.visibilityState === 'hidden') return;
      if (!canRead()) {
        fail();
        return;
      }
      const cachedBeforeRequest = kbStore.hasLoadedActiveWorkspaceTree()
        ? kbStore.getAllDocs().filter((doc) => doc.workspaceId === workspaceId).map(({ id }) => id)
        : [];
      const controller = new AbortController();
      inFlight = controller;
      setStored({ key, state: { status: 'checking' } });
      const timeout = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
      void apiClient.getTree(workspaceId, controller.signal)
        .then((raw) => {
          if (!stillInWorkspace() || inFlight !== controller) return;
          if (!canRead() || controller.signal.aborted) {
            fail();
            return;
          }
          const directory = projectDiscoveryDirectory(raw, workspaceId);
          const confirmedIds = new Set(directory.docs.map(({ id }) => id));
          setExcluded((previous) => ({
            key,
            docIds: updateDirectoryExclusions(previous?.key === key ? previous.docIds : undefined, cachedBeforeRequest, confirmedIds),
          }));
          setStored({ key, state: { status: 'ready', cachedAtCheck: new Set(cachedBeforeRequest), ...directory } });
        })
        .catch(() => {
          if (stillInWorkspace() && inFlight === controller) fail();
        })
        .finally(() => {
          window.clearTimeout(timeout);
          if (inFlight === controller) inFlight = null;
        });
    };
    const cancel = () => {
      const prior = inFlight;
      inFlight = null;
      prior?.abort();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        cancel();
        setStored(null);
      } else refresh();
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      cancel();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, availability, key, workspaceId, userId, attempt]);

  const scope = {
    workspaceId,
    retry,
    ...(excluded?.key === key && { excludedDocIds: excluded.docIds }),
  };
  if (availability === 'demo') return { status: 'local', ...scope };
  if (availability === 'offline') return { status: 'offline', ...scope };
  if (availability !== 'ready') return { status: 'unavailable', ...scope };
  if (!enabled || stored?.key !== key) {
    const lastConfirmed = stored?.key === key && stored.state.status === 'ready' ? stored.state : undefined;
    return { status: 'checking', ...scope, lastConfirmed };
  }
  return { ...stored.state, ...scope };
}
