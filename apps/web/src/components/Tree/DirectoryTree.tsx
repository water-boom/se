import React, { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  ChevronDown,
  CornerDownRight,
  LayoutTemplate,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  MoreHorizontal,
  Star,
  Edit2,
  Trash2,
  Copy,
  CopyPlus,
  Lock,
  Unlock,
  Shield,
  Share2,
} from "lucide-react";
import {
  canManageDocumentAcls,
  DocPermission,
  isAtLeastEdit,
  UserRole,
} from "@syncnote/shared";
import { apiClient } from "../../services/apiClient";
import {
  ExtendedDocNode,
  kbStore,
  TagItem,
} from "../../services/knowledgeBaseStore";
import { formatApiErrorMessage } from "../../lib/errorMessage";
import { cn } from "../../lib/utils";
import { DocEmblemIcon } from "../Editor/emblems";
import { toast } from "sonner";
import { copyTextToClipboard } from "../../lib/clipboard";
import { buildWorkspacePath } from "../../services/workspaceNavigation";
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "../ui";

export interface DirectoryTreeProps {
  nodes: ExtendedDocNode[];
  selectedDocId: string | null;
  currentUserId?: string;
  tags?: TagItem[];
  canEditWorkspace?: boolean;
  currentUserRole?: UserRole;
  isFiltered?: boolean;
  /** Only counts visible items from the unfiltered directory, never inaccessible sections. */
  visibleRestrictedRoots?: boolean;
  directoryFilter?: React.ReactNode;
  directoryFilterNotice?: React.ReactNode;
  onSelectDoc: (docId: string) => void;
  onAddDoc?: (
    parentId: string | null,
    isRestricted?: boolean,
  ) => void | Promise<void>;
  onOpenTemplates?: () => void;
  creationUnavailable?: boolean;
  creationHint?: React.ReactNode;
  onDuplicateDoc?: (docId: string, includeChildren?: boolean) => void;
  isCreatingDoc?: boolean;
  onMoveDoc?: (
    docId: string,
    targetParentId: string | null,
    prevDocId?: string | null,
    nextDocId?: string | null,
  ) => void;
  onRenameDoc?: (
    docId: string,
    newTitle: string,
  ) => void | boolean | Promise<void | boolean>;
  onDeleteDoc?: (docId: string) => void;
  onToggleFavorite?: (docId: string) => void;
  onToggleLock?: (docId: string) => void;
  onToggleRestricted?: (docId: string) => void;
  onOpenShare?: (docId: string) => void;
}

export type TagFilterMode = "all" | "any";

/** A tag view is a flat list of matches, not the original tree.
 * Keep canonical parent/path metadata without rendering unmatched descendants.
 */
export function projectDirectoryTagMatches(
  documents: readonly ExtendedDocNode[],
  tagFilter: string | readonly string[],
  mode: TagFilterMode = "all",
): ExtendedDocNode[] {
  const rawIds = typeof tagFilter === "string" ? (tagFilter ? [tagFilter] : []) : tagFilter;
  const tagIds = [...new Set(rawIds.filter(Boolean))];
  if (tagIds.length === 0) return [];
  return documents
    .filter((doc) => {
      const docTags = doc.tags;
      if (!docTags || docTags.length === 0) return false;
      return mode === "any"
        ? tagIds.some((id) => docTags.includes(id))
        : tagIds.every((id) => docTags.includes(id));
    })
    .map((doc) => ({ ...doc, children: [] }));
}

export function findNodeInTree(
  list: ExtendedDocNode[],
  id: string,
): ExtendedDocNode | null {
  for (const item of list) {
    if (item.id === id) return item;
    if (item.children) {
      const found = findNodeInTree(item.children as ExtendedDocNode[], id);
      if (found) return found;
    }
  }
  return null;
}

export function isDescendantNode(
  node: ExtendedDocNode,
  targetId: string,
): boolean {
  if (node.id === targetId) return true;
  return (
    (node.children as ExtendedDocNode[])?.some((child) =>
      isDescendantNode(child, targetId),
    ) ?? false
  );
}

