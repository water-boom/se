import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import MarkdownIt from 'markdown-it';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { IndexeddbPersistence } from 'y-indexeddb';
import { toast } from 'sonner';
import { DocPermission, normalizeDocPermission } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient, ApiRequestError } from '../../../services/apiClient';
import { useCollaborationState } from '../useCollaborationState';
import { classifyDraft, readLegacyDraft } from '../collabDraft';
import {
  documentOpenIssueForCollaboration,
  documentOpenIssueForStatus,
  type DocumentOpenIssue,
} from '../documentEntryState';

const PROVIDER_RETRY_DELAY_MS = 2000;
const LOCAL_DRAFT_CHECK_TIMEOUT_MS = 2500;
const LOCAL_AUTHORITY_KEY = 'noter-authority-vector';
const LOCAL_DRAFT_REPLAY = Symbol('noter-local-draft-replay');
const offlineMdRenderer = new MarkdownIt({ html: false, breaks: true });

export interface CollabUser {
  id?: string;
  name: string;
  color: string;
  avatar?: string;
}

export interface DraftNotice {
  pending?: boolean;
  unavailable?: boolean;
  separate?: Uint8Array[];
}

export interface DocumentIdentity {
  docId: string;
  workspaceId: string;
  creatorId: string | null;
}

export interface UseCollabConnectionParams {
  docId: string;
  token: string;
  serverUrl: string;
  currentUser: CollabUser;
  externalDoc?: Y.Doc;
  externalProvider?: HocuspocusProvider;
  forceReadOnly: boolean;
  readModeRef: React.MutableRefObject<boolean>;
  canSaveSnapshotRef: React.MutableRefObject<boolean>;
  onDocumentAccessLost?: () => void;
}

