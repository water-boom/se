import React, { useEffect, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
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
  Undo,
  Redo,
  Users,
} from 'lucide-react';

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
}

export const CollabEditor: React.FC<CollabEditorProps> = ({
  docId,
  title,
  currentUser,
  serverUrl = 'ws://localhost:1234',
  token = 'dummy-token',
  ydoc: externalDoc,
  provider: externalProvider,
  readOnly = false,
}) => {
  const [internalYdoc] = useState(() => externalDoc || new Y.Doc());
  const [activeUsers, setActiveUsers] = useState<CollabUser[]>([]);

  const [provider] = useState(() => {
    if (externalProvider) return externalProvider;
    return new HocuspocusProvider({
      url: `${serverUrl}?token=${encodeURIComponent(token)}&docId=${encodeURIComponent(docId)}`,
      name: docId,
      token,
      document: internalYdoc,
    });
  });

  useEffect(() => {
    if (!provider || !provider.awareness) return;

    // Set user awareness state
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

  const editor = useEditor({
    extensions: [
      StarterKit,
      Collaboration.configure({
        document: internalYdoc,
      }),
      CollaborationCursor.configure({
        provider,
        user: {
          name: currentUser.name,
          color: currentUser.color,
        },
      }),
    ],
    editable: !readOnly,
  });

  if (!editor) {
    return <div className="p-8 text-gray-400">正在载入协同编辑器...</div>;
  }

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Document Top Bar */}
      <div className="flex items-center justify-between px-8 py-3 border-b border-gray-100">
        <h1 className="text-xl font-bold text-gray-800 truncate">{title || '无标题文档'}</h1>

        {/* Live Collaborators List */}
        <div className="flex items-center gap-2">
          <div className="flex -space-x-1.5 overflow-hidden">
            {activeUsers.map((user, idx) => (
              <div
                key={idx}
                title={user.name}
                className="inline-block h-7 w-7 rounded-full ring-2 ring-white flex items-center justify-center text-xs text-white font-medium shadow-sm"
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
          <span className="text-xs text-gray-400 flex items-center gap-1 ml-1">
            <Users size={14} />
            {activeUsers.length} 人在线
          </span>
        </div>
      </div>

      {/* Editor Toolbar */}
      {!readOnly && (
        <div className="flex items-center gap-0.5 px-8 py-2 border-b border-gray-100 bg-gray-50/50 text-gray-600">
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('bold') ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="加粗"
          >
            <Bold size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('italic') ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="斜体"
          >
            <Italic size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('strike') ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="删除线"
          >
            <Strikethrough size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('code') ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="行内代码"
          >
            <Code size={16} />
          </button>

          <div className="w-px h-4 bg-gray-300 mx-1" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('heading', { level: 1 }) ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="一级标题"
          >
            <Heading1 size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('heading', { level: 2 }) ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="二级标题"
          >
            <Heading2 size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('heading', { level: 3 }) ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="三级标题"
          >
            <Heading3 size={16} />
          </button>

          <div className="w-px h-4 bg-gray-300 mx-1" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('bulletList') ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="无序列表"
          >
            <List size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('orderedList') ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="有序列表"
          >
            <ListOrdered size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={`p-1.5 rounded hover:bg-gray-200 transition-colors ${
              editor.isActive('blockquote') ? 'bg-gray-200 text-blue-600' : ''
            }`}
            title="引用"
          >
            <Quote size={16} />
          </button>

          <div className="w-px h-4 bg-gray-300 mx-1" />

          <button
            type="button"
            onClick={() => editor.chain().focus().undo().run()}
            disabled={!editor.can().undo()}
            className="p-1.5 rounded hover:bg-gray-200 disabled:opacity-30 transition-colors"
            title="撤销"
          >
            <Undo size={16} />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().redo().run()}
            disabled={!editor.can().redo()}
            className="p-1.5 rounded hover:bg-gray-200 disabled:opacity-30 transition-colors"
            title="重做"
          >
            <Redo size={16} />
          </button>
        </div>
      )}

      {/* Editor Content Surface */}
      <div className="flex-1 overflow-y-auto px-12 py-8 max-w-4xl mx-auto w-full prose prose-blue focus:outline-none">
        <EditorContent editor={editor} className="min-h-[500px]" />
      </div>
    </div>
  );
};
