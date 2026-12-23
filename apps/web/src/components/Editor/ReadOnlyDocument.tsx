import { EditorContent, useEditor } from '@tiptap/react';
import { buildContentExtensions } from './extensions';

export function ReadOnlyDocument({ ast, shareToken, disableFiles }: { shareToken?: string; disableFiles?: boolean; ast: Record<string, any> | string }) {
  const editor = useEditor(
    {
      editable: false,
      content: ast,
      extensions: buildContentExtensions({ collaboration: false, fileAccess: { shareToken, disabled: disableFiles } }),
    },
    [ast, shareToken, disableFiles],
  );
  return <EditorContent editor={editor} />;
}
