/**
 * Which Branch routes open as a dialog over the list, and what each is called.
 *
 * Kept apart from the components that render them so the table is plain data:
 * the order of these patterns is load-bearing, and a test can check it without
 * mounting the screens. This mirrors `procedure-route-modals.helpers`, which is
 * the shape this app already uses for list-and-form modules.
 *
 * Branches answer on two paths — `/branches/branches` and
 * `/administration/branches` — because both workspaces link to the same
 * screens. Both are listed rather than one redirecting to the other, so a
 * bookmark saved from either keeps working.
 */

export type BranchModalRouteKey = "branch-add" | "branch-edit" | "branch-view";

export type BranchModalRoute = {
  key: BranchModalRouteKey;
  pattern: RegExp;
  title: string;
  size: "default" | "wide";
};

export type BranchModalRouteMatch = {
  key: BranchModalRouteKey;
  /** Empty for `add`; the branch id for the two that need one. */
  id: string;
  path: string;
  title: string;
  size: "default" | "wide";
};

/** Either workspace, same screens. */
const BRANCH_ROOTS = ["/branches/branches", "/administration/branches"];

/*
 * Matching is first-wins.
 *
 * `new` and `edit` therefore have to precede the `:id` rule for their subtree,
 * because `:id` matches any single segment and would otherwise claim the word —
 * `/branches/branches/new` opening a detail screen for a branch named "new".
 */
export const BRANCH_MODAL_ROUTES: BranchModalRoute[] = BRANCH_ROOTS.flatMap(
  (root) => [
    {
      key: "branch-add" as const,
      pattern: new RegExp(`^${root}/new$`),
      title: "Add New Location",
      size: "wide" as const,
    },
    {
      key: "branch-edit" as const,
      pattern: new RegExp(`^${root}/([^/]+)/edit$`),
      title: "Edit Location",
      size: "wide" as const,
    },
    {
      key: "branch-view" as const,
      pattern: new RegExp(`^${root}/([^/]+)$`),
      title: "Branch Details",
      size: "wide" as const,
    },
  ],
);

export function matchBranchModalRoute(
  path: string,
): BranchModalRouteMatch | null {
  // A query string and a trailing slash are the router's business, not a
  // different screen.
  const clean = path.split("?")[0].replace(/\/+$/, "") || "/";

  for (const route of BRANCH_MODAL_ROUTES) {
    const match = clean.match(route.pattern);
    if (match) {
      return {
        key: route.key,
        id: match[1] ?? "",
        path: clean,
        title: route.title,
        size: route.size,
      };
    }
  }
  return null;
}