export function calculateDropDestination(
  nodes: ExtendedDocNode[],
  draggedId: string,
  targetId: string,
  dropPosition: "inside" | "top" | "bottom",
): {
  targetParentId: string | null;
  prevDocId: string | null;
  nextDocId: string | null;
} | null {
  if (!draggedId || !targetId || draggedId === targetId) return null;
  const draggedNode = findNodeInTree(nodes, draggedId);
  const targetNode = findNodeInTree(nodes, targetId);
  if (!draggedNode || !targetNode) return null;
  if (isDescendantNode(draggedNode, targetId)) return null;

  if (dropPosition === "inside") {
    const targetParentId = targetId;
    const children = ((targetNode.children as ExtendedDocNode[]) || []).filter(
      (n) => n.id !== draggedId,
    );
    const prevDocId =
      children.length > 0 ? children[children.length - 1].id : null;
    const nextDocId = null;
    return { targetParentId, prevDocId, nextDocId };
  }

  // 'top' or 'bottom'
  const targetParentId = targetNode.parentId ?? null;
  let siblings: ExtendedDocNode[];
  if (targetParentId) {
    const parentNode = findNodeInTree(nodes, targetParentId);
    siblings = ((parentNode?.children as ExtendedDocNode[]) || []).filter(
      (n) => n.id !== draggedId,
    );
  } else {
    const isTargetRestricted = Boolean(targetNode.isRestricted);
    const partition = nodes.filter(
      (n) => Boolean(n.isRestricted) === isTargetRestricted,
    );
    const rootSiblings = partition.some((n) => n.id === targetId)
      ? partition
      : nodes;
    siblings = rootSiblings.filter((n) => n.id !== draggedId);
  }

  const targetIdx = siblings.findIndex((n) => n.id === targetId);
  if (targetIdx === -1) {
    return { targetParentId, prevDocId: null, nextDocId: null };
  }

  let prevDocId: string | null = null;
  let nextDocId: string | null = null;

  if (dropPosition === "top") {
    prevDocId = targetIdx > 0 ? siblings[targetIdx - 1].id : null;
    nextDocId = siblings[targetIdx].id;
  } else {
    // 'bottom'
    prevDocId = siblings[targetIdx].id;
    nextDocId =
      targetIdx < siblings.length - 1 ? siblings[targetIdx + 1].id : null;
  }

  return { targetParentId, prevDocId, nextDocId };
}

type DropPosition = "inside" | "top" | "bottom";

export function visibleTreeNodes(
  nodes: readonly ExtendedDocNode[],
  isExpanded: (id: string) => boolean,
) {
  const visible: ExtendedDocNode[] = [];
  function visit(list: readonly ExtendedDocNode[]) {
    for (const node of list) {
      visible.push(node);
      if (node.children && isExpanded(node.id)) visit(node.children);
    }
  }
  visit(nodes);
  return visible;
}

export function directoryTabStop(
  visible: readonly ExtendedDocNode[],
  focusedId: string | null,
  selectedId: string | null,
): string | null {
  for (const id of [focusedId, selectedId]) {
    if (id && visible.some((node) => node.id === id)) return id;
  }
  return visible[0]?.id ?? null;
}

export function canCreateChildFromDocument(record: {
  effectivePermission: DocPermission;
  isLocked: boolean;
}): boolean {
  return !record.isLocked && isAtLeastEdit(record.effectivePermission);
}

const actionButton =
  "inline-flex min-h-8 min-w-8 items-center justify-center rounded-md text-ink-muted hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45 disabled:opacity-50 md:min-h-6 md:min-w-6";

