import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DocumentDetailResponse } from '@syncnote/shared';
import { DocPermission } from '@syncnote/shared';
import { PublicSharePage } from '../src/components/PublicSharePage';
import {
  bindShareHeadingAnchors,
  buildShareChapterSearch,
  extractAstHeadings,
} from '../src/components/PublicShare/shareReaderHelpers';
import {
  attachShareHistoryListeners,
  performShareChapterSwitch,
  type ShareChapterSwitchRuntime,
  type ShareHistoryWindowLike,
} from '../src/components/PublicShare/usePublicShareSession';

interface MockHeadingElement {
  tagName: string;
  textContent: string;
  id: string;
  tabIndex: number;
  style: { scrollMarginTop: string };
}

function makeDoc(id: string, title: string): DocumentDetailResponse {
  return {
    id,
    workspaceId: 'ws-1',
    parentId: id === 'doc-a' ? null : 'doc-a',
    title,
    treePath: `/${id}/`,
    rank: 'h00000',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    isDeleted: false,
    contentAst: { type: 'doc', content: [] },
    contentMd: title,
    currentVersion: 1,
    createdBy: 'u-1',
    effectivePermission: DocPermission.READ,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMemoryHistoryWindow(initialUrl: string) {
  let cursor = 0;
  const stack = [initialUrl];
  const listeners: Record<'popstate' | 'hashchange', Set<() => void>> = {
    popstate: new Set(),
    hashchange: new Set(),
  };
  const url = new URL(initialUrl, 'https://noter.local');

  const pushStateSpy = vi.fn((_data: unknown, _unused: string, nextUrl?: string | URL | null) => {
    const target = String(nextUrl ?? '');
    stack.splice(cursor + 1);
    stack.push(target);
    cursor += 1;
    const resolved = new URL(target, url.origin);
    url.pathname = resolved.pathname;
    url.search = resolved.search;
  });

  const win: ShareHistoryWindowLike & {
    dispatch: (type: 'popstate' | 'hashchange') => void;
    back: () => void;
    stack: string[];
    listenerCounts: () => { popstate: number; hashchange: number };
    pushStateSpy: typeof pushStateSpy;
  } = {
    location: {
      get href() {
        return url.href;
      },
      get pathname() {
        return url.pathname;
      },
      get search() {
        return url.search;
      },
    },
    pushStateSpy,
    history: {
      pushState(data, unused, nextUrl) {
        pushStateSpy(data, unused, nextUrl);
      },
      replaceState(_data, _unused, nextUrl) {
        const target = String(nextUrl ?? '');
        stack[cursor] = target;
        const resolved = new URL(target, url.origin);
        url.pathname = resolved.pathname;
        url.search = resolved.search;
      },
    },
    addEventListener(type, listener) {
      listeners[type].add(listener);
    },
    removeEventListener(type, listener) {
      listeners[type].delete(listener);
    },
    dispatch(type) {
      for (const listener of listeners[type]) {
        listener();
      }
    },
    back() {
      if (cursor > 0) {
        cursor -= 1;
        const resolved = new URL(stack[cursor], url.origin);
        url.pathname = resolved.pathname;
        url.search = resolved.search;
      }
      win.dispatch('popstate');
    },
    stack,
    listenerCounts: () => ({
      popstate: listeners.popstate.size,
      hashchange: listeners.hashchange.size,
    }),
  };

  return win;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PublicShare reader regression fixes', () => {
  it('aligns extractAstHeadings and DOM anchor IDs 1-to-1 when H4-H6 appear before and between H1-H3', () => {
    const ast = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: '前置四级标题' }] },
        { type: 'heading', attrs: { level: 5 }, content: [{ type: 'text', text: '   ' }] },
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '一级总览' }] },
        { type: 'heading', attrs: { level: 6 }, content: [{ type: 'text', text: '六级补充说明' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '二级模块' }] },
        { type: 'heading', attrs: { level: 5 }, content: [{ type: 'text', text: '五级细则' }] },
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '三级收尾' }] },
      ],
    };

    const headings = extractAstHeadings(ast);
    expect(headings).toEqual([
      { id: 'share-heading-0', level: 3, text: '前置四级标题' },
      { id: 'share-heading-1', level: 1, text: '一级总览' },
      { id: 'share-heading-2', level: 3, text: '六级补充说明' },
      { id: 'share-heading-3', level: 2, text: '二级模块' },
      { id: 'share-heading-4', level: 3, text: '五级细则' },
      { id: 'share-heading-5', level: 3, text: '三级收尾' },
    ]);

    const mockDomNodes: MockHeadingElement[] = [
      { tagName: 'H4', textContent: '前置四级标题', id: '', tabIndex: 0, style: { scrollMarginTop: '' } },
      { tagName: 'H5', textContent: '   ', id: '', tabIndex: 0, style: { scrollMarginTop: '' } },
      { tagName: 'H1', textContent: '一级总览', id: '', tabIndex: 0, style: { scrollMarginTop: '' } },
      { tagName: 'H6', textContent: '六级补充说明', id: '', tabIndex: 0, style: { scrollMarginTop: '' } },
      { tagName: 'H2', textContent: '二级模块', id: '', tabIndex: 0, style: { scrollMarginTop: '' } },
      { tagName: 'H5', textContent: '五级细则', id: '', tabIndex: 0, style: { scrollMarginTop: '' } },
      { tagName: 'H3', textContent: '三级收尾', id: '', tabIndex: 0, style: { scrollMarginTop: '' } },
    ];

    const fakeContainer = {
      querySelectorAll: (selector: string) => {
        const allowedTags = new Set(selector.split(',').map((item) => item.trim().toUpperCase()));
        return mockDomNodes.filter((node) => allowedTags.has(node.tagName)) as unknown as HTMLElement[];
      },
    };

    const bound = bindShareHeadingAnchors(fakeContainer, headings);
    expect(bound).toHaveLength(6);
    expect(mockDomNodes.filter((n) => n.textContent.trim()).map((n) => ({ text: n.textContent, id: n.id, tabIndex: n.tabIndex }))).toEqual([
      { text: '前置四级标题', id: 'share-heading-0', tabIndex: -1 },
      { text: '一级总览', id: 'share-heading-1', tabIndex: -1 },
      { text: '六级补充说明', id: 'share-heading-2', tabIndex: -1 },
      { text: '二级模块', id: 'share-heading-3', tabIndex: -1 },
      { text: '五级细则', id: 'share-heading-4', tabIndex: -1 },
      { text: '三级收尾', id: 'share-heading-5', tabIndex: -1 },
    ]);
    // 空白标题不参与锚点分配，避免后续索引错位
    expect(mockDomNodes[1].id).toBe('');
  });

  it('cancels in-flight A -> B switch on popstate back to A and ignores stale B resolution', async () => {
    const docA = makeDoc('doc-a', '第一章 A');
    const docB = makeDoc('doc-b', '第二章 B');
    const deferredB = createDeferred<DocumentDetailResponse>();
    const win = createMemoryHistoryWindow('/share/tk?doc=doc-a');

    let displayedDoc: DocumentDetailResponse | null = docA;
    let switchingState: string | null = null;

    const activeRequestRef = { current: 0 };
    const currentDocIdRef = { current: docA.id };
    const rootDocIdRef = { current: 'doc-root' };
    const switchingDocIdRef = { current: null as string | null };
    const docRef = { current: docA as DocumentDetailResponse | null };
    const selectChapterRef = {
      current: async (_targetDocId: string, _options?: { skipPushState?: boolean }) => {},
    };

    const runtime: ShareChapterSwitchRuntime = {
      activeRequestRef,
      currentDocIdRef,
      rootDocIdRef,
      switchingDocIdRef,
      docRef,
      hasUnsentDraftRef: { current: false },
      discussionWritePendingRef: { current: false },
      closeMobilePanels: () => {},
      setSwitchingDocId: (id) => {
        switchingDocIdRef.current = id;
        switchingState = id;
      },
      setChapterSwitchBlocked: () => {},
      setError: () => {},
      applyDoc: (next) => {
        displayedDoc = next;
        docRef.current = next;
        currentDocIdRef.current = next.id;
      },
      fetchDocument: (docId) => {
        if (docId === 'doc-b') return deferredB.promise;
        return Promise.resolve(makeDoc(docId, docId));
      },
      rememberDisplayedHistory: () => {},
      restoreDisplayedHistory: () => {},
      confirmDiscardDraft: () => true,
      onAfterChapterApplied: () => {},
      win,
    };

    selectChapterRef.current = (targetDocId, options) => performShareChapterSwitch(runtime, targetDocId, options);
    const detach = attachShareHistoryListeners(win, {
      currentDocIdRef,
      rootDocIdRef,
      selectChapterRef,
      rememberDisplayedHistory: () => {},
    });

    expect(win.listenerCounts()).toEqual({ popstate: 1, hashchange: 1 });

    // 1. 发起 A -> B 切换（请求尚在途）
    const pendingB = selectChapterRef.current('doc-b');
    expect(switchingState).toBe('doc-b');

    // 2. 在 B 返回前立即触发浏览器 popstate 回到 A（如从锚点历史或快速后退返回 ?doc=doc-a）
    win.dispatch('popstate');
    await Promise.resolve();

    expect(switchingState).toBeNull();
    expect(displayedDoc?.id).toBe('doc-a');
    expect(currentDocIdRef.current).toBe('doc-a');

    // 3. 迟到的 B 响应返回，不得覆盖当前 A，也不得向 history push B
    deferredB.resolve(docB);
    await pendingB;

    expect(displayedDoc?.id).toBe('doc-a');
    expect(currentDocIdRef.current).toBe('doc-a');
    expect(win.pushStateSpy).not.toHaveBeenCalled();
    expect(win.stack).toEqual(['/share/tk?doc=doc-a']);

    detach();
    expect(win.listenerCounts()).toEqual({ popstate: 0, hashchange: 0 });
  });

  it('keeps history synced across rapid A -> B -> C switches and Back -> Back without dropping popstate', async () => {
    const docRoot = makeDoc('doc-root', '首页');
    const docB = makeDoc('doc-b', '章节 B');
    const docC = makeDoc('doc-c', '章节 C');

    const deferredB = createDeferred<DocumentDetailResponse>();
    const deferredC = createDeferred<DocumentDetailResponse>();
    const win = createMemoryHistoryWindow('/share/tk');

    let displayedDoc: DocumentDetailResponse = docRoot;
    const activeRequestRef = { current: 0 };
    const currentDocIdRef = { current: docRoot.id };
    const rootDocIdRef = { current: docRoot.id };
    const switchingDocIdRef = { current: null as string | null };
    const docRef = { current: docRoot as DocumentDetailResponse | null };
    const selectChapterRef = {
      current: async (_targetDocId: string, _options?: { skipPushState?: boolean }) => {},
    };

    const runtime: ShareChapterSwitchRuntime = {
      activeRequestRef,
      currentDocIdRef,
      rootDocIdRef,
      switchingDocIdRef,
      docRef,
      hasUnsentDraftRef: { current: false },
      discussionWritePendingRef: { current: false },
      closeMobilePanels: () => {},
      setSwitchingDocId: (id) => {
        switchingDocIdRef.current = id;
      },
      setChapterSwitchBlocked: () => {},
      setError: () => {},
      applyDoc: (next) => {
        displayedDoc = next;
        docRef.current = next;
        currentDocIdRef.current = next.id;
      },
      fetchDocument: (docId) => {
        if (docId === 'doc-b') return deferredB.promise;
        if (docId === 'doc-c') return deferredC.promise;
        if (docId === 'doc-root') return Promise.resolve(docRoot);
        return Promise.resolve(makeDoc(docId, docId));
      },
      rememberDisplayedHistory: () => {},
      restoreDisplayedHistory: (docId) => {
        const search = buildShareChapterSearch(win.location.search, docId, rootDocIdRef.current);
        win.history.replaceState({ docId }, '', win.location.pathname + search);
      },
      confirmDiscardDraft: () => true,
      onAfterChapterApplied: () => {},
      win,
    };

    selectChapterRef.current = (targetDocId, options) => performShareChapterSwitch(runtime, targetDocId, options);
    const detach = attachShareHistoryListeners(win, {
      currentDocIdRef,
      rootDocIdRef,
      selectChapterRef,
      rememberDisplayedHistory: () => {},
    });

    // 快速连点 B -> C，B 尚未完成即被 C 抢占
    const pB = selectChapterRef.current('doc-b');
    const pC = selectChapterRef.current('doc-c');
    deferredC.resolve(docC);
    await pC;
    deferredB.resolve(docB);
    await pB;

    expect(displayedDoc.id).toBe('doc-c');
    expect(win.stack).toEqual(['/share/tk', '/share/tk?doc=doc-c']);

    // 在 C 再点击打开 B，并完成切换
    const pB2 = selectChapterRef.current('doc-b');
    // fetchDocument('doc-b') 复用 deferredB，已 resolve
    await pB2;
    expect(displayedDoc.id).toBe('doc-b');
    expect(win.stack).toEqual(['/share/tk', '/share/tk?doc=doc-c', '/share/tk?doc=doc-b']);

    // 连续两次 Back：B -> C -> root
    win.back();
    await new Promise((r) => setTimeout(r, 0));
    expect(displayedDoc.id).toBe('doc-c');

    win.back();
    await new Promise((r) => setTimeout(r, 0));
    expect(displayedDoc.id).toBe('doc-root');
    expect(win.stack).toEqual(['/share/tk', '/share/tk?doc=doc-c', '/share/tk?doc=doc-b']);

    detach();
  });

  it('renders refactored PublicSharePage cleanly in SSR markup', () => {
    const html = renderToStaticMarkup(<PublicSharePage token="test-token" />);
    expect(html).toContain('nt-public');
    expect(html).toContain('正在打开分享内容');
  });
});
