import type { PublicShareTreeNodeDto } from '@syncnote/shared';

export interface ShareHeadingItem {
  id: string;
  level: 1 | 2 | 3;
  text: string;
}

export interface ShareReadingMetrics {
  wordCount: number;
  readingMinutes: number;
}

export interface ShareTreeBranch extends PublicShareTreeNodeDto {
  depth: number;
  children: ShareTreeBranch[];
}

export interface ShareFlatChapter {
  node: PublicShareTreeNodeDto;
  depth: number;
  trail: PublicShareTreeNodeDto[];
}

function collectAstNodeText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const candidate = node as {
    type?: unknown;
    text?: unknown;
    attrs?: Record<string, unknown>;
    content?: unknown[];
  };
  if (candidate.type === 'text' && typeof candidate.text === 'string') {
    return candidate.text;
  }
  if (
    (candidate.type === 'inlineFormula' ||
      candidate.type === 'blockFormula' ||
      candidate.type === 'formula' ||
      candidate.type === 'math') &&
    typeof candidate.attrs?.latex === 'string'
  ) {
    return candidate.attrs.latex;
  }
  if (!Array.isArray(candidate.content)) return '';
  return candidate.content.map(collectAstNodeText).join('');
}

export const SHARE_HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

/** 从 Tiptap JSON AST 顺序提取非空 H1~H6 目录标题（按 H1~H3 缩进层级归类），DOM 渲染按同顺序映射唯一锚点 ID。 */
export function extractAstHeadings(ast: unknown): ShareHeadingItem[] {
  const headings: ShareHeadingItem[] = [];

  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const candidate = node as {
      type?: unknown;
      attrs?: { level?: unknown };
      content?: unknown[];
    };
    if (candidate.type === 'heading') {
      const text = collectAstNodeText(candidate).replace(/\s+/g, ' ').trim();
      if (text) {
        const parsedLevel = Number(candidate.attrs?.level);
        const rawLevel = Number.isFinite(parsedLevel) && parsedLevel >= 1 ? Math.trunc(parsedLevel) : 1;
        const level = Math.min(3, Math.max(1, rawLevel)) as 1 | 2 | 3;
        headings.push({
          id: `share-heading-${headings.length}`,
          level,
          text,
        });
      }
      return;
    }
    if (Array.isArray(candidate.content)) {
      candidate.content.forEach(visit);
    }
  };

  visit(ast);
  return headings;
}

/** 将 extractAstHeadings 生成的确定性锚点 ID 顺序绑定到已渲染的 H1~H6 DOM 标题上。 */
export function bindShareHeadingAnchors(
  container: { querySelectorAll: (selector: string) => Iterable<HTMLElement> | ArrayLike<HTMLElement> },
  headings: ShareHeadingItem[],
): HTMLElement[] {
  const domHeadings = Array.from(container.querySelectorAll(SHARE_HEADING_SELECTOR)).filter(
    (el) => (el.textContent || '').trim().length > 0,
  );

  domHeadings.forEach((el, index) => {
    const mapped = headings[index];
    if (!mapped) return;
    if (el.id !== mapped.id) el.id = mapped.id;
    if (el.tabIndex !== -1) el.tabIndex = -1;
    if (el.style.scrollMarginTop !== '5rem') el.style.scrollMarginTop = '5rem';
  });

  return domHeadings;
}

/** 递归提取 Tiptap AST 纯文本（用于在无 contentMd 时计算可读字数）。 */
export function extractAstPlainText(ast: unknown): string {
  const blocks: string[] = [];

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const candidate = node as {
      type?: unknown;
      content?: unknown[];
    };
    if (
      candidate.type === 'paragraph' ||
      candidate.type === 'heading' ||
      candidate.type === 'codeBlock' ||
      candidate.type === 'blockquote'
    ) {
      const line = collectAstNodeText(candidate).trim();
      if (line) blocks.push(line);
      return;
    }
    if (Array.isArray(candidate.content)) {
      candidate.content.forEach(walk);
    }
  };

  walk(ast);
  return blocks.join('\n');
}

/** 按中文字符 + 英文词组估算字数与阅读分钟数（最小 1 分钟）。 */
export function estimateReadingMetrics(
  ast: unknown,
  fallbackMarkdown?: string,
): ShareReadingMetrics {
  const raw = (extractAstPlainText(ast) || fallbackMarkdown || '').trim();
  if (!raw) {
    return { wordCount: 0, readingMinutes: 1 };
  }
  const cjkMatches = raw.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || [];
  const latinText = raw.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ');
  const latinWords = latinText.match(/[A-Za-z0-9_.-]+/g) || [];
  const wordCount = cjkMatches.length + latinWords.length;
  return {
    wordCount,
    readingMinutes: Math.max(1, Math.ceil(wordCount / 350)),
  };
}