export function useCollabConnection({
  docId,
  token,
  serverUrl,
  currentUser,
  externalDoc,
  externalProvider,
  forceReadOnly,
  readModeRef,
  canSaveSnapshotRef,
  onDocumentAccessLost,
}: UseCollabConnectionParams) {
  const [internalYdoc, setInternalYdoc] = useState(() => externalDoc || new Y.Doc());
  const [serverReadOnly, setServerReadOnly] = useState(false);
  const [docEffectivePerm, setDocEffectivePerm] = useState<DocPermission | null>(null);
  const [documentIdentity, setDocumentIdentity] = useState<DocumentIdentity>();
  const resumeDraft = useRef<(() => void) | undefined>();
  const [draftNotice, setDraftNotice] = useState<DraftNotice>({});
  const [draftChecked, setDraftChecked] = useState(false);
  const [hasSyncedBody, setHasSyncedBody] = useState(false);
  const [openIssue, setOpenIssue] = useState<DocumentOpenIssue | null>(null);
  const [openAttempt, setOpenAttempt] = useState(0);
  const connectionBinding = useRef<{ doc: Y.Doc; revision: string; actor?: string }>();
  const accessLostCallback = useRef(onDocumentAccessLost);
  accessLostCallback.current = onDocumentAccessLost;
  const [activeUsers, setActiveUsers] = useState<CollabUser[]>([]);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isSynced, setIsSynced] = useState<boolean>(false);
  const [retryingSave, setRetryingSave] = useState<boolean>(false);
  const retrySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(externalProvider || null);

  const { isOnline, isSaving, setIsSaving, saveFailed, setSaveFailed, savedSnapshot } =
    useCollaborationState(internalYdoc);

  useEffect(() => {
    return () => {
      if (retrySaveTimerRef.current) clearTimeout(retrySaveTimerRef.current);
    };
  }, []);

  // Initial server/draft hydration is not a new edit awaiting persistence.
  const [reviewContentPending, setReviewContentPending] = useState(false);
  const [reviewPersistenceEpoch, bumpReviewPersistenceEpoch] = useState(0);
  const wasCollaborationSynced = useRef(false);
  wasCollaborationSynced.current = isSynced;

  useEffect(() => {
    setReviewContentPending(false);
    const trackLiveUpdate = () => {
      if (!wasCollaborationSynced.current) return;
      const acknowledged = savedSnapshot.current;
      setReviewContentPending(!acknowledged || !Y.equalSnapshots(Y.snapshot(internalYdoc), acknowledged));
    };
    internalYdoc.on('update', trackLiveUpdate);
    return () => internalYdoc.off('update', trackLiveUpdate);
  }, [internalYdoc, savedSnapshot]);

  const handleStatelessRef = useRef<(event: { payload: string }) => void>(() => {});
  handleStatelessRef.current = ({ payload }: { payload: string }) => {
    try {
      const message = JSON.parse(payload);
      if (message.type === 'DOCUMENT_SAVE_FAILED') {
        setSaveFailed(true);
        setRetryingSave(false);
        if (retrySaveTimerRef.current) {
          clearTimeout(retrySaveTimerRef.current);
          retrySaveTimerRef.current = null;
        }
      }
      if (message.type === 'DOCUMENT_SAVE_RECOVERED') {
        setSaveFailed(false);
        setRetryingSave(false);
        if (retrySaveTimerRef.current) {
          clearTimeout(retrySaveTimerRef.current);
          retrySaveTimerRef.current = null;
        }
      }
      if (message.type === 'DOCUMENT_SAVED' && Array.isArray(message.snapshot)) {
        const ack = Y.decodeSnapshot(Uint8Array.from(message.snapshot));
        savedSnapshot.current = ack;
        const contentPending = !Y.equalSnapshots(Y.snapshot(internalYdoc), ack);
        setIsSaving(contentPending);
        if (!contentPending) {
          setReviewContentPending(false);
          bumpReviewPersistenceEpoch((epoch) => epoch + 1);
        }
      }
      if (message.type === 'DOC_LOCKED' || message.type === 'DOC_UNLOCKED') {
        kbStore.applyLockEvent(docId, message);
      }
      if (message.type === 'DOCUMENT_LOCK_REJECTED') {
        setServerReadOnly(true);
        toast.warning('文档已被定稿锁定，编辑写入已被拦截');
      }
      if (message.type === 'DOCUMENT_ACCESS') {
        setServerReadOnly(Boolean(message.readOnly));
        if (message.permission) {
          const normalized = normalizeDocPermission(message.permission);
          setDocEffectivePerm(normalized);
          kbStore.setDocEffectivePermission(docId, normalized);
        }
      }
      if (message.type === 'VERSION_RESTORED_RESET') {
        setIsSynced(false);
        provider?.destroy();
        // The revision in the cache key keeps historical drafts separate. Do not delete them.
        setInternalYdoc(new Y.Doc());
      }
    } catch {
      // Ignore unrelated stateless messages.
    }
  };

  useEffect(() => {
    if (externalProvider) {
      setProvider(externalProvider);
      setDraftChecked(true);
      return;
    }
    if (!token) {
      setProvider(null);
      setIsConnected(false);
      setIsSynced(true);
      setHasSyncedBody(true);
      setDraftChecked(true);
      return;
    }

    let stopped = false;
    let accessBlocked = false;
    let everSynced = false;
    let p: HocuspocusProvider | undefined;
    let cache: IndexeddbPersistence | undefined;
    let detached: Y.Doc | undefined;
    let authorityWritable = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let recordLocalEdit:
      | ((update: Uint8Array, origin: unknown, doc: Y.Doc, transaction: Y.Transaction) => void)
      | undefined;

    setIsSynced(false);
    setHasSyncedBody(false);
    setOpenIssue(null);
    setDraftChecked(false);
    setDraftNotice({});
    resumeDraft.current = undefined;

    const preventAccess = (issue: 'unavailable' | 'session') => {
      if (stopped || accessBlocked) return;
      accessBlocked = true;
      authorityWritable = false;
      if (openTimer) clearTimeout(openTimer);
      if (retryTimer) clearTimeout(retryTimer);
      setOpenIssue(issue);
      setSaveFailed(false);
      setServerReadOnly(true);
      setIsConnected(false);
      setIsSynced(false);
      setHasSyncedBody(false);
      setDocEffectivePerm(DocPermission.NONE);
      setDraftNotice({});
      resumeDraft.current = undefined;
      kbStore.setDocEffectivePermission(docId, DocPermission.NONE);
      accessLostCallback.current?.();
      // Close the refused socket without clearing previously saved user-local history.
      queueMicrotask(() => {
        if (!stopped) p?.destroy();
      });
    };

    const setupDraft = async (revision: string) => {
      if (!currentUser.id || typeof indexedDB === 'undefined' || !p) {
        if (!stopped) setDraftChecked(true);
        return;
      }
      // Server data is authoritative at the first completed sync, not at component creation.
      // Initialize a separate draft document first, never connecting IndexedDB directly to the provider.
      const authoritativeVector = Y.encodeStateVector(internalYdoc);
      const base = `syncnote-draft:${currentUser.id}:${docId}:${revision}`;
      const pending: Uint8Array[] = [];
      const separate: Uint8Array[] = [];
      let readyForWrites = false;
      let storageUnavailable = false;
      try {
        detached = new Y.Doc();
        cache = new IndexeddbPersistence(`${base}:authoritative`, detached);
        const stable = detached;
        const adapter = cache;
        const deadline = new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('读取本机草稿超时')), LOCAL_DRAFT_CHECK_TIMEOUT_MS);
        });
        const [authority, legacy] = await Promise.race([
          Promise.all([
            adapter.whenSynced.then(() => adapter.get(LOCAL_AUTHORITY_KEY)),
            readLegacyDraft(base).catch(() => {
              storageUnavailable = true;
              return null;
            }),
          ]),
          deadline,
        ]);
        if (stopped || accessBlocked) return;
        const inspect = (candidate: Y.Doc, anchor?: Uint8Array) => {
          const outcome = classifyDraft(internalYdoc, candidate, anchor);
          if (outcome === 'separate') separate.push(Y.encodeStateAsUpdate(candidate));
          if (outcome === 'compatible') pending.push(Y.encodeStateAsUpdate(candidate));
          return outcome;
        };
        const marker =
          authority instanceof ArrayBuffer
            ? new Uint8Array(authority)
            : authority instanceof Uint8Array
              ? authority
              : undefined;
        const stableOutcome = inspect(stable, marker);
        readyForWrites = stableOutcome !== 'separate';
        if (legacy) {
          const old = new Y.Doc();
          try {
            Y.applyUpdate(old, legacy);
            inspect(old);
          } finally {
            old.destroy();
          }
        }
        if (readyForWrites) {
          if (!marker || stableOutcome === 'covered') {
            await Promise.race([
              adapter.set(LOCAL_AUTHORITY_KEY, Uint8Array.from(authoritativeVector).buffer),
              deadline,
            ]);
          }
          if (stopped || accessBlocked) return;
          recordLocalEdit = (_update, origin, _doc, transaction) => {
            if (accessBlocked || (!transaction.local && origin !== LOCAL_DRAFT_REPLAY)) return;
            try {
              // Capture dependencies of this real edit too. Merely opening or reading a doc
              // does not save the remote state as a new draft.
              const delta = Y.encodeStateAsUpdate(internalYdoc, Y.encodeStateVector(stable));
              Y.applyUpdate(stable, delta);
            } catch {
              if (!stopped) setDraftNotice((notice) => ({ ...notice, unavailable: true }));
            }
          };
          internalYdoc.on('update', recordLocalEdit);
        }
      } catch {
        storageUnavailable = true;
      } finally {
        if (timeout) clearTimeout(timeout);
        if (!stopped && !accessBlocked) {
          setDraftNotice({
            pending: pending.length > 0,
            separate: separate.length ? separate : undefined,
            unavailable: storageUnavailable || (!readyForWrites && separate.length > 0),
          });
          resumeDraft.current = () => {
            if (stopped || !p?.isSynced || !authorityWritable || kbStore.getLockState(docId).isLocked) {
              return;
            }
            const update = pending.length ? Y.mergeUpdates(pending) : null;
            if (update && !Y.snapshotContainsUpdate(Y.snapshot(internalYdoc), update)) {
              setIsSaving(true);
              setReviewContentPending(true);
              Y.applyUpdate(internalYdoc, update, LOCAL_DRAFT_REPLAY);
            }
            pending.length = 0;
            setDraftNotice((notice) => (notice.pending ? { ...notice, pending: false } : notice));
          };
          if (!readModeRef.current) resumeDraft.current();
          setDraftChecked(true);
        }
      }
    };

    let authRefreshAttempted = false;
    const boot = () => {
      if (stopped || accessBlocked) return;
      void apiClient
        .getDocument(docId)
        .then((record) => {
          if (stopped || accessBlocked) return;
          const revision = record.collabRevision || 'initial';
          const previous = connectionBinding.current;
          if (
            previous?.doc === internalYdoc &&
            (previous.revision !== revision || previous.actor !== currentUser.id)
          ) {
            // A manual reconnect can discover a restore that happened while offline.
            // A new revision must start with an empty Y.Doc, not with the prior tree.
            setInternalYdoc(new Y.Doc());
            return;
          }
          connectionBinding.current = { doc: internalYdoc, revision, actor: currentUser.id };
          const normalizedPerm = normalizeDocPermission(record.effectivePermission);
          if (normalizedPerm === DocPermission.NONE) {
            preventAccess('unavailable');
            return;
          }
          setDocEffectivePerm(normalizedPerm);
          setDocumentIdentity({
            docId,
            workspaceId: record.workspaceId,
            creatorId: record.createdBy || null,
          });
          kbStore.setDocEffectivePermission(docId, normalizedPerm);
          if (record.isLocked) {
            kbStore.applyLockEvent(docId, {
              type: 'DOC_LOCKED',
              lockedBy: record.lockedBy || undefined,
              username: record.lockedByName || undefined,
              lockedAt: record.lockedAt || undefined,
              lockReason: record.lockReason ?? null,
              reviewAt: record.reviewAt,
            });
          } else {
            kbStore.applyLockEvent(docId, { type: 'DOC_UNLOCKED', reviewAt: record.reviewAt });
          }

          let initialized = false;
          const prepareIfWritable = () => {
            if (stopped || !p?.isSynced) return;
            const mayCache = !forceReadOnly && authorityWritable && !kbStore.getLockState(docId).isLocked;
            if (!initialized && mayCache) {
              initialized = true;
              setDraftChecked(false);
              void setupDraft(revision);
            } else if (!initialized) {
              setDraftChecked(true);
            } else if (!readModeRef.current) {
              resumeDraft.current?.();
            }
          };

          p = new HocuspocusProvider({
            url: serverUrl,
            name: docId,
            token: async () =>
              JSON.stringify({ accessToken: apiClient.getToken() || token, revision }),
            document: internalYdoc,
            onAuthenticated: ({ scope }) => {
              if (stopped) return;
              authRefreshAttempted = false;
              authorityWritable = scope === 'read-write';
              setServerReadOnly(!authorityWritable);
            },
            onSynced: ({ state }) => {
              if (stopped || accessBlocked) return;
              setIsSynced(state);
              if (!state) return;
              everSynced = true;
              if (openTimer) clearTimeout(openTimer);
              setOpenIssue(null);
              setHasSyncedBody(true);
              const ack = savedSnapshot.current;
              if (ack && Y.equalSnapshots(Y.snapshot(internalYdoc), ack)) setIsSaving(false);
              prepareIfWritable();
            },
            onStateless: (event) => {
              if (stopped || accessBlocked) return;
              handleStatelessRef.current(event);
              try {
                const message = JSON.parse(event.payload);
                if (message.type === 'DOC_LOCKED' || message.type === 'DOCUMENT_LOCK_REJECTED') {
                  authorityWritable = false;
                }
                if (message.type === 'DOCUMENT_ACCESS') {
                  if (
                    message.permission &&
                    normalizeDocPermission(message.permission) === DocPermission.NONE
                  ) {
                    preventAccess('unavailable');
                    return;
                  }
                  authorityWritable = message.readOnly === false;
                  prepareIfWritable();
                }
              } catch {
                /* unrelated provider message */
              }
            },
            onAuthenticationFailed: ({ reason }) => {
              if (stopped || accessBlocked) return;
              setIsSynced(false);
              if (reason === 'DOCUMENT_RESTORED') {
                p?.destroy();
                setInternalYdoc(new Y.Doc());
                return;
              }
              const issue = documentOpenIssueForCollaboration(reason);
              if (issue === 'session' && !authRefreshAttempted) {
                authRefreshAttempted = true;
                void apiClient
                  .refreshAccessToken()
                  .then((refreshed) => {
                    if (stopped || accessBlocked) return;
                    if (refreshed) {
                      const prev = p;
                      p = undefined;
                      prev?.destroy();
                      setProvider(null);
                      boot();
                      return;
                    }
                    preventAccess('session');
                  })
                  .catch(() => {
                    if (!stopped && !accessBlocked) preventAccess('session');
                  });
                return;
              }
              preventAccess(issue);
            },
            onConnect: () => {
              if (!stopped && !accessBlocked) setIsConnected(true);
            },
            onDisconnect: () => {
              if (!stopped && !accessBlocked) {
                setIsConnected(false);
                setIsSynced(false);
              }
            },
            onClose: ({ event }) => {
              if (stopped || accessBlocked) return;
              if (event.code === 4403) {
                preventAccess(documentOpenIssueForCollaboration(event.reason));
                return;
              }
              setIsConnected(false);
              setIsSynced(false);
              if (everSynced || event.code === 1006) setOpenIssue('retryable');
            },
          });
          setProvider(p);
          setSaveFailed(false);
        })
        .catch((error) => {
          if (stopped || accessBlocked) return;
          const issue = documentOpenIssueForStatus(
            error instanceof ApiRequestError ? error.status : undefined,
          );
          if (issue !== 'retryable') {
            preventAccess(issue);
            return;
          }
          setIsSynced(false);
          setOpenIssue(issue);
          const rateLimit = error instanceof ApiRequestError ? error.retryAfterSeconds : undefined;
          retryTimer = setTimeout(boot, Math.max(PROVIDER_RETRY_DELAY_MS, (rateLimit || 0) * 1000));
        });
    };

    openTimer = setTimeout(() => {
      if (!stopped && !accessBlocked && !everSynced) setOpenIssue('retryable');
    }, 12000);
    boot();

    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (timeout) clearTimeout(timeout);
      if (openTimer) clearTimeout(openTimer);
      if (recordLocalEdit) internalYdoc.off('update', recordLocalEdit);
      p?.destroy();
      if (cache) {
        void cache.destroy().catch(() => {}).finally(() => detached?.destroy());
      }
    };
  }, [
    docId,
    token,
    serverUrl,
    internalYdoc,
    externalProvider,
    forceReadOnly,
    currentUser.id,
    openAttempt,
    savedSnapshot,
    setIsSaving,
    setSaveFailed,
    readModeRef,
  ]);

  useEffect(() => {
    if (!externalProvider) return;
    const handleSynced = ({ state }: { state: boolean }) => {
      setIsSynced(state);
      if (state) setHasSyncedBody(true);
    };
    const handleDisconnect = () => setIsSynced(false);
    const onStateless = (event: { payload: string }) => handleStatelessRef.current(event);
    handleSynced({ state: externalProvider.isSynced });
    externalProvider.on('synced', handleSynced);
    externalProvider.on('disconnect', handleDisconnect);
    externalProvider.on('stateless', onStateless);
    return () => {
      externalProvider.off('synced', handleSynced);
      externalProvider.off('disconnect', handleDisconnect);
      externalProvider.off('stateless', onStateless);
    };
  }, [externalProvider]);

  useEffect(() => {
    if (!provider || !provider.awareness) return;
    provider.setAwarenessField('user', currentUser);

    const updateUsers = () => {
      if (!provider.awareness) return;
      const states = Array.from(provider.awareness.getStates().values());
      const users = states.map((s: any) => s.user).filter(Boolean) as CollabUser[];
      // 同一用户多标签页/重连残留会产生重复 awareness 条目，按 id（缺省按姓名）去重
      const seen = new Set<string>();
      const unique = users.filter((u) => {
        const key = u.id || u.name;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      setActiveUsers(unique);
    };

    provider.awareness.on('change', updateUsers);
    updateUsers();

    return () => {
      provider.awareness?.off('change', updateUsers);
    };
  }, [provider, currentUser]);

  useEffect(() => {
    if (!token) return;
    const waiting = new AbortController();
    const unregister = kbStore.registerDocumentSaveBarrier(docId, async () => {
      if (!provider?.isSynced || !canSaveSnapshotRef.current) {
        throw new Error('文稿尚未同步，或没有保存快照的权限。');
      }
      const ack = savedSnapshot.current;
      if (ack && Y.equalSnapshots(Y.snapshot(internalYdoc), ack)) return;
      const requiredUpdate = Y.encodeStateAsUpdate(internalYdoc);

      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          window.clearTimeout(timeout);
          provider.off('stateless', checkSaved);
          provider.off('disconnect', interrupted);
          waiting.signal.removeEventListener('abort', interrupted);
          if (error) reject(error);
          else resolve();
        };
        const checkSaved = () => {
          const persisted = savedSnapshot.current;
          if (persisted && Y.snapshotContainsUpdate(persisted, requiredUpdate)) finish();
        };
        const interrupted = () => finish(new Error('协同连接已变化，请重新保存快照。'));
        const timeout = window.setTimeout(
          () => finish(new Error('正文尚未保存，请稍后重试。')),
          12000,
        );
        waiting.signal.addEventListener('abort', interrupted, { once: true });
        provider.on('stateless', checkSaved);
        provider.on('disconnect', interrupted);
      });
    });
    return () => {
      waiting.abort();
      unregister();
    };
  }, [docId, internalYdoc, provider, savedSnapshot, token, canSaveSnapshotRef]);

  const retryOpen = useCallback(() => {
    setOpenAttempt((value) => value + 1);
  }, []);

  const retrySave = useCallback(() => {
    if (!provider || !isConnected || serverReadOnly || forceReadOnly) return;
    setRetryingSave(true);
    try {
      provider.sendStateless(JSON.stringify({ type: 'RETRY_SAVE' }));
    } catch {
      setRetryingSave(false);
      return;
    }
    if (retrySaveTimerRef.current) clearTimeout(retrySaveTimerRef.current);
    retrySaveTimerRef.current = setTimeout(() => {
      setRetryingSave(false);
      retrySaveTimerRef.current = null;
    }, 6000);
  }, [provider, isConnected, serverReadOnly, forceReadOnly]);

  const offlineFallback = useMemo(() => {
    if (!token || isOnline || hasSyncedBody) return undefined;
    const ast = kbStore.getDocContentAst(docId);
    if (ast?.type === 'doc' && Array.isArray(ast.content) && ast.content.length > 0) return ast;
    const markdown = kbStore.findDoc(docId)?.contentMd?.trim();
    return markdown ? offlineMdRenderer.render(markdown) : undefined;
  }, [docId, token, isOnline, hasSyncedBody, isSynced]);

  return {
    internalYdoc,
    provider,
    serverReadOnly,
    docEffectivePerm,
    documentIdentity,
    resumeDraft,
    draftNotice,
    draftChecked,
    hasSyncedBody,
    openIssue,
    retryOpen,
    retrySave,
    retryingSave,
    offlineFallback,
    activeUsers,
    isConnected,
    isSynced,
    isOnline,
    isSaving,
    saveFailed,
    reviewContentPending,
    reviewPersistenceEpoch,
  };
}
