import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Lock, Network, Tag as TagIcon } from 'lucide-react';
import { kbStore } from '../../services/knowledgeBaseStore';
import type { VisibleDocumentDirectory } from '../../services/sidebarDirectoryProjection';
import { DocEmblemIcon } from './emblems';
import { RelatedTagDocItem, findRelatedDocsByTags } from '../Topology/topologyGraph';

export interface RelatedTagDocsProps {
  docId: string;
  directory?: Pick<VisibleDocumentDirectory, 'docs' | 'tags'>;
  onSelectDoc?: (docId: string) => void;
  onOpenTopology?: () => void;
}

export function getCrossDirectoryRelatedDocs(
  docId: string,
  directory: Pick<VisibleDocumentDirectory, 'docs' | 'tags'>,
): RelatedTagDocItem[] {
  const candidates = directory.docs.filter((doc) => doc.id === docId || doc.parentId !== docId);
  return findRelatedDocsByTags(docId, candidates, directory.tags, 4);
}

function getLocalRelatedDocs(docId: string) {
  return getCrossDirectoryRelatedDocs(docId, { docs: kbStore.getAllDocs(), tags: kbStore.getTags() });
}

export const RelatedTagDocs: React.FC<RelatedTagDocsProps> = ({
  docId,
  directory,
  onSelectDoc,
  onOpenTopology,
}) => {
  const scoped = directory !== undefined;
  const [localRelated, setLocalRelated] = useState<RelatedTagDocItem[]>(() =>
    scoped ? [] : getLocalRelatedDocs(docId),
  );

  useEffect(() => {
    if (scoped) return;
    const sync = () => setLocalRelated(getLocalRelatedDocs(docId));
    sync();
    return kbStore.subscribe(sync);
  }, [docId, scoped]);

  const related = useMemo(
    () => directory ? getCrossDirectoryRelatedDocs(docId, directory) : localRelated,
    [docId, directory, localRelated],
  );

  if (related.length === 0) return null;

  return (
    <section
      aria-label="同专题关联知识"
      className="mt-8 select-none border-t border-line pt-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
          <TagIcon size={12.5} className="text-accent" aria-hidden="true" />
          <span>同专题关联知识</span>
          <span className="font-mono-tabular">({related.length})</span>
        </div>

        {onOpenTopology && (
          <button
            type="button"
            onClick={onOpenTopology}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted transition-colors hover:bg-hover hover:text-accent"
          >
            <Network size={12.5} aria-hidden="true" />
            <span>在图谱中查看关联</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {related.map((item) => (
          <button
            key={item.doc.id}
            type="button"
            onClick={() => onSelectDoc?.(item.doc.id)}
            className="group flex items-center justify-between gap-2.5 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:border-accent-border hover:bg-hover"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-subtle text-ink-muted group-hover:text-accent">
                <DocEmblemIcon icon={item.doc.icon} size={14} />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5">
                  <strong className="truncate text-xs font-medium text-ink">
                    {item.doc.title || '无标题知识页'}
                  </strong>
                  {item.doc.isLocked && (
                    <Lock size={10.5} className="shrink-0 text-accent" aria-label="已定稿" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-ink-subtle">
                  <span className="truncate max-w-[110px]">{item.parentTitle}</span>
                  <span aria-hidden="true">·</span>
                  {item.sharedTags.slice(0, 2).map((tag) => (
                    <span
                      key={tag.id}
                      className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0.5 text-[10px] text-ink-muted"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: tag.color }}
                      />
                      <span>{tag.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <ChevronRight
              size={14}
              aria-hidden="true"
              className="shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
            />
          </button>
        ))}
      </div>
    </section>
  );
};
