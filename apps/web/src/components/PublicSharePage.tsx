import { useState } from 'react';
import { AuthScreen } from './AuthScreen';
import { useShareAccount } from './PublicShare/useShareAccount';
import { Dialog, DialogContent, DialogTitle, DialogClose, DialogDescription } from './ui/dialog';
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Clock, Lock, RefreshCw } from 'lucide-react';
import { ShareDiscussion } from './PublicShare/ShareDiscussion';
import { ShareAttachments } from './PublicShare/ShareFiles';
import { ShareHeader } from './PublicShare/ShareHeader';
import { SharePasswordGate } from './PublicShare/SharePasswordGate';
import { ShareChapterSidebar, ShareMobileNavDialog } from './PublicShare/ShareChapterSidebar';
import { ShareDesktopOutline, ShareMobileOutline } from './PublicShare/ShareOutlineNav';
import { usePublicShareSession } from './PublicShare/usePublicShareSession';
import { formatDocUpdatedTime } from './PublicShare/shareReaderHelpers';
import './PublicShare/reader.css';
import { ReadOnlyDocument } from './Editor/ReadOnlyDocument';
import { FormulaText } from './Editor/FormulaText';
import { DocEmblemIcon } from './Editor/emblems';
import { Button } from './ui';

export function PublicSharePage({ token }: { token: string }) {
  return <PublicShareSession key={token} token={token} />;
}

