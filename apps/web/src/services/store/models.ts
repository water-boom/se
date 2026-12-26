import type { DocPermission, DocumentTreeNode, ShareItemDto } from '@syncnote/shared';

export interface ExtendedDocNode extends Omit<DocumentTreeNode, 'children' | 'tags'> {
  contentMd?: string;
  tags?: string[];
  isFavorite?: boolean;
  children?: ExtendedDocNode[];
}

export interface BreadcrumbItem {
  id: string;
  title: string;
  icon?: string | null;
  isCurrent: boolean;
}

export interface TrashItem {
  id: string;
  workspaceId: string;
  title: string;
  parentId: string | null;
  treePath: string;
  deletedAt: string;
  effectivePermission?: DocPermission;
}

export type DocShareItem = ShareItemDto;

export interface LockState {
  docId: string;
  isLocked: boolean;
  lockedBy: string | null;
  lockedByName: string | null;
  lockedAt: string | null;
  lockReason: string | null;
  reviewAt?: string | null;
}

export interface TagItem {
  id: string;
  name: string;
  color: string;
}
