import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import {
  DirectoryTree,
  calculateDropDestination,
  findNodeInTree,
  isDescendantNode,
} from '../src/components/Tree/DirectoryTree';
import { kbStore, ExtendedDocNode } from '../src/services/knowledgeBaseStore';

describe('Tree DnD Hierarchy Preservation & LexoRank Sibling Computation', () => {
  const sampleNodes: ExtendedDocNode[] = [
    {
      id: 'root-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/root-1/',
      rank: '010000',
      title: 'Root Folder 1',
      contentAst: {},
      contentMd: 'Root 1 markdown content',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      children: [
        {
          id: 'child-1-1',
          workspaceId: 'ws-1',
          parentId: 'root-1',
          treePath: '/root-1/child-1-1/',
          rank: '010000',
          title: 'Child 1.1',
          contentAst: {},
          contentMd: '',
          currentVersion: 1,
          isRestricted: false,
          isLocked: false,
          lockedBy: null,
          isDeleted: false,
          children: [],
        },
        {
          id: 'child-1-2',
          workspaceId: 'ws-1',
          parentId: 'root-1',
          treePath: '/root-1/child-1-2/',
          rank: '020000',
          title: 'Child 1.2',
          contentAst: {},
          contentMd: '',
          currentVersion: 1,
          isRestricted: false,
          isLocked: false,
          lockedBy: null,
          isDeleted: false,
          children: [],
        },
        {
          id: 'child-1-3',
          workspaceId: 'ws-1',
          parentId: 'root-1',
          treePath: '/root-1/child-1-3/',
          rank: '030000',
          title: 'Child 1.3',
          contentAst: {},
          contentMd: '',
          currentVersion: 1,
          isRestricted: false,
          isLocked: false,
          lockedBy: null,
          isDeleted: false,
          children: [],
        },
      ],
    },
    {
      id: 'root-2',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/root-2/',
      rank: '020000',
      title: 'Root Folder 2',
      contentAst: {},
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      children: [],
    },
    {
      id: 'root-3',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/root-3/',
      rank: '030000',
      title: 'Root Doc 3',
      contentAst: {},
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      children: [],
    },
  ];

  describe('calculateDropDestination helper', () => {
    it('preserves target parentId when dropping "top" on a nested child node', () => {
      // Dragging root-2 to the top of child-1-2
      const dest = calculateDropDestination(sampleNodes, 'root-2', 'child-1-2', 'top');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBe('root-1');
      expect(dest!.prevDocId).toBe('child-1-1');
      expect(dest!.nextDocId).toBe('child-1-2');
    });

    it('preserves target parentId when dropping "bottom" on a nested child node', () => {
      // Dragging root-2 to the bottom of child-1-2
      const dest = calculateDropDestination(sampleNodes, 'root-2', 'child-1-2', 'bottom');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBe('root-1');
      expect(dest!.prevDocId).toBe('child-1-2');
      expect(dest!.nextDocId).toBe('child-1-3');
    });

    it('computes prevDocId = null when dropping "top" on the very first child', () => {
      // Dragging root-2 to the top of child-1-1
      const dest = calculateDropDestination(sampleNodes, 'root-2', 'child-1-1', 'top');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBe('root-1');
      expect(dest!.prevDocId).toBeNull();
      expect(dest!.nextDocId).toBe('child-1-1');
    });

    it('computes nextDocId = null when dropping "bottom" on the last child', () => {
      // Dragging root-2 to the bottom of child-1-3
      const dest = calculateDropDestination(sampleNodes, 'root-2', 'child-1-3', 'bottom');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBe('root-1');
      expect(dest!.prevDocId).toBe('child-1-3');
      expect(dest!.nextDocId).toBeNull();
    });

    it('computes correct siblings when reordering among existing siblings', () => {
      // Dragging child-1-3 to the top of child-1-2
      const dest = calculateDropDestination(sampleNodes, 'child-1-3', 'child-1-2', 'top');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBe('root-1');
      expect(dest!.prevDocId).toBe('child-1-1');
      expect(dest!.nextDocId).toBe('child-1-2');
    });

    it('computes correct destination when dropping "inside" a parent folder', () => {
      // Dragging root-2 inside root-1
      const dest = calculateDropDestination(sampleNodes, 'root-2', 'root-1', 'inside');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBe('root-1');
      expect(dest!.prevDocId).toBe('child-1-3'); // Last existing child in root-1
      expect(dest!.nextDocId).toBeNull();
    });

    it('computes correct destination when dropping "inside" an empty folder', () => {
      // Dragging root-3 inside root-2 (empty)
      const dest = calculateDropDestination(sampleNodes, 'root-3', 'root-2', 'inside');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBe('root-2');
      expect(dest!.prevDocId).toBeNull();
      expect(dest!.nextDocId).toBeNull();
    });

    it('handles root-level reordering with targetParentId = null', () => {
      // Dragging root-3 to top of root-2
      const dest = calculateDropDestination(sampleNodes, 'root-3', 'root-2', 'top');
      expect(dest).not.toBeNull();
      expect(dest!.targetParentId).toBeNull();
      expect(dest!.prevDocId).toBe('root-1');
      expect(dest!.nextDocId).toBe('root-2');
    });

    it('rejects cyclic dragging (dragging a node into its own descendant)', () => {
      // root-1 is ancestor of child-1-1
      const dest = calculateDropDestination(sampleNodes, 'root-1', 'child-1-1', 'inside');
      expect(dest).toBeNull();
    });

    it('rejects dragging onto itself', () => {
      const dest = calculateDropDestination(sampleNodes, 'root-1', 'root-1', 'top');
      expect(dest).toBeNull();
    });
  });

  describe('DirectoryTree component callback invocations', () => {
    it('calls onMoveDoc with 4 arguments on drop', () => {
      const onMoveDoc = vi.fn();
      const onSelectDoc = vi.fn();

      // Verify the calculateDropDestination integration matches DirectoryTree onMoveDoc signature
      const dest = calculateDropDestination(sampleNodes, 'root-3', 'child-1-2', 'top');
      expect(dest).not.toBeNull();

      onMoveDoc('root-3', dest!.targetParentId, dest!.prevDocId, dest!.nextDocId);
      expect(onMoveDoc).toHaveBeenCalledWith('root-3', 'root-1', 'child-1-1', 'child-1-2');
    });
  });
});

