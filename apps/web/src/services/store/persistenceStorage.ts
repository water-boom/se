import type { ExtendedDocNode } from '../knowledgeBaseStore';

export interface PersistedUserCache {
  tree?: ExtendedDocNode[];
  workspaces?: any[];
  activeWorkspaceId?: string;
  favorites?: ExtendedDocNode[];
  trash?: any[];
  tags?: any[];
  members?: Record<string, any[]>;
  comments?: Record<string, any[]>;
  versions?: Record<string, any[]>;
  shares?: Record<string, any[]>;
  locks?: Record<string, any>;
}

function migrateLegacyDocTitle(node: ExtendedDocNode): { node: ExtendedDocNode; changed: boolean } {
  let nextTitle = node.title;
  let changed = false;
  if (nextTitle === '欢迎使用 SyncNote 团队知识库 (Notion 风格)') {
    nextTitle = 'Noter 协作工坊概览';
    changed = true;
  }
  const childResults = (node.children || []).map(migrateLegacyDocTitle);
  const childrenChanged = childResults.some((r) => r.changed);
  if (!changed && !childrenChanged) {
    return { node, changed: false };
  }
  return {
    node: {
      ...node,
      title: nextTitle,
      children: childResults.map((r) => r.node),
    },
    changed: true,
  };
}

export function loadUserCacheFromStorage(storageKey: string | null): PersistedUserCache | null {
  if (!storageKey || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedUserCache;
    let migrated = false;

    if (Array.isArray(parsed.workspaces)) {
      parsed.workspaces = parsed.workspaces.map((ws: any) => {
        if (ws.name === 'SyncNote 团队工作空间') {
          migrated = true;
          return { ...ws, name: 'Noter 知识工坊' };
        }
        return ws;
      });
    }

    if (Array.isArray(parsed.favorites)) {
      const seenFavs = new Set<string>();
      parsed.favorites = parsed.favorites
        .filter((f) => {
          if (!f?.id || seenFavs.has(f.id)) return false;
          seenFavs.add(f.id);
          return true;
        })
        .map((f) => {
          const r = migrateLegacyDocTitle(f);
          if (r.changed) migrated = true;
          return r.node;
        });
    }

    if (Array.isArray(parsed.tree)) {
      parsed.tree = parsed.tree.map((n) => {
        const r = migrateLegacyDocTitle(n);
        if (r.changed) migrated = true;
        return r.node;
      });
    }

    if (migrated) {
      saveUserCacheToStorage(storageKey, parsed);
    }

    return parsed;
  } catch {
    return null;
  }
}

export function saveUserCacheToStorage(
  storageKey: string | null,
  payload: PersistedUserCache,
): void {
  if (!storageKey || typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // ignore quota or privacy storage failures
  }
}
