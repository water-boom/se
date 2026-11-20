import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { AttachmentImage } from "./AttachmentImage";
import { FormulaExtension } from "./FormulaExtension";
import { CalloutExtension } from "./CalloutExtension";
import { CodeBlockExtension } from "./CodeBlockExtension";
import { CommentMark } from "./extensions/CommentExtension";

export function ReadOnlyDocument({ ast }: { ast: Record<string, any> }) {
  const editor = useEditor(
    {
      editable: false,
      content: ast,
      extensions: [
        StarterKit.configure({ codeBlock: false }),
        AttachmentImage,
        FormulaExtension,
        CalloutExtension,
        CodeBlockExtension,
        CommentMark,
      ],
    },
    [ast],
  );
  return <EditorContent editor={editor} />;
}
