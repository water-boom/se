import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { kbStore, ExtendedDocNode, BreadcrumbItem, TagItem } from '../../../services/knowledgeBaseStore';

export const READ_FIRST_STORAGE_KEY = 'noter_read_first_mode';
export const SHOW_TOOLBAR_STORAGE_KEY = 'noter_show_toolbar';

export function getShowToolbarPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    const raw = window.localStorage.getItem(SHOW_TOOLBAR_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setShowToolbarPreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SHOW_TOOLBAR_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function getReadFirstPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    const raw = window.localStorage.getItem(READ_FIRST_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setReadFirstPreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(READ_FIRST_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors in restricted environments
  }
}

export interface UseDocumentMetadataSyncParams {
  docId: string;
  title: string;
  internalYdoc: Y.Doc;
  isEditorReadOnlyRef: React.MutableRefObject<boolean>;
  resolvedTheme: 'light' | 'dark';
  currentUserName: string;
  onTitleChange?: (newTitle: string) => boolean | void | Promise<boolean | void>;
}

export function useDocumentMetadataSync({
  docId,
  title,
  internalYdoc,
  isEditorReadOnlyRef,
  resolvedTheme,
  currentUserName,
  onTitleChange,
}: UseDocumentMetadataSyncParams) {
  const [localTitle, setLocalTitle] = useState(title);
  const titleFocused = useRef(false);
  const titleDirty = useRef(false);
  const titleTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [docEmoji, setDocEmoji] = useState('📄');
  const [coverGradient, setCoverGradient] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>(() =>
    kbStore.getBreadcrumbTrail(docId),
  );
  const [workspaceTags, setWorkspaceTags] = useState<TagItem[]>(() => kbStore.getTags());
  const [attachedTagIds, setAttachedTagIds] = useState<string[]>(
    () => kbStore.findDoc(docId)?.tags || [],
  );
  const [isRestrictedDoc, setIsRestrictedDoc] = useState<boolean>(
    () => Boolean(kbStore.findDoc(docId)?.isRestricted),
  );
  const [adjacentDocs, setAdjacentDocs] = useState<{
    prev: ExtendedDocNode | null;
    next: ExtendedDocNode | null;
  }>(() => kbStore.getAdjacentDocs(docId));
  const [docReviewAt, setDocReviewAt] = useState<string | null>(
    () => kbStore.findDoc(docId)?.reviewAt ?? kbStore.getLockState(docId).reviewAt ?? null,
  );
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [showFormattingBar, setShowFormattingBar] = useState<boolean>(() =>
    getShowToolbarPreference(),
  );
  const [isFullWidth, setIsFullWidth] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('noter:full-width') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncStore = () => {
      const currentNode = kbStore.findDoc(docId);
      setBreadcrumbs(kbStore.getBreadcrumbTrail(docId));
      setWorkspaceTags([...kbStore.getTags()]);
      setAttachedTagIds([...(currentNode?.tags || [])]);
      setIsRestrictedDoc(Boolean(currentNode?.isRestricted));
      setAdjacentDocs(kbStore.getAdjacentDocs(docId));
      setDocReviewAt(currentNode?.reviewAt ?? kbStore.getLockState(docId).reviewAt ?? null);
      if (currentNode) {
        setDocEmoji(currentNode.icon || '📄');
        setCoverGradient(currentNode.cover || null);
        if (currentNode.title && !titleFocused.current) {
          setLocalTitle(currentNode.title);
        }
      } else {
        setDocEmoji('📄');
        setCoverGradient(null);
      }
    };
    syncStore();
    return kbStore.subscribe(syncStore);
  }, [docId]);

  useEffect(() => {
    if (!titleFocused.current) setLocalTitle(title);
  }, [title]);

  useEffect(() => {
    if (typeof CSS !== 'undefined' && CSS.supports && CSS.supports('field-sizing', 'content')) return;
    if (titleTextareaRef.current) {
      titleTextareaRef.current.style.height = 'auto';
      titleTextareaRef.current.style.height = `${titleTextareaRef.current.scrollHeight}px`;
    }
  }, [localTitle]);

  useEffect(() => {
    const ymeta = internalYdoc.getMap('metadata');
    const yIcon = ymeta.get('icon') as string | undefined;
    const yCover = ymeta.get('cover') as string | undefined | null;
    const yTitle = ymeta.get('title') as string | undefined;

    if (yIcon) {
      setDocEmoji(yIcon);
      kbStore.applyRemoteDocMeta(docId, { icon: yIcon });
    } else if (!isEditorReadOnlyRef.current) {
      const docNode = kbStore.findDoc(docId);
      if (docNode?.icon) ymeta.set('icon', docNode.icon);
    }

    if (yCover !== undefined) {
      setCoverGradient(yCover);
      kbStore.applyRemoteDocMeta(docId, { cover: yCover });
    } else if (!isEditorReadOnlyRef.current) {
      const docNode = kbStore.findDoc(docId);
      if (docNode?.cover) ymeta.set('cover', docNode.cover);
    }

    if (yTitle && yTitle !== title && !titleFocused.current) {
      setLocalTitle(yTitle);
    }

    const observer = (event: Y.YMapEvent<any>) => {
      if (event.transaction.local) return;
      if (event.keysChanged.has('icon')) {
        const newIcon = (ymeta.get('icon') as string) || '📄';
        setDocEmoji(newIcon);
        kbStore.applyRemoteDocMeta(docId, { icon: newIcon });
      }
      if (event.keysChanged.has('cover')) {
        const newCover = (ymeta.get('cover') as string | null) || null;
        setCoverGradient(newCover);
        kbStore.applyRemoteDocMeta(docId, { cover: newCover });
      }
      if (event.keysChanged.has('title')) {
        const newTitle = ymeta.get('title') as string;
        if (newTitle !== undefined && !titleFocused.current) {
          setLocalTitle(newTitle);
          kbStore.applyRemoteDocMeta(docId, { title: newTitle });
        }
      }
    };

    ymeta.observe(observer);
    return () => ymeta.unobserve(observer);
  }, [internalYdoc, docId, title, isEditorReadOnlyRef]);

  const handleEmojiSelect = useCallback(
    (emoji: string) => {
      setDocEmoji(emoji);
      internalYdoc.getMap('metadata').set('icon', emoji);
      kbStore.updateDocMeta(docId, { icon: emoji });
    },
    [docId, internalYdoc],
  );

  const handleCoverSelect = useCallback(
    (gradient: string | null) => {
      setCoverGradient(gradient);
      const ymeta = internalYdoc.getMap('metadata');
      if (gradient) ymeta.set('cover', gradient);
      else ymeta.delete('cover');
      kbStore.updateDocMeta(docId, { cover: gradient });
    },
    [docId, internalYdoc],
  );

  const handleTitleChange = useCallback(
    (val: string) => {
      titleDirty.current = true;
      setLocalTitle(val);
      internalYdoc.getMap('metadata').set('title', val);
    },
    [internalYdoc],
  );

  const handleTitleFocus = useCallback(() => {
    titleFocused.current = true;
    titleDirty.current = false;
  }, []);

  const handleTitleBlur = useCallback(async () => {
    const wasDirty = titleDirty.current;
    titleFocused.current = false;
    titleDirty.current = false;
    const nextTitle = localTitle.trim();
    if (!nextTitle || nextTitle === title) {
      setLocalTitle(title);
      if (wasDirty) {
        internalYdoc.getMap('metadata').set('title', title);
      }
      return;
    }
    const saved = await onTitleChange?.(nextTitle);
    if (saved === false && !titleFocused.current) {
      setLocalTitle(title);
      internalYdoc.getMap('metadata').set('title', title);
    }
  }, [localTitle, onTitleChange, title, internalYdoc]);

  const toggleFullWidth = useCallback(() => {
    setIsFullWidth((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('noter:full-width', String(next));
      } catch {}
      return next;
    });
  }, []);

  const toggleFormattingBar = useCallback(() => {
    setShowFormattingBar((prev) => {
      const next = !prev;
      setShowToolbarPreference(next);
      return next;
    });
  }, []);

  const watermarkDataUri = useMemo(() => {
    if (!watermarkEnabled) return '';
    const fill = resolvedTheme === 'dark' ? 'rgba(242,239,233,0.045)' : 'rgba(25,25,24,0.045)';
    const label = `Noter · ${currentUserName || 'Internal'}`;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='210'><text x='50%' y='50%' fill='${fill}' font-family='monospace' font-size='11' letter-spacing='1.5' text-anchor='middle' transform='rotate(-26 160 105)'>${label}</text></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [watermarkEnabled, resolvedTheme, currentUserName]);

  return {
    localTitle,
    titleTextareaRef,
    docEmoji,
    coverGradient,
    breadcrumbs,
    workspaceTags,
    attachedTagIds,
    isRestrictedDoc,
    adjacentDocs,
    docReviewAt,
    setDocReviewAt,
    isFullWidth,
    toggleFullWidth,
    showFormattingBar,
    toggleFormattingBar,
    watermarkEnabled,
    setWatermarkEnabled,
    watermarkDataUri,
    handleEmojiSelect,
    handleCoverSelect,
    handleTitleChange,
    handleTitleFocus,
    handleTitleBlur,
  };
}
