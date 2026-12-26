import type { SearchSortOrder } from "@syncnote/shared";
import type { SearchUpdatedRange } from "./searchFilters";

export type SearchScope = "workspace" | "all";

export interface SearchDraft {
  workspaceId?: string;
  query: string;
  scope: SearchScope;
  onlyLocked: boolean;
  updatedRange: SearchUpdatedRange;
  selectedTagId: string;
  authorId: string;
  startDate: string;
  endDate: string;
  sort: SearchSortOrder;
}

export const emptySearchFilters = {
  onlyLocked: false,
  updatedRange: "all",
  selectedTagId: "",
  authorId: "",
  startDate: "",
  endDate: "",
  sort: "relevance",
} satisfies Omit<SearchDraft, "workspaceId" | "query" | "scope">;

/** Restore only the form. The mounted search must request authorized results again. */
export function restoreSearchDraft(
  previous: SearchDraft | null,
  workspaceId: string | undefined,
  signedIn: boolean,
): SearchDraft {
  if (!signedIn)
    return {
      workspaceId,
      query: "",
      scope: "workspace",
      ...emptySearchFilters,
    };
  if (!previous)
    return { workspaceId, query: "", scope: "all", ...emptySearchFilters };
  if (previous.scope === "workspace" && previous.workspaceId !== workspaceId) {
    // Keep the question and global filters, not workspace-scoped IDs.
    return {
      ...previous,
      workspaceId,
      scope: "all",
      selectedTagId: "",
      authorId: "",
    };
  }
  return { ...previous, workspaceId };
}

/** A transient reader jump. Neither query nor evidence is written to its shareable URL. */
export interface SearchResultIntent {
  docId: string;
  workspaceId?: string;
  query: string;
  bodyExcerpt?: string;
}
