import Image from "@tiptap/extension-image";

// A signed URL is temporary. Keep the attachment ID in the shared AST so that
// each client can request a fresh URL after reopening a document.
export const AttachmentImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      attachmentId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-attachment-id"),
        renderHTML: (attributes) =>
          attributes.attachmentId
            ? { "data-attachment-id": attributes.attachmentId }
            : {},
      },
    };
  },
});
