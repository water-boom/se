import React, { useEffect, useState, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import {
  Bold,
  Italic,
  Strikethrough,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Lock,
  Unlock,
  Share2,
  History,
  MessageSquare,
  Download,
  AlertCircle,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { kbStore, LockState } from '../../services/knowledgeBaseStore';

export function markdownToHtml(md: string): string {
  if (!md) return '<p></p>';
  const lines = md.split('\n');
  const result: string[] = [];
  let inList = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) {
      if (inList) {
        result.push('</ul>');
        inList = false;
      }
      continue;
    }

    // Format bold and code marks
    line = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    line = line.replace(/`(.*?)`/g, '<code>$1</code>');

    if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) {
        result.push('<ul>');
        inList = true;
      }
      result.push(`<li>${line.slice(2)}</li>`);
      continue;
    } else if (inList) {
      result.push('</ul>');
      inList = false;
    }

    if (line.startsWith('### ')) {
      result.push(`<h3>${line.slice(4)}</h3>`);
    } else if (line.startsWith('## ')) {
      result.push(`<h2>${line.slice(3)}</h2>`);
    } else if (line.startsWith('# ')) {
      result.push(`<h1>${line.slice(2)}</h1>`);
    } else if (line.startsWith('> ')) {
      result.push(`<blockquote><p>${line.slice(2)}</p></blockquote>`);
    } else {
      result.push(`<p>${line}</p>`);
    }
  }

  if (inList) {
    result.push('</ul>');
  }

  return result.join('');
}

export interface CollabUser {
  name: string;
  color: string;
  avatar?: string;
}

export interface CollabEditorProps {
  docId: string;
  title: string;
  currentUser: CollabUser;
  serverUrl?: string;
  token?: string;
  ydoc?: Y.Doc;
  provider?: HocuspocusProvider;
  readOnly?: boolean;
  onTitleChange?: (newTitle: string) => void;
  onOpenShare?: () => void;
  onOpenVersions?: () => void;
  onOpenComments?: () => void;
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  commentCount?: number;
}

