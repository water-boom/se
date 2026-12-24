import Image from '@tiptap/extension-image';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import React, { useEffect, useState } from 'react';
import { apiClient } from '../../services/apiClient';
import {
  isExpiringPresignedImageUrl,
  resolveAttachmentUrl,
} from '../../services/attachmentUrlCache';

const AttachmentImageNodeView: React.FC<NodeViewProps> = ({ node, selected }) => {
  const attachmentId = node.attrs.attachmentId as string | null;
  const rawSrc = (node.attrs.src as string | null) || '';
  const alt = (node.attrs.alt as string | null) || '';
  const title = (node.attrs.title as string | undefined) || undefined;

  const canResolveViaSession = Boolean(apiClient.getToken());
  const hasConcreteUrl = Boolean(rawSrc && !rawSrc.startsWith('attachment://'));
  const needsResolution = Boolean(
    attachmentId && (!hasConcreteUrl || (canResolveViaSession && isExpiringPresignedImageUrl(rawSrc))),
  );
  const [resolvedSrc, setResolvedSrc] = useState<string>(() =>
    needsResolution ? '' : rawSrc,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const retryCountRef = React.useRef(0);

  useEffect(() => {
    retryCountRef.current = 0;
  }, [attachmentId, rawSrc]);

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    if (!attachmentId || (hasConcreteUrl && (!canResolveViaSession || !isExpiringPresignedImageUrl(rawSrc)))) {
      setResolvedSrc(rawSrc);
      return;
    }

    const fetchUrl = (force = false) => {
      void resolveAttachmentUrl(attachmentId, force)
        .then((url) => {
          if (active) setResolvedSrc(url);
        })
        .catch(() => {
          if (active && rawSrc && !rawSrc.startsWith('attachment://')) {
            setResolvedSrc(rawSrc);
          } else if (active) {
            setLoadFailed(true);
          }
        });
    };

    fetchUrl(false);
    const refreshTimer = window.setInterval(() => fetchUrl(true), 8 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
    };
  }, [attachmentId, rawSrc]);

  return (
    <NodeViewWrapper as="div" className="my-3 block">
      {resolvedSrc && !loadFailed ? (
        <img
          src={resolvedSrc}
          alt={alt}
          title={title}
          data-attachment-id={attachmentId || undefined}
          onError={() => {
            if (!attachmentId || loadFailed) return;
            if (!canResolveViaSession || retryCountRef.current >= 1) {
              setLoadFailed(true);
              return;
            }
            retryCountRef.current += 1;
            void resolveAttachmentUrl(attachmentId, true)
              .then((fresh) => setResolvedSrc(fresh))
              .catch(() => setLoadFailed(true));
          }}
          className={`max-w-full rounded-lg border border-[var(--nt-line)] ${
            selected ? 'ring-2 ring-[var(--nt-accent)]' : ''
          }`}
        />
      ) : (
        <div
          data-attachment-id={attachmentId || undefined}
          className="inline-flex items-center gap-2 rounded-lg border border-dashed border-[var(--nt-line)] bg-[var(--nt-surface)] px-3 py-2 text-xs text-[var(--nt-ink-muted)]"
        >
          <span>{loadFailed ? `图片加载失败：${alt || attachmentId}` : `正在加载图片 ${alt || ''}…`}</span>
        </div>
      )}
    </NodeViewWrapper>
  );
};

// Keep only attachmentId in the shared CRDT state; presigned URLs are resolved locally per viewer without mutating Yjs.
export const AttachmentImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      attachmentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-attachment-id'),
        renderHTML: (attributes) =>
          attributes.attachmentId
            ? { 'data-attachment-id': attributes.attachmentId }
            : {},
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(AttachmentImageNodeView);
  },
});
