import { Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { AttachmentPreview } from '../Files/AttachmentPreview';

export type FileAccess = { shareToken?: string; disabled?: boolean };

function FileView({ node, extension }: NodeViewProps) {
  const { attachmentId, filename, mimeType } = node.attrs;
  return (
    <NodeViewWrapper contentEditable={false} className="my-2">
      <AttachmentPreview
        file={{ id: attachmentId, filename, mimeType }}
        {...extension.options}
        className="border border-line bg-surface px-3 py-2 shadow-sm"
      />
    </NodeViewWrapper>
  );
}

export const AttachmentFile = Node.create<FileAccess>({
  name: 'attachmentFile',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({
    attachmentId: { default: '' },
    filename: { default: '附件' },
    mimeType: { default: '' },
  }),
  parseHTML: () => [{ tag: 'div[data-noter-file]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    { ...HTMLAttributes, 'data-noter-file': '' },
    HTMLAttributes.filename,
  ],
  addNodeView: () => ReactNodeViewRenderer(FileView),
});