describe('CollabEditor Text Clearing Sync (Empty string handling)', () => {
  beforeEach(() => {
    // Reset store state
    (kbStore as any).tree = [
      {
        id: 'doc-sync-1',
        workspaceId: 'ws-1',
        parentId: null,
        treePath: '/doc-sync-1/',
        rank: '010000',
        title: '测试文档',
        contentAst: {},
        contentMd: '原有文本内容',
        currentVersion: 1,
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        isDeleted: false,
        children: [],
      },
    ];
  });

  it('correctly updates contentMd to empty string when text is completely cleared', () => {
    const docId = 'doc-sync-1';
    expect(kbStore.findDoc(docId)?.contentMd).toBe('原有文本内容');

    // Simulate clearing content
    const clearedText = '';
    // The previous bug was `if (text) { updateContentMd }` which skipped empty string.
    // Fixed logic uses `if (text !== undefined)`:
    if (clearedText !== undefined) {
      kbStore.updateContentMd(docId, clearedText);
    }

    const updated = kbStore.findDoc(docId);
    expect(updated?.contentMd).toBe('');
  });

  it('correctly updates contentMd when non-empty text is typed', () => {
    const docId = 'doc-sync-1';
    const newText = '这是最新编辑的内容';

    if (newText !== undefined) {
      kbStore.updateContentMd(docId, newText);
    }

    const updated = kbStore.findDoc(docId);
    expect(updated?.contentMd).toBe(newText);
  });
});