function PublicShareSession({ token }: { token: string }) {
  const {
    metadata,
    doc,
    treeSearch,
    setTreeSearch,
    expandedIds,
    switchingDocId,
    chapterSwitchBlocked,
    mobileNavOpen,
    setMobileNavOpen,
    mobileOutlineOpen,
    setMobileOutlineOpen,
    password,
    setPassword,
    error,
    clearError,
    initialLoading,
    verifying,
    retryLoad,
    guestName,
    setGuestName,
    activeHeadingId,
    readingProgress,
    menuTrigger,
    titleRef,
    articleRef,
    effectiveIncludeChildren,
    filteredTreeBranches,
    flatChapters,
    hasDirectoryTree,
    chapterContext,
    headings,
    readingMetrics,
    canExport,
    canDiscuss,
    protectCopy,
    currentTitle,
    verify,
    selectChapter,
    toggleTreeExpand,
    handleOutlineJump,
    onDraftChange,
    onWritePendingChange,
  } = usePublicShareSession(token);
  const { account, setAccount, member, external } = useShareAccount(doc?.id);
  const [login, setLogin] = useState(false);

  return (
    <div className="nt-public min-h-dvh bg-canvas text-ink">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-1 focus:z-50 focus:bg-surface focus:p-3 print:hidden"
        href={doc ? '#share-document' : '#share-access'}
      >
        跳到主要内容
      </a>

      <Dialog open={login} onOpenChange={setLogin}>
        <DialogContent className="h-dvh w-full max-w-none overflow-auto border-0 bg-canvas p-0">
          <DialogTitle className="sr-only">登录或注册</DialogTitle>
          <DialogDescription className="sr-only">完成后回到当前分享页</DialogDescription>
          <DialogClose className="absolute right-20 top-6 z-10 rounded-md bg-surface px-3 py-2 text-sm text-accent sm:right-24 sm:top-9">返回分享页</DialogClose>
          <AuthScreen context="share" onAuthenticated={user => { setAccount(user); setLogin(false); }} />
        </DialogContent>
      </Dialog>
      <ShareHeader
        accountName={account?.username}
        member={member}
        onLogin={() => setLogin(true)}
        token={token}
        metadata={metadata}
        doc={doc}
        hasDirectoryTree={hasDirectoryTree}
        effectiveIncludeChildren={effectiveIncludeChildren}
        canDiscuss={canDiscuss}
        canExport={canExport}
        mobileNavOpen={mobileNavOpen}
        readingProgress={readingProgress}
        menuTriggerRef={menuTrigger}
        onOpenMobileNav={() => setMobileNavOpen(true)}
      />

      {external && (
        <p className="border-b border-line bg-surface px-4 py-2 text-center text-xs text-ink-muted print:hidden">
          {account?.username}，你正在通过分享链接访问。如需编辑，请联系空间管理员邀请你加入并授权。
        </p>
      )}

      {chapterSwitchBlocked && (
        <p role="status" className="sticky top-[var(--nt-reader-header-height,53px)] z-20 border-b border-line bg-canvas px-4 py-2.5 text-center text-[13px] text-ink print:hidden">
          本章讨论有操作正在提交，请等提交完成后再切换章节。
        </p>
      )}

      {error && (
        <div role="alert" className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 text-[13px] text-status-danger sm:px-5 print:hidden">
          <span>{error}</span>
          {!doc && !initialLoading && !metadata?.hasPassword && (
            <Button variant="outline" onClick={retryLoad}>
              <RefreshCw size={14} aria-hidden="true" />重试
            </Button>
          )}
          {doc && <Button variant="ghost" onClick={clearError}>关闭</Button>}
        </div>
      )}

      {!doc && (
        <SharePasswordGate
          metadata={metadata}
          initialLoading={initialLoading}
          effectiveIncludeChildren={effectiveIncludeChildren}
          currentTitle={currentTitle}
          password={password}
          verifying={verifying}
          onPasswordChange={setPassword}
          onSubmit={verify}
        />
      )}

      {doc && (
        <div className="nt-reader-layout" data-directory={hasDirectoryTree} data-outline={headings.length > 0}>
          {hasDirectoryTree && (
            <ShareChapterSidebar
              activeDocId={doc.id}
              chapterCount={flatChapters.length}
              filteredTreeBranches={filteredTreeBranches}
              treeSearch={treeSearch}
              expandedIds={expandedIds}
              onTreeSearchChange={setTreeSearch}
              onToggleExpand={toggleTreeExpand}
              onSelectChapter={(id) => void selectChapter(id)}
            />
          )}

          <main id="share-document" className="noter-share-print min-w-0" tabIndex={-1}>
            <div className="nt-reader-page">
              {hasDirectoryTree && chapterContext.trail.length > 1 && (
                <nav aria-label="章节路径" className="mb-4 flex flex-wrap items-center gap-y-1 text-xs text-ink-muted print:hidden">
                  {chapterContext.trail.slice(0, -1).map((item) => (
                    <span key={item.id} className="inline-flex max-w-full items-center gap-1">
                      <button
                        type="button"
                        className="truncate rounded px-1 py-1 hover:bg-hover hover:text-ink"
                        title={item.title}
                        onClick={() => void selectChapter(item.id)}
                      >
                        {item.title || '无标题章节'}
                      </button>
                      <ChevronRight size={13} aria-hidden="true" className="shrink-0" />
                    </span>
                  ))}
                  <span aria-current="page" className="pl-1">第 {chapterContext.currentIndex + 1} 章</span>
                </nav>
              )}

              <h1
                tabIndex={-1}
                ref={titleRef}
                className="flex items-start gap-2.5 text-[24px] font-semibold leading-snug tracking-tight outline-none sm:text-[28px]"
              >
                {doc.icon && (
                  <span className="mt-1 shrink-0 text-ink-muted print:hidden">
                    <DocEmblemIcon icon={doc.icon} size={23} />
                  </span>
                )}
                <span className="min-w-0 [overflow-wrap:anywhere]">{currentTitle}</span>
              </h1>

              <div className="mb-5 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-4 text-xs text-ink-muted print:hidden">
                {doc.isLocked && (
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Lock size={13} aria-hidden="true" />已定稿只读
                  </span>
                )}
                <span>
                  {canDiscuss ? '可评论' : '仅阅读'}
                  {!canExport ? ' · 禁止导出' : ''}
                  {protectCopy ? ' · 限制复制' : ''}
                </span>
                {doc.updatedAt && (
                  <span className="inline-flex items-center gap-1">
                    <Clock size={13} aria-hidden="true" />更新于 {formatDocUpdatedTime(doc.updatedAt)}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <BookOpen size={13} aria-hidden="true" />
                  {readingMetrics.wordCount} 字 · 约 {readingMetrics.readingMinutes} 分钟
                </span>
                {hasDirectoryTree && chapterContext.currentIndex >= 0 && (
                  <span className="tabular-nums">{chapterContext.currentIndex + 1} / {flatChapters.length} 章</span>
                )}
              </div>

              <ShareMobileOutline
                headings={headings}
                activeHeadingId={activeHeadingId}
                mobileOutlineOpen={mobileOutlineOpen}
                onToggleOpen={() => setMobileOutlineOpen((previous) => !previous)}
                onOutlineJump={handleOutlineJump}
              />

              {switchingDocId && (
                <p className="mb-3 text-[13px] text-accent" role="status">正在加载章节正文…</p>
              )}

              <article
                key={'body:' + doc.id}
                ref={articleRef}
                data-share-print-allowed={canExport}
                aria-busy={Boolean(switchingDocId)}
                className={protectCopy ? 'select-none' : undefined}
                onCopy={protectCopy ? (event) => event.preventDefault() : undefined}
                onContextMenu={protectCopy ? (event) => event.preventDefault() : undefined}
              >
                {doc.contentAst?.content?.length ? (
                  <ReadOnlyDocument ast={doc.contentAst} shareToken={token} disableFiles={!canExport} />
                ) : (
                  <div className="whitespace-pre-wrap">
                    <FormulaText text={doc.contentMd || '此文档暂无正文。'} />
                  </div>
                )}
              </article>

              {canExport && <ShareAttachments key={'attachments:' + doc.id} token={token} docId={doc.id} />}

              {hasDirectoryTree && (chapterContext.prev || chapterContext.next) && (
                <nav aria-label="章节翻页" className="mt-8 flex flex-wrap justify-between gap-3 border-t border-line pt-4 sm:gap-4 print:hidden">
                  {chapterContext.prev && (
                    <button
                      type="button"
                      className="nt-reader-step text-left"
                      disabled={Boolean(switchingDocId)}
                      onClick={() => void selectChapter(chapterContext.prev!.id)}
                    >
                      <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                        <ArrowLeft size={14} aria-hidden="true" />上一章
                      </span>
                      <span className="block truncate font-medium">{chapterContext.prev.title || '无标题章节'}</span>
                    </button>
                  )}
                  {chapterContext.next && (
                    <button
                      type="button"
                      className="nt-reader-step ml-auto text-right"
                      disabled={Boolean(switchingDocId)}
                      onClick={() => void selectChapter(chapterContext.next!.id)}
                    >
                      <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                        下一章<ArrowRight size={14} aria-hidden="true" />
                      </span>
                      <span className="block truncate font-medium">{chapterContext.next.title || '无标题章节'}</span>
                    </button>
                  )}
                </nav>
              )}

              {canDiscuss && (
                <ShareDiscussion
                  accountName={account?.username}
                  token={token}
                  docId={doc.id}
                  switching={Boolean(switchingDocId)}
                  guestName={guestName}
                  onGuestNameChange={setGuestName}
                  onDraftChange={onDraftChange}
                  onWritePendingChange={onWritePendingChange}
                />
              )}
            </div>
          </main>

          <ShareDesktopOutline
            headings={headings}
            activeHeadingId={activeHeadingId}
            readingProgress={readingProgress}
            onOutlineJump={handleOutlineJump}
          />
        </div>
      )}

      {hasDirectoryTree && doc && (
        <ShareMobileNavDialog
          open={mobileNavOpen}
          menuTriggerRef={menuTrigger}
          onOpenChange={setMobileNavOpen}
          activeDocId={doc.id}
          chapterCount={flatChapters.length}
          filteredTreeBranches={filteredTreeBranches}
          treeSearch={treeSearch}
          expandedIds={expandedIds}
          onTreeSearchChange={setTreeSearch}
          onToggleExpand={toggleTreeExpand}
          onSelectChapter={(id) => void selectChapter(id)}
        />
      )}
    </div>
  );
}
