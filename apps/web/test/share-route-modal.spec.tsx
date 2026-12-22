import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AclItemDto, SharePermission } from '@syncnote/shared';
import App, { readShareToken } from '../src/App';
import {
  ShareModal,
  buildShareSnippet,
  buildShareUrl,
  saveDocumentAclDraft,
} from '../src/components/Modals/ShareModal';
import { apiClient } from '../src/services/apiClient';
import { kbStore } from '../src/services/knowledgeBaseStore';
import {
  buildAppPath,
  buildWorkspacePath,
  resolveAppBasePath,
} from '../src/services/workspaceNavigation';

vi.mock('../src/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/components/ui')>();
  return {
    ...actual,
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
      open ? <div data-testid="mock-dialog">{children}</div> : null,
    DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
    DialogTitle: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <h2 className={className}>{children}</h2>
    ),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Share routes, reverse-proxy subpaths, and ShareModal ACL draft state', () => {
  it('parses root and reverse-proxy subpath share routes accurately', () => {
    expect(readShareToken('/share/abc')).toBe('abc');
    expect(readShareToken('/share/abc/')).toBe('abc');
    expect(readShareToken('/noter/share/abc')).toBe('abc');
    expect(readShareToken('/team/kb/share/abc/')).toBe('abc');

    expect(readShareToken('/share')).toBeNull();
    expect(readShareToken('/share/')).toBeNull();
    expect(readShareToken('/noter/share')).toBeNull();
    expect(readShareToken('/noter/share/')).toBeNull();
    expect(readShareToken('/noter/share/a/b')).toBeNull();
    expect(readShareToken('/share/a/b')).toBeNull();
    expect(readShareToken('/share/%E4%B8%AD%E6%96%87')).toBeNull();
    expect(readShareToken('/share/%ZZ')).toBeNull();

    expect(readShareToken('/')).toBeUndefined();
    expect(readShareToken('/noter/')).toBeUndefined();
    expect(readShareToken('/docs')).toBeUndefined();
    expect(readShareToken('/shared/abc')).toBeUndefined();
    expect(readShareToken('/noter/share-docs')).toBeUndefined();
  });

  it('resolves base paths and builds share & workspace URLs for root and subpath proxies', () => {
    expect(resolveAppBasePath('/')).toBe('/');
    expect(resolveAppBasePath('/share/')).toBe('/');
    expect(resolveAppBasePath('/noter/')).toBe('/noter/');
    expect(resolveAppBasePath('/noter/share/abc')).toBe('/noter/');
    expect(resolveAppBasePath('/team/kb/share/')).toBe('/team/kb/');

    expect(buildAppPath('share/tok-1', '/')).toBe('/share/tok-1');
    expect(buildAppPath('share/tok-1', '/noter/')).toBe('/noter/share/tok-1');

    expect(buildShareUrl('tok-1', 'https://kb.noter.local')).toBe(
      'https://kb.noter.local/share/tok-1',
    );
    expect(buildShareUrl('tok-1', 'https://kb.noter.local', '/noter/')).toBe(
      'https://kb.noter.local/noter/share/tok-1',
    );

    expect(buildWorkspacePath('ws-b', 'doc-b', '/?docId=doc-b&modal=comments')).toBe(
      '/?workspaceId=ws-b&docId=doc-b&modal=comments',
    );
    expect(buildWorkspacePath('ws-b', 'doc-b', '/noter/?docId=doc-b&modal=comments')).toBe(
      '/noter/?workspaceId=ws-b&docId=doc-b&modal=comments',
    );

    vi.stubGlobal('window', {
      location: { origin: 'https://proxy.example', pathname: '/noter/' },
    });
    expect(buildShareUrl('tok-sub')).toBe('https://proxy.example/noter/share/tok-sub');
    expect(buildShareUrl('tok-sub', 'https://custom.example')).toBe(
      'https://custom.example/noter/share/tok-sub',
    );

    vi.unstubAllGlobals();
    vi.stubEnv('BASE_URL', '/noter/');
    expect(buildShareUrl('tok-env', 'https://env.example')).toBe(
      'https://env.example/noter/share/tok-env',
    );
  });

  it('renders subpath-aware links in App invalid-share status and ShareModal preview anchor', () => {
    vi.stubGlobal('window', {
      location: { origin: 'https://proxy.example', pathname: '/noter/share/' },
    });
    const invalidHtml = renderToStaticMarkup(<App />);
    expect(invalidHtml).toContain('共享链接不完整或不可用');
    expect(invalidHtml).toContain('href="/noter/"');

    vi.stubGlobal('window', {
      location: { origin: 'https://proxy.example', pathname: '/noter/' },
    });
    vi.spyOn(apiClient, 'getToken').mockReturnValue('');
    vi.spyOn(kbStore, 'findDoc').mockReturnValue(null);
    vi.spyOn(kbStore, 'getShares').mockReturnValue([
      {
        id: 's-1',
        docId: 'doc-1',
        shareToken: 'tok-sub-preview',
        hasPassword: false,
        permission: SharePermission.READ,
        allowExport: true,
        disableCopy: false,
        includeChildren: false,
        expiresAt: null,
        createdAt: '2026-12-17T00:00:00.000Z',
      },
    ]);

    const snippet = buildShareSnippet(
      '代理路径文档',
      {
        shareToken: 'tok-sub-preview',
        permission: SharePermission.READ,
        allowExport: true,
        expiresAt: null,
        hasPassword: false,
      },
    );
    expect(snippet).toContain('https://proxy.example/noter/share/tok-sub-preview');
    expect(buildAppPath(`share/${encodeURIComponent('tok-sub-preview')}`)).toBe(
      '/noter/share/tok-sub-preview',
    );

    const modalHtml = renderToStaticMarkup(
      <ShareModal isOpen={true} docId="doc-1" docTitle="代理路径文档" onClose={() => {}} />,
    );
    expect(modalHtml).toContain('代理路径文档');
    expect(modalHtml).toContain('请先登录团队账号，再管理分享与权限。');
    expect(modalHtml).not.toContain('tok-sub-preview');
  });

  it('preserves selected memberId and grant when setDocumentAcls rejects, and clears only after add succeeds', async () => {
    const existingEntry: AclItemDto = {
      userId: 'user-1',
      username: '张三',
      email: 'u1@example.com',
      permission: 'READ',
    };
    const addedEntry: AclItemDto = {
      userId: 'user-2',
      username: '李四',
      email: 'u2@example.com',
      permission: 'EDIT',
    };

    const setSpy = vi
      .spyOn(kbStore, 'setDocumentAcls')
      .mockRejectedValueOnce(new Error('权限保存失败'));

    let draft = { memberId: 'user-2', grant: 'EDIT' as const };

    await expect(
      saveDocumentAclDraft({
        docId: 'doc-1',
        nextRestricted: true,
        nextList: [existingEntry, { userId: draft.memberId, permission: draft.grant }],
        clearDraftOnSuccess: true,
        currentDraft: draft,
        saveAcls: (id, flag, list) => kbStore.setDocumentAcls(id, flag, list),
      }),
    ).rejects.toThrow('权限保存失败');

    // Rejection must leave the user's selected memberId & grant untouched.
    expect(draft).toEqual({ memberId: 'user-2', grant: 'EDIT' });

    // Removing an unrelated existing member must also keep pending add-member draft intact.
    setSpy.mockResolvedValueOnce({ isRestricted: true, whitelist: [] });
    const afterRemove = await saveDocumentAclDraft({
      docId: 'doc-1',
      nextRestricted: true,
      nextList: [],
      clearDraftOnSuccess: false,
      currentDraft: draft,
      saveAcls: (id, flag, list) => kbStore.setDocumentAcls(id, flag, list),
    });
    expect(afterRemove.memberId).toBe('user-2');
    expect(afterRemove.grant).toBe('EDIT');

    // Adding the member succeeds -> clears memberId and resets grant to 'READ'.
    setSpy.mockResolvedValueOnce({ isRestricted: true, whitelist: [addedEntry] });
    const afterAdd = await saveDocumentAclDraft({
      docId: 'doc-1',
      nextRestricted: true,
      nextList: [{ userId: draft.memberId, permission: draft.grant }],
      clearDraftOnSuccess: true,
      currentDraft: draft,
      saveAcls: (id, flag, list) => kbStore.setDocumentAcls(id, flag, list),
    });
    expect(afterAdd.restricted).toBe(true);
    expect(afterAdd.whitelist).toEqual([addedEntry]);
    expect(afterAdd.memberId).toBe('');
    expect(afterAdd.grant).toBe('READ');
  });
});