function compareShareNodes(a: PublicShareTreeNodeDto, b: PublicShareTreeNodeDto): number {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1;
  const titleCmp = a.title.localeCompare(b.title, 'zh-CN');
  if (titleCmp !== 0) return titleCmp;
  return a.id.localeCompare(b.id);
}

/** 将服务端返回的受控裁剪节点数组装配为按 LexoRank 排序的目录树（防环、孤儿提升）。 */
export function buildPublicShareTree(nodes: PublicShareTreeNodeDto[]): ShareTreeBranch[] {
  const byId = new Map<string, PublicShareTreeNodeDto>();
  for (const node of nodes) {
    if (node?.id && !byId.has(node.id)) {
      byId.set(node.id, node);
    }
  }

  const childrenMap = new Map<string | null, PublicShareTreeNodeDto[]>();
  for (const node of byId.values()) {
    const parentKey =
      node.parentId && node.parentId !== node.id && byId.has(node.parentId)
        ? node.parentId
        : null;
    const bucket = childrenMap.get(parentKey) || [];
    bucket.push(node);
    childrenMap.set(parentKey, bucket);
  }

  for (const bucket of childrenMap.values()) {
    bucket.sort(compareShareNodes);
  }

  const visited = new Set<string>();
  const buildBranch = (node: PublicShareTreeNodeDto, depth: number): ShareTreeBranch => {
    visited.add(node.id);
    const rawChildren = childrenMap.get(node.id) || [];
    const children: ShareTreeBranch[] = [];
    for (const child of rawChildren) {
      if (!visited.has(child.id)) {
        children.push(buildBranch(child, depth + 1));
      }
    }
    return {
      ...node,
      depth,
      children,
    };
  };

  const roots = childrenMap.get(null) || [];
  const result = roots
    .filter((root) => !visited.has(root.id))
    .map((root) => buildBranch(root, 0));

  for (const node of byId.values()) {
    if (!visited.has(node.id)) {
      result.push(buildBranch(node, 0));
    }
  }

  return result;
}

/** 按目录树先序展平章节列表，用于面包屑路径与上/下一章连续翻页。 */
export function flattenShareTreeOrder(branches: ShareTreeBranch[]): ShareFlatChapter[] {
  const flat: ShareFlatChapter[] = [];

  const visit = (branch: ShareTreeBranch, ancestors: PublicShareTreeNodeDto[]) => {
    const nextTrail = [...ancestors, branch];
    flat.push({
      node: branch,
      depth: branch.depth,
      trail: nextTrail,
    });
    for (const child of branch.children) {
      visit(child, nextTrail);
    }
  };

  for (const branch of branches) {
    visit(branch, []);
  }
  return flat;
}

/** 按关键词过滤目录树，自动保留命中子节点所在的父级分支以便快速展开阅读。 */
export function filterShareTreeBranches(
  branches: ShareTreeBranch[],
  query: string,
): ShareTreeBranch[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return branches;

  const filterBranch = (branch: ShareTreeBranch): ShareTreeBranch | null => {
    const filteredChildren = branch.children
      .map(filterBranch)
      .filter((child): child is ShareTreeBranch => child !== null);
    const matchesSelf = (branch.title || '').toLowerCase().includes(trimmed);
    if (!matchesSelf && filteredChildren.length === 0) return null;
    return {
      ...branch,
      children: filteredChildren,
    };
  };

  return branches
    .map(filterBranch)
    .filter((branch): branch is ShareTreeBranch => branch !== null);
}

/** 获取当前章节在顺序目录中的上一章 / 下一章与面包屑路径。 */
export function findShareChapterContext(
  flatChapters: ShareFlatChapter[],
  docId: string,
): {
  currentIndex: number;
  prev: PublicShareTreeNodeDto | null;
  next: PublicShareTreeNodeDto | null;
  trail: PublicShareTreeNodeDto[];
} {
  const currentIndex = flatChapters.findIndex((item) => item.node.id === docId);
  if (currentIndex === -1) {
    return { currentIndex: -1, prev: null, next: null, trail: [] };
  }
  return {
    currentIndex,
    prev: currentIndex > 0 ? flatChapters[currentIndex - 1].node : null,
    next: currentIndex < flatChapters.length - 1 ? flatChapters[currentIndex + 1].node : null,
    trail: flatChapters[currentIndex].trail,
  };
}

export function parseShareChapterId(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const value = params.get('doc')?.trim();
    return value || null;
  } catch {
    return null;
  }
}

export function buildShareChapterSearch(
  currentSearch: string,
  docId: string,
  rootDocId?: string | null,
): string {
  const params = new URLSearchParams(currentSearch);
  if (!docId || (rootDocId && docId === rootDocId)) {
    params.delete('doc');
  } else {
    params.set('doc', docId);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export function formatShareFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDocUpdatedTime(iso?: string): string {
  if (!iso) return '';
  const ts = new Date(iso);
  if (Number.isNaN(ts.getTime())) return '';
  return ts.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}
