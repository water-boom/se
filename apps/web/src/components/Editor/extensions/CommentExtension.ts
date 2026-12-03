import { Mark, mergeAttributes } from '@tiptap/core';

export interface CommentMarkOptions {
  HTMLAttributes: Record<string, any>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    comment: {
      setComment: (attributes: { commentId: string; isResolved?: boolean }) => ReturnType;
      unsetComment: () => ReturnType;
      removeCommentById: (commentId: string) => ReturnType;
      resolveCommentById: (commentId: string, isResolved: boolean) => ReturnType;
    };
  }
}

export const CommentMark = Mark.create<CommentMarkOptions>({
  name: 'comment',

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-comment-id'),
        renderHTML: (attributes) => {
          if (!attributes.commentId) return {};
          return {
            'data-comment-id': attributes.commentId,
          };
        },
      },
      isResolved: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-is-resolved') === 'true',
        renderHTML: (attributes) => {
          if (!attributes.isResolved) return {};
          return {
            'data-is-resolved': 'true',
          };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'mark[data-comment-id]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const isResolved = HTMLAttributes['data-is-resolved'] === 'true';
    return [
      'mark',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: `syncnote-comment-mark ${isResolved ? 'resolved' : ''}`,
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setComment:
        (attributes) =>
        ({ commands }) => {
          return commands.setMark(this.name, attributes);
        },
      unsetComment:
        () =>
        ({ commands }) => {
          return commands.unsetMark(this.name);
        },
      removeCommentById:
        (commentId: string) =>
        ({ tr, dispatch }) => {
          if (!commentId) return false;
          let modified = false;
          tr.doc.descendants((node, pos) => {
            if (!node.isText) return;
            const matching = node.marks.filter(
              (mark) => mark.type === this.type && mark.attrs.commentId === commentId,
            );
            if (matching.length > 0) {
              modified = true;
              for (const mark of matching) {
                tr.removeMark(pos, pos + node.nodeSize, mark);
              }
            }
          });
          if (modified && dispatch) dispatch(tr);
          return modified;
        },
      resolveCommentById:
        (commentId: string, isResolved: boolean) =>
        ({ tr, dispatch }) => {
          if (!commentId) return false;
          let modified = false;
          tr.doc.descendants((node, pos) => {
            if (!node.isText) return;
            const matching = node.marks.find(
              (mark) => mark.type === this.type && mark.attrs.commentId === commentId,
            );
            if (matching) {
              modified = true;
              tr.removeMark(pos, pos + node.nodeSize, matching);
              tr.addMark(
                pos,
                pos + node.nodeSize,
                this.type.create({ ...matching.attrs, isResolved }),
              );
            }
          });
          if (modified && dispatch) dispatch(tr);
          return modified;
        },
    };
  },
});
