import { LeftSidebar } from "../src/components/Sidebar/LeftSidebar";
import { TooltipProvider } from "../src/components/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { UserRole } from "@syncnote/shared";
import {
  DirectoryTree,
  directoryTabStop,
  visibleTreeNodes,
} from "../src/components/Tree/DirectoryTree";
import {
  emptySearchFilters,
  restoreSearchDraft,
} from "../src/components/Modals/searchSession";
import type { ExtendedDocNode } from "../src/services/knowledgeBaseStore";

const date = "2026-12-16T00:00:00.000Z";

function page(
  id: string,
  extra: Partial<ExtendedDocNode> = {},
): ExtendedDocNode {
  return {
    id,
    title: id,
    workspaceId: "ws-product",
    parentId: null,
    rank: "1",
    treePath: `/${id}/`,
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    createdAt: date,
    updatedAt: date,
    ...extra,
  };
}

describe("front-end redesign: session-scoped search", () => {
  it("starts signed-in discovery across all spaces and offline demo locally", () => {
    expect(restoreSearchDraft(null, "ws-product", true)).toMatchObject({
      workspaceId: "ws-product",
      scope: "all",
      query: "",
    });
    expect(restoreSearchDraft(null, "ws-product", false)).toMatchObject({
      workspaceId: "ws-product",
      scope: "workspace",
      query: "",
    });
  });

  it("restores query and reusable filters, not workspace filter IDs when switching spaces", () => {
    const previous = {
      ...emptySearchFilters,
      workspaceId: "ws-product",
      scope: "workspace" as const,
      query: "SX-ENV-42",
      selectedTagId: "product-tag",
      authorId: "product-author",
      onlyLocked: true,
    };
    expect(restoreSearchDraft(previous, "ws-product", true)).toEqual(previous);
    expect(restoreSearchDraft(previous, "ws-qa", true)).toMatchObject({
      workspaceId: "ws-qa",
      scope: "all",
      query: "SX-ENV-42",
      selectedTagId: "",
      authorId: "",
      onlyLocked: true,
    });
    expect(restoreSearchDraft(previous, "ws-qa", false)).toMatchObject({
      query: "",
      selectedTagId: "",
      authorId: "",
      onlyLocked: false,
    });
  });
});

describe("front-end redesign: keyboard directory and write affordances", () => {
  const child = page("回归卡", { parentId: "手册", treePath: "/手册/回归卡/" });
  const nodes = [page("手册", { children: [child] }), page("发布说明")];

  it("always has an entry point from the portal and skips collapsed descendants", () => {
    const collapsed = visibleTreeNodes(nodes, () => false);
    const expanded = visibleTreeNodes(nodes, (id) => id === "手册");
    expect(collapsed.map((node) => node.id)).toEqual(["手册", "发布说明"]);
    expect(expanded.map((node) => node.id)).toEqual([
      "手册",
      "回归卡",
      "发布说明",
    ]);
    expect(directoryTabStop(collapsed, null, null)).toBe("手册");
    expect(directoryTabStop(collapsed, "回归卡", "回归卡")).toBe("手册");
    expect(directoryTabStop(expanded, "回归卡", "手册")).toBe("回归卡");
    expect(directoryTabStop(expanded, null, "回归卡")).toBe("回归卡");
  });

  it("leaves the reader a keyboard entry and copy/favorite menu but removes creation and dragging", () => {
    const html = renderToStaticMarkup(
      <DirectoryTree
        nodes={nodes}
        selectedDocId={null}
        currentUserRole={UserRole.VIEWER}
        onSelectDoc={() => {}}
        onAddDoc={() => {}}
        onMoveDoc={() => {}}
        onToggleFavorite={() => {}}
      />,
    );
    expect(html).toMatch(
      /role="treeitem"[^>]+tabindex="0"[^>]+data-doc-id="手册"/,
    );
    expect(html).toContain("页面操作菜单");
    expect(html).not.toMatch(/draggable="true"|新建团队文档|新建受限页面/);
  });

  it("does not drag locked pages, even for an owner who can unlock them", () => {
    const html = renderToStaticMarkup(
      <DirectoryTree
        nodes={[page("定稿手册", { isLocked: true, lockedBy: "owner" })]}
        selectedDocId="定稿手册"
        currentUserRole={UserRole.OWNER}
        currentUserId="owner"
        onSelectDoc={() => {}}
        onAddDoc={() => {}}
        onMoveDoc={() => {}}
        onToggleLock={() => {}}
      />,
    );
    expect(html).toContain("定稿只读");
    expect(html).toContain("新建团队文档");
    expect(html).not.toContain('draggable="true"');
  });
});

describe("front-end redesign: compact mobile navigation", () => {
  it("keeps named rail actions without creating Escape-consuming tooltip triggers", () => {
    const noop = () => undefined;
    const renderSidebar = (narrow: boolean) => {
      vi.stubGlobal("window", { matchMedia: () => ({ matches: narrow }) });
      try {
        return renderToStaticMarkup(
          <TooltipProvider>
            <LeftSidebar
              isOpen
              sidebarWidth={260}
              isResizing={false}
              activeWorkspace={null}
              allWorkspaces={[]}
              wsDropdownOpen={false}
              selectedDocId=""
              isCreatingDoc={false}
              isFocusMode={false}
              favorites={[]}
              tags={[]}
              selectedTagFilter=""
              treeData={[]}
              filteredDocs={[]}
              trashCount={0}
              currentUser={{ id: "reader", name: "合成读者", color: "#3156C8" }}
              onCloseSidebar={noop}
              onToggleWsDropdown={noop}
              onSelectWorkspace={noop}
              onOpenNewWorkspace={noop}
              onOpenSettings={noop}
              onNavigateHome={noop}
              onOpenSearch={noop}
              onToggleFocusMode={noop}
              onSelectTagFilter={noop}
              onSelectDoc={noop}
              onAddDoc={noop}
              onMoveDoc={noop}
              onRenameDoc={async () => true}
              onDeleteDoc={noop}
              onToggleFavorite={noop}
              onToggleLock={noop}
              onToggleRestricted={noop}
              onOpenTrash={noop}
              onLogout={noop}
              onSplitterMouseDown={noop}
              onResetSidebarWidth={noop}
            />
          </TooltipProvider>,
        );
      } finally {
        vi.unstubAllGlobals();
      }
    };
    const mobile = renderSidebar(true);
    const desktop = renderSidebar(false);
    for (const label of ["收起侧边栏", "系统与空间设置", "退出登录"]) {
      const buttonTag = new RegExp(`<button[^>]+aria-label="${label}"[^>]*>`);
      expect(mobile.match(buttonTag)?.[0]).toBeDefined();
      expect(mobile.match(buttonTag)?.[0]).not.toContain('data-state="closed"');
      expect(desktop.match(buttonTag)?.[0]).toContain('data-state="closed"');
    }
    expect(mobile).toContain('aria-modal="true"');
    expect(mobile).toContain('aria-haspopup="menu"');
  });
});
