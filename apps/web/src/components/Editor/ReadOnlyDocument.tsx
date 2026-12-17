import { EditorContent, useEditor } from '@tiptap/react';
import { buildContentExtensions } from './extensions';

export function ReadOnlyDocument({ ast }: { ast: Record<string, any> | string }) {
  const editor = useEditor(
    {
      editable: false,
      content: ast,
      extensions: buildContentExtensions({ collaboration: false }),
    },
    [ast],
  );
  return <EditorContent editor={editor} />;
}