export const CollabEditor: React.FC<CollabEditorProps> = ({
  docId,
  title,
  currentUser,
  serverUrl = 'ws://localhost:1234',
  token = 'demo-jwt-token',
  ydoc: externalDoc,
  provider: externalProvider,
  readOnly: forceReadOnly = false,
  onTitleChange,
  onOpenShare,
  onOpenVersions,
  onOpenComments,
  onExport,
  commentCount = 0,
}) => {
  const [internalYdoc] = useState(() => externalDoc || new Y.Doc());
  const [activeUsers, setActiveUsers] = useState<CollabUser[]>([]);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [localTitle, setLocalTitle] = useState(title);

  // Exclusive Lease Lock State
  const [lockState, setLockState] = useState<LockState>(() => kbStore.getLockState(docId));
  const [lockRemaining, setLockRemaining] = useState<number>(0);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalTitle(title);
  }, [title]);

  // Lock status polling & countdown
  useEffect(() => {
    const updateLock = () => {
      const state = kbStore.getLockState(docId);
      setLockState(state);
      if (state.isLocked && state.expiresAt) {
        const remaining = Math.max(0, Math.floor((state.expiresAt - Date.now()) / 1000));
        setLockRemaining(remaining);
      } else {
        setLockRemaining(0);
      }
    };
    updateLock();
    const interval = setInterval(updateLock, 1000);
    return () => clearInterval(interval);
  }, [docId]);

  // Close export menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  const [provider] = useState(() => {
    if (externalProvider) return externalProvider;
    const p = new HocuspocusProvider({
      url: `${serverUrl}?token=${encodeURIComponent(token)}&docId=${encodeURIComponent(docId)}`,
      name: docId,
      token,
      document: internalYdoc,
      onConnect: () => setIsConnected(true),
      onDisconnect: () => setIsConnected(false),
      onClose: () => setIsConnected(false),
    });
    return p;
  });

  useEffect(() => {
    if (!provider || !provider.awareness) return;

    provider.setAwarenessField('user', currentUser);

    const updateUsers = () => {
      if (!provider.awareness) return;
      const states = Array.from(provider.awareness.getStates().values());
      const users = states
        .map((s: any) => s.user)
        .filter(Boolean) as CollabUser[];
      setActiveUsers(users);
    };

    provider.awareness.on('change', updateUsers);
    updateUsers();

    return () => {
      if (provider.awareness) {
        provider.awareness.off('change', updateUsers);
      }
      if (!externalProvider) {
        provider.destroy();
      }
    };
  }, [provider, currentUser, externalProvider]);

  // Read-only determination:
  // 1. Force read-only from props
  // 2. Document is locked by someone else
  const isLockedByOther = lockState.isLocked && lockState.lockedBy !== 'user-current';
  const isLockedByMe = lockState.isLocked && lockState.lockedBy === 'user-current';
  const isEditorReadOnly = forceReadOnly || isLockedByOther;
  const isInitialSet = useRef(true);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        undoRedo: false,
      }),
      Collaboration.configure({
        document: internalYdoc,
      }),
    ],
    editable: !isEditorReadOnly,
    onCreate: ({ editor: ed }) => {
      const kbDoc = kbStore.findDoc(docId);
      if (kbDoc?.contentMd && ed.isEmpty) {
        isInitialSet.current = true;
        ed.commands.setContent(markdownToHtml(kbDoc.contentMd));
        setTimeout(() => {
          isInitialSet.current = false;
        }, 100);
      } else {
        isInitialSet.current = false;
      }
    },
    onUpdate: ({ editor: ed }) => {
      if (isInitialSet.current) return;
      const text = ed.getText();
      if (text) {
        kbStore.updateContentMd(docId, text);
      }
    },
  });

  // Keep editor editable state in sync
  useEffect(() => {
    if (editor) {
      editor.setEditable(!isEditorReadOnly);
    }
  }, [editor, isEditorReadOnly]);

  const handleToggleLock = () => {
    if (isLockedByMe) {
      kbStore.unlock(docId, 'user-current');
      setLockState(kbStore.getLockState(docId));
    } else {
      const res = kbStore.acquireLock(docId, 'user-current', currentUser.name);
      if (res.success) {
        setLockState(kbStore.getLockState(docId));
      } else {
        alert(res.message);
      }
    }
  };

  if (!editor) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-gray-400">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <span>正在载入协同编辑器环境...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white relative">
      {/* Document Top Bar */}
      <div className="flex items-center justify-between px-8 py-3 border-b border-gray-100 bg-white z-10 gap-4">
        {/* Title Input */}
        <div className="flex items-center flex-1 min-w-0">
          <input
            type="text"
            value={localTitle}
            disabled={isEditorReadOnly}
            onChange={(e) => {
              setLocalTitle(e.target.value);
              onTitleChange?.(e.target.value);
            }}
            placeholder="输入文档标题..."
            className="text-xl font-bold text-gray-900 border-none outline-none bg-transparent hover:bg-gray-50 focus:bg-white focus:ring-2 focus:ring-blue-400/30 rounded px-1.5 py-0.5 -ml-1.5 transition-all w-full truncate"
          />
        </div>

        {/* Action Controls & Collab Indicators */}
        <div className="flex items-center gap-2 select-none">
          {/* Connection status badge */}
          <div
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${
              isConnected
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-amber-50 text-amber-700 border border-amber-200'
            }`}
            title={isConnected ? 'Hocuspocus 协同网关已连接' : '单机离线状态 (本地自动保存)'}
          >
            {isConnected ? <Wifi size={12} /> : <WifiOff size={12} />}
            <span>{isConnected ? '实时同步' : '本地草稿'}</span>
          </div>

          {/* Exclusive Lease Lock Button */}
          <button
            type="button"
            onClick={handleToggleLock}
            disabled={isLockedByOther}
            className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-all ${
              isLockedByMe
                ? 'bg-blue-600 text-white border-blue-600 shadow-sm hover:bg-blue-700'
                : isLockedByOther
                ? 'bg-red-50 text-red-600 border-red-200 opacity-90 cursor-not-allowed'
                : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
            }`}
            title={
              isLockedByMe
                ? `已申请 60s 独占租约锁 (剩余 ${lockRemaining}s)`
                : isLockedByOther
                ? `正由 ${lockState.lockedByName} 独占加锁`
                : '申请排他编辑锁，防止他人并发覆写'
            }
          >
            {isLockedByMe ? (
              <>
                <Lock size={13} />
                <span>独占编辑中 ({lockRemaining}s)</span>
              </>
            ) : isLockedByOther ? (
              <>
                <Lock size={13} className="text-red-500" />
                <span>他人锁定中</span>
              </>
            ) : (
              <>
                <Unlock size={13} className="text-gray-500" />
                <span>申请排他锁</span>
              </>
            )}
          </button>

          {/* Share Link Modal Trigger */}
          <button
            type="button"
            onClick={onOpenShare}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors"
            title="生成受控外链与设置密码保护"
          >
            <Share2 size={13} className="text-blue-600" />
            <span>分享</span>
          </button>

          {/* Versions History Trigger */}
          <button
            type="button"
            onClick={onOpenVersions}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors"
            title="查看历史里程碑版本与对比恢复"
          >
            <History size={13} className="text-purple-600" />
            <span>版本</span>
          </button>

          {/* Comments Sidebar Trigger */}
          <button
            type="button"
            onClick={onOpenComments}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors relative"
            title="文档行内批注与讨论"
          >
            <MessageSquare size={13} className="text-amber-600" />
            <span>批注</span>
            {commentCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 bg-amber-500 text-white rounded-full text-[10px] font-bold">
                {commentCount}
              </span>
            )}
          </button>

          {/* Offline Export Dropdown */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-gray-900 text-white hover:bg-gray-800 transition-colors"
              title="纯离线导出文档"
            >
              <Download size={13} />
              <span>导出</span>
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-36 bg-white border border-gray-200 rounded-lg shadow-xl py-1 z-30 text-xs text-gray-700 animate-in fade-in zoom-in-95 duration-100">
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('markdown');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-gray-100 flex items-center justify-between"
                >
                  <span>Markdown (.md)</span>
                  <span className="text-[10px] text-gray-400">MD</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('html');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-gray-100 flex items-center justify-between"
                >
                  <span>网页文件 (.html)</span>
                  <span className="text-[10px] text-gray-400">HTML</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('pdf');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-gray-100 flex items-center justify-between"
                >
                  <span>PDF 文档 (.pdf)</span>
                  <span className="text-[10px] text-gray-400">PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExport?.('docx');
                    setExportMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-gray-100 flex items-center justify-between"
                >
                  <span>Word 文档 (.docx)</span>
                  <span className="text-[10px] text-gray-400">DOCX</span>
                </button>
              </div>
            )}
          </div>

          {/* Live Collaborators Avatars */}
          <div className="flex items-center gap-1.5 pl-2 border-l border-gray-200">
            <div className="flex -space-x-1.5 overflow-hidden">
              {activeUsers.map((user, idx) => (
                <div
                  key={idx}
                  title={user.name}
                  className="inline-block h-6 w-6 rounded-full ring-2 ring-white flex items-center justify-center text-[10px] text-white font-bold shadow-sm"
                  style={{ backgroundColor: user.color || '#3b82f6' }}
                >
                  {user.avatar ? (
                    <img
                      src={user.avatar}
                      alt={user.name}
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    user.name.slice(0, 1).toUpperCase()
                  )}
                </div>
              ))}
            </div>
            <span className="text-[11px] text-gray-400 font-medium">
              {activeUsers.length} 人在线
            </span>
          </div>
        </div>
      </div>

      {/* Locked Warning Banner */}
      {isLockedByOther && (
        <div className="bg-amber-50 border-b border-amber-200 px-8 py-2 text-xs text-amber-800 flex items-center gap-2">
          <AlertCircle size={14} className="text-amber-600 flex-shrink-0" />
          <span>
            当前页面正由 <strong>{lockState.lockedByName || '其他协作者'}</strong> 独占排他编辑中，系统已将您的视图自动切换为<strong>只读保护模式</strong>，防止并发冲突。
          </span>
        </div>
      )}

      {/* Editor Toolbar with Active Highlighting */}
      {!isEditorReadOnly && (
        <div className="flex items-center gap-0.5 px-8 py-1.5 border-b border-gray-100 bg-gray-50/60 text-gray-600 text-xs">
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('bold')
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="加粗 (Ctrl+B)"
          >
            <Bold size={15} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('italic')
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="斜体 (Ctrl+I)"
          >
            <Italic size={15} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('strike')
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="删除线"
          >
            <Strikethrough size={15} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('code')
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="行内代码"
          >
            <Code size={15} />
          </button>

          <div className="w-px h-4 bg-gray-300 mx-1.5" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('heading', { level: 1 })
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="一级标题"
          >
            <Heading1 size={15} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('heading', { level: 2 })
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="二级标题"
          >
            <Heading2 size={15} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('heading', { level: 3 })
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="三级标题"
          >
            <Heading3 size={15} />
          </button>

          <div className="w-px h-4 bg-gray-300 mx-1.5" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('bulletList')
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="无序列表"
          >
            <List size={15} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('orderedList')
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="有序列表"
          >
            <ListOrdered size={15} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={`p-1.5 rounded transition-colors ${
              editor.isActive('blockquote')
                ? 'bg-blue-100 text-blue-700 font-semibold shadow-inner'
                : 'hover:bg-gray-200'
            }`}
            title="引用块"
          >
            <Quote size={15} />
          </button>

          <div className="w-px h-4 bg-gray-300 mx-1.5" />

          <button
            type="button"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
            className="px-2 py-1 rounded hover:bg-gray-200 text-xs text-gray-500 font-medium"
            title="插入水平分割线"
          >
            分割线
          </button>

          <div className="flex-1" />

          <div className="text-[11px] text-gray-400">
            支持 Markdown 语法与多人实时键入
          </div>
        </div>
      )}

      {/* Editor Content Surface */}
      <div className="flex-1 overflow-y-auto px-12 py-8 max-w-4xl mx-auto w-full prose prose-blue focus:outline-none">
        <EditorContent editor={editor} className="min-h-[500px]" />
      </div>
    </div>
  );
};