export const DirectoryTree: React.FC<DirectoryTreeProps> = ({
  nodes,
  selectedDocId,
  currentUserId,
  canEditWorkspace = true,
  currentUserRole,
  isFiltered = false,
  visibleRestrictedRoots,
  directoryFilter,
  directoryFilterNotice,
  onSelectDoc,
  onAddDoc,
  onOpenTemplates,
  creationUnavailable = false,
  creationHint,
  onDuplicateDoc,
  isCreatingDoc = false,
  onMoveDoc,
  onRenameDoc,
  onDeleteDoc,
  onToggleFavorite,
  onToggleLock,
  onToggleRestricted,
  onOpenShare,
}) => {
  const [isTeamSectionOpen, setIsTeamSectionOpen] = useState(true);
  const [restrictedDisclosure, setRestrictedDisclosure] = useState<{
    hasVisibleRoots: boolean;
    open: boolean;
  }>();
  const [expandedOverrides, setExpandedOverrides] = useState<
    Record<string, boolean>
  >({});
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [menuNodeId, setMenuNodeId] = useState<string | null>(null);
  const [pendingDeleteNode, setPendingDeleteNode] = useState<{
    id: string;
    title: string;
    descendantCount: number;
  } | null>(null);
  const [parentCheck, setParentCheck] = useState<{
    key: string;
    allowed: boolean;
  } | null>(null);
  const [pendingChildParent, setPendingChildParent] = useState<string | null>(
    null,
  );
  const childCreating = useRef(false);
  const currentSelection = useRef(selectedDocId);
  currentSelection.current = selectedDocId;
  const [renaming, setRenaming] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const renamingRef = useRef<HTMLInputElement>(null);
  const renameSaving = useRef(false);
  const renamingCancelled = useRef(false);
  const lastSelectedDoc = useRef(selectedDocId);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{
    id: string;
    position: DropPosition;
  } | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const mounted = useRef(false);
  const sectionId = useId();
  const teamNodes = nodes.filter((node) => !node.isRestricted);
  const restrictedNodes = nodes.filter((node) => node.isRestricted);
  const hasVisibleRestrictedRoots = visibleRestrictedRoots ?? (restrictedNodes.length > 0);
  const isRestrictedSectionOpen =
    restrictedDisclosure?.hasVisibleRoots === hasVisibleRestrictedRoots
      ? restrictedDisclosure.open
      : hasVisibleRestrictedRoots;
  const setIsRestrictedSectionOpen = (open: boolean) =>
    setRestrictedDisclosure({ hasVisibleRoots: hasVisibleRestrictedRoots, open });
  const rootIds = new Set(nodes.map(({ id }) => id));
  const activeAncestors = new Set(
    (selectedDocId ? findNodeInTree(nodes, selectedDocId)?.treePath : "")
      ?.split("/")
      .filter(Boolean)
      .filter((id) => id !== selectedDocId),
  );
  const isExpanded = (id: string) =>
    expandedOverrides[id] ?? (activeAncestors.has(id) || rootIds.has(id));
  const setExpanded = (id: string, expand: boolean) => {
    setExpandedOverrides((prev) => ({ ...prev, [id]: expand }));
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!renaming) return;
    renamingRef.current?.focus({ preventScroll: true });
    renamingRef.current?.select();
  }, [renaming?.id]);

  useEffect(() => {
    if (selectedDocId === lastSelectedDoc.current || !selectedDocId) return;
    lastSelectedDoc.current = selectedDocId;
    const doc = findNodeInTree(nodes, selectedDocId);
    if (!doc) return;
    const ancestors = doc.treePath
      .split("/")
      .filter((id) => id && id !== selectedDocId);
    if (ancestors.length) {
      setExpandedOverrides((prev) => ({
        ...prev,
        ...Object.fromEntries(ancestors.map((id) => [id, true])),
      }));
    }
    if (
      ancestors.length
        ? restrictedNodes.some(({ id }) => id === ancestors[0])
        : doc.isRestricted
    ) {
      setIsRestrictedSectionOpen(true);
    } else {
      setIsTeamSectionOpen(true);
    }
    setFocusedId(null);
  }, [selectedDocId, nodes]);

  const canWrite = canEditWorkspace && currentUserRole !== UserRole.VIEWER;
  const isAdmin =
    currentUserRole === UserRole.OWNER || currentUserRole === UserRole.ADMIN;
  const ownLock = (lockedBy: string | null) =>
    Boolean(
      lockedBy &&
      (lockedBy === currentUserId ||
        (lockedBy === "user-current" && kbStore.getIsDemoMode())),
    );
  const permissionFor = (node: ExtendedDocNode) =>
    kbStore.getDocEffectivePermission(node.id);
  const mayEdit = (node: ExtendedDocNode) =>
    canWrite && isAtLeastEdit(permissionFor(node));
  const canModify = (node: ExtendedDocNode) => mayEdit(node) && !node.isLocked;
  const isCreationPending = isCreatingDoc || Boolean(pendingChildParent);
  const implicitParentAuthorization =
    currentUserRole === UserRole.OWNER || kbStore.getIsDemoMode();
  const canCheckParent =
    canWrite &&
    Boolean(onAddDoc && apiClient.getToken()) &&
    !creationUnavailable &&
    !implicitParentAuthorization;
  const parentProbeId = menuNodeId || selectedDocId;
  const probedParent = parentProbeId
    ? findNodeInTree(nodes, parentProbeId)
    : null;
  const parentKey = (node: ExtendedDocNode) =>
    JSON.stringify([
      currentUserId,
      currentUserRole,
      node.workspaceId,
      node.id,
      node.updatedAt,
    ]);
  const probeKey =
    probedParent && !probedParent.isLocked ? parentKey(probedParent) : null;

  // The tree endpoint exposes visibility, not the exact editing ACL. Only request
  // detail for an active page or an open row menu, never for the entire directory.
  useEffect(() => {
    if (!canCheckParent || !parentProbeId || !probeKey) return;
    let active = true;
    void apiClient
      .getDocument(parentProbeId)
      .then((record) => {
        if (active && apiClient.getCurrentUser()?.id === currentUserId) {
          setParentCheck({
            key: probeKey,
            allowed: canCreateChildFromDocument(record),
          });
        }
      })
      .catch(() => {
        if (active) setParentCheck({ key: probeKey, allowed: false });
      });
    return () => {
      active = false;
    };
  }, [canCheckParent, parentProbeId, probeKey, currentUserId]);

  const canOfferChild = (node: ExtendedDocNode) =>
    Boolean(
      onAddDoc &&
      canModify(node) &&
      (implicitParentAuthorization ||
        (canCheckParent &&
          parentCheck?.key === parentKey(node) &&
          parentCheck.allowed)),
    );
  const canManageAcls = (node: ExtendedDocNode) =>
    canModify(node) &&
    canManageDocumentAcls(
      permissionFor(node),
      node.createdBy,
      currentUserId,
      false,
    );
  const canToggleLock = (node: ExtendedDocNode) =>
    canWrite &&
    (node.isLocked ? isAdmin || ownLock(node.lockedBy) : mayEdit(node));

  // Tree rows do not include ACL levels. Check the existing detail route for a non-owner
  // before mutating, without prefetching every document. Server authorization remains decisive.
  const verifyWrite = async (
    node: ExtendedDocNode,
    operation: "edit" | "share" | "acl" | "unlock" = "edit",
  ) => {
    if (!canWrite) return false;
    if (
      apiClient.getToken() &&
      currentUserRole &&
      currentUserRole !== UserRole.OWNER &&
      !kbStore.getIsDemoMode()
    ) {
      try {
        const record = await apiClient.getDocument(node.id);
        if (
          !mounted.current ||
          kbStore.getActiveWorkspace()?.id !== node.workspaceId ||
          apiClient.getCurrentUser()?.id !== currentUserId
        )
          return false;
        kbStore.setDocEffectivePermission(node.id, record.effectivePermission);
        const permitted =
          operation === "unlock"
            ? record.isLocked && (isAdmin || ownLock(record.lockedBy))
            : isAtLeastEdit(record.effectivePermission) &&
              (operation === "share" || !record.isLocked) &&
              (operation !== "acl" ||
                canManageDocumentAcls(
                  record.effectivePermission,
                  record.createdBy,
                  currentUserId,
                  false,
                ));
        if (!permitted)
          toast.error(
            record.isLocked
              ? "该页面已定稿，只能阅读"
              : "当前账号只有页面阅读权限",
          );
        return permitted;
      } catch (error) {
        toast.error(formatApiErrorMessage(error, "无法确认页面权限，请重试"));
        return false;
      }
    }
    return operation === "unlock"
      ? canToggleLock(node)
      : operation === "share"
        ? mayEdit(node)
        : operation === "acl"
          ? canManageAcls(node)
          : canModify(node);
  };

  const createChild = async (node: ExtendedDocNode) => {
    if (
      childCreating.current ||
      isCreatingDoc ||
      creationUnavailable ||
      !onAddDoc ||
      !canOfferChild(node)
    )
      return;
    childCreating.current = true;
    setPendingChildParent(node.id);
    const previousSelection = currentSelection.current;
    try {
      if (
        !(await verifyWrite(node)) ||
        !mounted.current ||
        previousSelection !== currentSelection.current
      )
        return;
      setExpanded(node.id, true);
      await onAddDoc(node.id);
    } finally {
      childCreating.current = false;
      if (mounted.current) setPendingChildParent(null);
    }
  };

  const focusNode = (id: string) => {
    setFocusedId(id);
    rowRefs.current.get(id)?.focus();
  };

  const startRename = async (node: ExtendedDocNode) => {
    if (!onRenameDoc || !canModify(node) || !(await verifyWrite(node))) return;
    renamingCancelled.current = false;
    setRenaming({ id: node.id, title: node.title || "" });
  };

  const finishRename = async (node: ExtendedDocNode, returnFocus: boolean) => {
    if (
      renamingCancelled.current ||
      renameSaving.current ||
      !renaming ||
      renaming.id !== node.id
    )
      return;
    const title = renaming.title.trim();
    if (!title || title === node.title) {
      setRenaming(null);
    } else if (canModify(node)) {
      renameSaving.current = true;
      try {
        const allowed = await verifyWrite(node);
        if (!allowed) {
          setRenaming(null);
        } else {
          const saved = await onRenameDoc?.(node.id, title);
          if (saved === false) return;
          setRenaming(null);
        }
      } catch (error) {
        toast.error(formatApiErrorMessage(error, "保存名称失败，请重试"));
        return;
      } finally {
        renameSaving.current = false;
      }
    } else {
      setRenaming(null);
    }
    if (returnFocus) focusNode(node.id);
  };

  const moveTo = async (
    source: ExtendedDocNode,
    target: ExtendedDocNode,
    position: DropPosition,
  ) => {
    if (isFiltered || !onMoveDoc || !canModify(source)) return;
    const dest = calculateDropDestination(
      nodes,
      source.id,
      target.id,
      position,
    );
    if (!dest) return;
    const parent = dest.targetParentId
      ? findNodeInTree(nodes, dest.targetParentId)
      : null;
    if (
      (dest.targetParentId && (!parent || !canModify(parent))) ||
      !(await verifyWrite(source))
    )
      return;
    if (parent && !(await verifyWrite(parent))) return;
    onMoveDoc(source.id, dest.targetParentId, dest.prevDocId, dest.nextDocId);
    if (position === "inside") setExpanded(target.id, true);
  };

  const siblingsOf = (node: ExtendedDocNode) => {
    const attachedParent = node.parentId
      ? findNodeInTree(nodes, node.parentId)
      : null;
    return (
      attachedParent?.children ??
      (node.isRestricted ? restrictedNodes : teamNodes)
    );
  };

  const handleNodeKeyDown = (
    node: ExtendedDocNode,
    visible: readonly ExtendedDocNode[],
    event: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    if (
      event.target !== event.currentTarget ||
      event.nativeEvent.isComposing ||
      event.defaultPrevented
    )
      return;
    const hasChildren = Boolean(node.children?.length);
    const expanded = isExpanded(node.id);
    let target: string | undefined;
    switch (event.key) {
      case "ArrowRight":
        if (hasChildren && !expanded) setExpanded(node.id, true);
        else target = node.children?.[0]?.id;
        break;
      case "ArrowLeft":
        if (hasChildren && expanded) setExpanded(node.id, false);
        else if (
          node.parentId &&
          visible.some(({ id }) => id === node.parentId)
        )
          target = node.parentId;
        break;
      case "ArrowDown":
      case "ArrowUp": {
        const after = event.key === "ArrowDown";
        if (event.altKey) {
          if (!canModify(node) || !onMoveDoc || isFiltered) return;
          const siblings = siblingsOf(node);
          const sibling =
            siblings[
              siblings.findIndex(({ id }) => id === node.id) + (after ? 1 : -1)
            ];
          if (sibling) void moveTo(node, sibling, after ? "bottom" : "top");
        } else {
          const index = visible.findIndex(({ id }) => id === node.id);
          target = visible[index + (after ? 1 : -1)]?.id;
        }
        break;
      }
      case "Home":
        target = visible[0]?.id;
        break;
      case "End":
        target = visible.at(-1)?.id;
        break;
      case "Enter":
      case " ":
        onSelectDoc(node.id);
        break;
      case "ContextMenu":
        setMenuNodeId(node.id);
        break;
      case "F10":
        if (!event.shiftKey) return;
        setMenuNodeId(node.id);
        break;
      case "F2":
        if (onRenameDoc && canModify(node)) void startRename(node);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (target) focusNode(target);
  };

  const clearDrag = () => {
    setDraggedId(null);
    setDrop(null);
  };

  const dropPositionAt = (
    event: React.DragEvent<HTMLDivElement>,
  ): DropPosition => {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const position = (event.clientY - top) / height;
    return position < 0.25 ? "top" : position > 0.75 ? "bottom" : "inside";
  };

  const renderNode = (
    node: ExtendedDocNode,
    visible: readonly ExtendedDocNode[],
    tabStop: string | null,
    level = 0,
  ) => {
    const expanded = isExpanded(node.id);
    const selected = selectedDocId === node.id;
    const hasChildren = Boolean(node.children?.length);
    const isRenaming = renaming?.id === node.id;
    const editable = canModify(node);
    const showChildAction = selected && !isRenaming && canOfferChild(node);
    const title = node.title || "无标题文稿";
    const dropHere = drop?.id === node.id ? drop.position : null;
    const siblings = siblingsOf(node);
    const index = siblings.findIndex(({ id }) => id === node.id);
    const previous = index > 0 ? siblings[index - 1] : undefined;
    const next = index >= 0 ? siblings[index + 1] : undefined;
    const actionsTabIndex = tabStop === node.id ? 0 : -1;

    const confirmMove = (event: React.DragEvent<HTMLDivElement>) => {
      if (!draggedId || !onMoveDoc || isFiltered) return null;
      const position = dropPositionAt(event);
      const source = findNodeInTree(nodes, draggedId);
      const dest = calculateDropDestination(
        nodes,
        draggedId,
        node.id,
        position,
      );
      if (!source || !dest || !canModify(source)) return null;
      const parent = dest.targetParentId
        ? findNodeInTree(nodes, dest.targetParentId)
        : null;
      if (dest.targetParentId && (!parent || !canModify(parent))) return null;
      return { source, position };
    };

    return (
      <div
        key={node.id}
        role="treeitem"
        aria-label={[
          title,
          node.isRestricted && "受限页面",
          node.isLocked && "定稿只读",
        ]
          .filter(Boolean)
          .join("，")}
        aria-level={level + 1}
        aria-expanded={hasChildren ? expanded : undefined}
        aria-selected={selected}
        tabIndex={tabStop === node.id ? 0 : -1}
        data-doc-id={node.id}
        ref={(element) => {
          if (element) rowRefs.current.set(node.id, element);
          else rowRefs.current.delete(node.id);
        }}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setFocusedId(node.id);
        }}
        onKeyDown={(event) => handleNodeKeyDown(node, visible, event)}
        className="min-w-0 outline-none [&:focus-visible>div:first-child]:ring-2 [&:focus-visible>div:first-child]:ring-inset [&:focus-visible>div:first-child]:ring-accent/50"
      >
        <div
          draggable={Boolean(
            onMoveDoc && !isFiltered && !isRenaming && editable,
          )}
          onDragStart={(event) => {
            if (!editable || isFiltered || isRenaming || !onMoveDoc) {
              event.preventDefault();
              return;
            }
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", node.id);
            setDraggedId(node.id);
          }}
          onDragEnd={clearDrag}
          onDragLeave={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            )
              setDrop(null);
          }}
          onDragOver={(event) => {
            const move = confirmMove(event);
            if (!move) {
              setDrop(null);
              return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setDrop({ id: node.id, position: move.position });
          }}
          onDrop={(event) => {
            const move = confirmMove(event);
            if (move) {
              event.preventDefault();
              void moveTo(move.source, node, move.position);
            }
            clearDrag();
          }}
          onClick={(event) => {
            if (!isRenaming && !event.defaultPrevented) {
              setFocusedId(node.id);
              onSelectDoc(node.id);
            }
          }}
          onDoubleClick={(event) => {
            if (
              !editable ||
              isRenaming ||
              (event.target as HTMLElement).closest("button,input")
            )
              return;
            void startRename(node);
          }}
          style={{ paddingInlineStart: `${Math.min(level, 6) * 11 + 5}px` }}
          className={cn(
            "nt-tree-row group relative flex min-h-10 min-w-0 cursor-pointer items-center gap-1 rounded-md pr-1 text-[13px] text-ink-muted transition-colors hover:bg-hover hover:text-ink md:min-h-8",
            selected && "is-selected font-medium text-ink",
            dropHere === "inside" &&
              "ring-1 ring-inset ring-accent bg-accent-soft",
          )}
        >
          {(dropHere === "top" || dropHere === "bottom") && (
            <span
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-accent",
                dropHere === "top" ? "top-0" : "bottom-0",
              )}
            />
          )}
          {hasChildren ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={expanded ? "收起子页面" : "展开子页面"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation();
                focusNode(node.id);
                setExpanded(node.id, !expanded);
              }}
              className={cn(actionButton, "min-w-6 md:min-w-5")}
            >
              {expanded ? (
                <ChevronDown size={13} aria-hidden="true" />
              ) : (
                <ChevronRight size={13} aria-hidden="true" />
              )}
            </button>
          ) : (
            <span aria-hidden="true" className="w-6 shrink-0 md:w-5" />
          )}
          <span
            aria-hidden="true"
            className={cn(
              "grid h-4 w-4 shrink-0 place-items-center",
              selected ? "text-accent" : "text-ink-muted",
            )}
          >
            {node.icon && node.icon !== "📄" ? (
              <DocEmblemIcon icon={node.icon} size={14} />
            ) : hasChildren ? (
              expanded ? (
                <FolderOpen size={14} />
              ) : (
                <Folder size={14} />
              )
            ) : (
              <FileText size={14} />
            )}
          </span>

          {isRenaming ? (
            <input
              ref={renamingRef}
              aria-label="页面名称"
              value={renaming.title}
              onChange={(event) =>
                setRenaming({ id: node.id, title: event.target.value })
              }
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229)
                  return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.stopPropagation();
                  void finishRename(node, true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  renamingCancelled.current = true;
                  setRenaming(null);
                  focusNode(node.id);
                }
              }}
              onBlur={() => void finishRename(node, false)}
              className="nt-input h-7 min-w-0 flex-1 px-1.5 text-xs"
            />
          ) : (
            <span title={title} className="min-w-0 flex-1 truncate">
              {title}
            </span>
          )}

          {node.isLocked && (
            <span
              title="定稿只读（与核验状态独立）"
              className="shrink-0 text-ink-muted"
            >
              <Lock size={12} aria-hidden="true" />
            </span>
          )}
          {node.isRestricted && (
            <span
              title="受限页面，仅授权成员可访问"
              className="shrink-0 text-ink-muted"
            >
              <Shield size={12} aria-hidden="true" />
            </span>
          )}

          <div
            className={cn(
              "hidden group-hover:flex group-focus-within:flex shrink-0 max-md:flex [@media(pointer:coarse)]:flex",
              menuNodeId === node.id && "flex",
            )}
            onClick={(event) => event.stopPropagation()}
          >
            <DropdownMenu
              open={menuNodeId === node.id}
              onOpenChange={(open) => setMenuNodeId(open ? node.id : null)}
            >
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  tabIndex={actionsTabIndex}
                  aria-label="页面操作菜单"
                  title="页面操作菜单"
                  className={cn(actionButton, "[@media(pointer:coarse)]:min-h-10 [@media(pointer:coarse)]:min-w-10")}
                >
                  <MoreHorizontal size={15} aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                collisionPadding={8}
                className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-56 max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto"
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  if (
                    !document.querySelector(
                      '[role="dialog"][data-state="open"]',
                    ) &&
                    rowRefs.current.get(node.id)?.isConnected
                  ) {
                    focusNode(node.id);
                  }
                }}
              >
                <DropdownMenuLabel className="whitespace-normal break-words text-xs font-medium normal-case tracking-normal">
                  {title}
                </DropdownMenuLabel>
                {onToggleFavorite && (
                  <DropdownMenuItem onSelect={() => onToggleFavorite(node.id)}>
                    <Star
                      size={13}
                      className={
                        node.isFavorite
                          ? "fill-accent text-accent"
                          : "text-ink-muted"
                      }
                      aria-hidden="true"
                    />
                    {node.isFavorite ? "取消收藏" : "收藏此文档"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={async () => {
                    const url = `${window.location.origin}${buildWorkspacePath(node.workspaceId, node.id)}`;
                    if (await copyTextToClipboard(url))
                      toast.success("已复制页面链接");
                    else
                      toast.error(
                        "复制失败：请检查浏览器剪贴板权限或复制地址栏链接",
                      );
                  }}
                >
                  <Copy size={13} aria-hidden="true" />
                  复制页面链接
                </DropdownMenuItem>
                {(editable ||
                  (mayEdit(node) && onOpenShare) ||
                  (canToggleLock(node) && onToggleLock)) && (
                  <DropdownMenuSeparator />
                )}
                {editable && onRenameDoc && (
                  <DropdownMenuItem onSelect={() => void startRename(node)}>
                    <Edit2 size={13} aria-hidden="true" />
                    重命名
                    <kbd className="ml-auto font-mono text-xs text-ink-muted">
                      F2
                    </kbd>
                  </DropdownMenuItem>
                )}
                {!showChildAction && canOfferChild(node) && (
                  <DropdownMenuItem
                    disabled={isCreationPending || creationUnavailable}
                    onSelect={() => void createChild(node)}
                  >
                    <CornerDownRight size={13} aria-hidden="true" />
                    新建子文档
                  </DropdownMenuItem>
                )}
                {mayEdit(node) && onDuplicateDoc && (
                  <>
                    <DropdownMenuItem
                      disabled={isCreatingDoc}
                      onSelect={async () => {
                        const parent = node.parentId
                          ? findNodeInTree(nodes, node.parentId)
                          : null;
                        if (parent && !(await verifyWrite(parent))) return;
                        onDuplicateDoc(node.id, false);
                      }}
                    >
                      <CopyPlus size={13} aria-hidden="true" />
                      复制为新页面
                    </DropdownMenuItem>
                    {Boolean(node.children && node.children.length > 0) && (
                      <DropdownMenuItem
                        disabled={isCreatingDoc}
                        onSelect={async () => {
                          const parent = node.parentId
                            ? findNodeInTree(nodes, node.parentId)
                            : null;
                          if (parent && !(await verifyWrite(parent))) return;
                          onDuplicateDoc(node.id, true);
                        }}
                      >
                        <Copy size={13} aria-hidden="true" />
                        复制目录及子页面
                      </DropdownMenuItem>
                    )}
                  </>
                )}
                {mayEdit(node) && onOpenShare && (
                  <DropdownMenuItem
                    onSelect={async () => {
                      if (await verifyWrite(node, "share"))
                        onOpenShare(node.id);
                    }}
                  >
                    <Share2 size={13} aria-hidden="true" />
                    分享与页面权限
                  </DropdownMenuItem>
                )}
                {canManageAcls(node) && onToggleRestricted && (
                  <DropdownMenuItem
                    onSelect={async () => {
                      if (await verifyWrite(node, "acl"))
                        onToggleRestricted(node.id);
                    }}
                  >
                    <Shield size={13} aria-hidden="true" />
                    {node.isRestricted ? "按空间角色开放" : "设为受限页面"}
                  </DropdownMenuItem>
                )}
                {canToggleLock(node) && onToggleLock && (
                  <DropdownMenuItem
                    onSelect={async () => {
                      if (
                        await verifyWrite(
                          node,
                          node.isLocked ? "unlock" : "edit",
                        )
                      )
                        onToggleLock(node.id);
                    }}
                  >
                    {node.isLocked ? (
                      <Unlock size={13} aria-hidden="true" />
                    ) : (
                      <Lock size={13} aria-hidden="true" />
                    )}
                    {node.isLocked ? "解除定稿锁定" : "设为定稿只读"}
                  </DropdownMenuItem>
                )}
                {!isFiltered && editable && onMoveDoc && (previous || next) && (
                  <>
                    <DropdownMenuItem
                      disabled={!previous}
                      onSelect={() =>
                        previous && void moveTo(node, previous, "top")
                      }
                    >
                      <ArrowUp size={13} aria-hidden="true" />
                      向上移动
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!next}
                      onSelect={() => next && void moveTo(node, next, "bottom")}
                    >
                      <ArrowDown size={13} aria-hidden="true" />
                      向下移动
                    </DropdownMenuItem>
                  </>
                )}
                {editable && onDeleteDoc && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        onSelect={async () => {
                          if (!(await verifyWrite(node))) return;
                          const countDescendants = (n: ExtendedDocNode): number =>
                            (n.children || []).reduce(
                              (sum, child) => sum + 1 + countDescendants(child),
                              0,
                            );
                          const descendantCount = countDescendants(node);
                          if (descendantCount > 0) {
                            setPendingDeleteNode({
                              id: node.id,
                              title: node.title || "未命名知识页",
                              descendantCount,
                            });
                            return;
                          }
                          onDeleteDoc(node.id);
                        }}
                      className="text-rose-700 dark:text-rose-300"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      移入回收站
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        {showChildAction && (
          <div
            className="min-w-0"
            style={{ paddingInlineStart: `${Math.min(level, 5) * 11 + 28}px` }}
          >
            <button
              type="button"
              disabled={isCreationPending || creationUnavailable}
              aria-label="新建子文档"
              title={`在《${title}》下新建子文档`}
              aria-busy={pendingChildParent === node.id}
              onClick={() => void createChild(node)}
              className="nt-focus inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-accent hover:bg-accent-soft disabled:opacity-50 [@media(pointer:coarse)]:min-h-10"
            >
              <CornerDownRight size={13} aria-hidden="true" />
              <span>
                {pendingChildParent === node.id ? "新建中…" : "新建子文档"}
              </span>
            </button>
          </div>
        )}
        {expanded && hasChildren && (
          <div role="group" className="relative min-w-0 py-0.5">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 border-l border-line"
              style={{ insetInlineStart: `${Math.min(level, 5) * 11 + 16}px` }}
            />
            {node.children!.map((child) =>
              renderNode(child, visible, tabStop, level + 1),
            )}
          </div>
        )}
      </div>
    );
  };

  const renderSection = (
    items: ExtendedDocNode[],
    expanded: boolean,
    setOpen: (open: boolean) => void,
    restricted: boolean,
  ) => {
    const id = `${sectionId}-${restricted ? "restricted" : "team"}`;
    const label = restricted ? "受限页面" : "知识库目录";
    const visible = visibleTreeNodes(items, isExpanded);
    const tabStop = directoryTabStop(visible, focusedId, selectedDocId);
    return (
      <section aria-label={label} className="min-w-0">
        <div className="flex min-w-0 flex-nowrap items-center justify-between gap-1 px-1">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setOpen(!expanded)}
            className="nt-focus flex h-7 min-w-0 items-center gap-1 rounded-md px-1 text-xs font-medium text-ink hover:bg-hover"
          >
            {expanded ? (
              <ChevronDown size={12} className="shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight size={12} className="shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{label}</span>
          </button>
          {!restricted && (
            <div className="flex shrink-0 items-center gap-0.5">
              {directoryFilter}
              {directoryFilter && canWrite && onAddDoc && (
                <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-line" />
              )}
              {canWrite && onAddDoc && (
                <div className="inline-flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setOpen(true);
                      void onAddDoc(null);
                    }}
                    aria-label="新建文档"
                    aria-busy={isCreatingDoc && !pendingChildParent}
                    disabled={isCreationPending || creationUnavailable}
                    className="h-6 gap-0.5 rounded-md px-1.5 text-[11.5px] font-normal text-ink-muted hover:bg-hover hover:text-ink"
                  >
                    <Plus size={12} aria-hidden="true" />
                    {isCreatingDoc && !pendingChildParent ? "新建中…" : "新建"}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="更多新建选项"
                        disabled={isCreationPending || creationUnavailable}
                        className="h-6 w-5 rounded-md text-ink-muted hover:bg-hover hover:text-ink"
                      >
                        <ChevronDown size={11} aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="w-56 max-w-[calc(100vw-16px)]"
                    >
                      {onOpenTemplates && (
                        <DropdownMenuItem
                          aria-label="从模板新建"
                          onSelect={onOpenTemplates}
                        >
                          <LayoutTemplate size={14} aria-hidden="true" />
                          <span className="flex flex-col">
                            <span>从模板新建</span>
                            <span className="text-xs text-ink-muted">
                              含 Markdown 导入
                            </span>
                          </span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onSelect={() => {
                          setIsRestrictedSectionOpen(true);
                          void onAddDoc(null, true);
                        }}
                      >
                        <Shield size={14} aria-hidden="true" />
                        新建受限页面
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </div>
          )}
        </div>
        {!restricted && directoryFilterNotice}
        {!restricted && creationHint && (
          <div className="px-2 pb-1 text-xs leading-relaxed text-ink-muted">
            {creationHint}
          </div>
        )}
        <div id={id} hidden={!expanded} className="mt-0.5">
          {expanded &&
            (items.length > 0 ? (
              <div
                role="tree"
                aria-label={`${label}树`}
                className="space-y-0.5"
              >
                {items.map((node) => renderNode(node, visible, tabStop))}
              </div>
            ) : (
              <p className="pl-6 pt-1.5 text-xs text-ink-muted">
                {isFiltered
                  ? "此分组未匹配所选标签"
                  : restricted
                    ? "暂无可见的受限页面"
                    : "暂无团队文档"}
              </p>
            ))}
        </div>
      </section>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 pb-1">
      {renderSection(teamNodes, isTeamSectionOpen, setIsTeamSectionOpen, false)}
      {(restrictedNodes.length > 0 || hasVisibleRestrictedRoots || canWrite) &&
        renderSection(
          restrictedNodes,
          isRestrictedSectionOpen,
          setIsRestrictedSectionOpen,
          true,
        )}
      {pendingDeleteNode && onDeleteDoc && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingDeleteNode(null);
          }}
          title={`将《${pendingDeleteNode.title}》及子页面移入回收站？`}
          description={`此操作将同时把《${pendingDeleteNode.title}》及其下属的 ${pendingDeleteNode.descendantCount} 篇未删除子页面一并移入回收站。此前已被单独删除的子页面会继续保留在回收站中。`}
          confirmText={`移入回收站（共 ${pendingDeleteNode.descendantCount + 1} 篇）`}
          onConfirm={() => {
            const targetId = pendingDeleteNode.id;
            setPendingDeleteNode(null);
            onDeleteDoc(targetId);
          }}
        />
      )}
    </div>
  );
};
