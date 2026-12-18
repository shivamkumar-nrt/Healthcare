export type ProcedureBranchOption = { id: string; name: string };

/**
 * The branches a room or package form offers: the ones this user may work in
 * (the header picker's list), plus the record's saved branch when it is not
 * among them — deactivated since, or outside this user's branches — so an
 * edit still shows where the record is instead of a blank select.
 */
export function withSavedBranchOption(
  allowed: ProcedureBranchOption[],
  saved: ProcedureBranchOption | null,
): ProcedureBranchOption[] {
  const options = allowed.map((branch) => ({
    id: branch.id,
    name: branch.name,
  }));
  if (saved?.id && !options.some((branch) => branch.id === saved.id)) {
    options.push({ id: saved.id, name: saved.name });
  }
  return options;
}

/**
 * The follow-up shown after a room or package is saved under a branch other
 * than the one selected in the header. The lists are filtered to the header
 * branch, so without this the record seemed to vanish on save. Null when the
 * header shows every branch, or the record is in the branch being viewed.
 */
export function otherBranchSaveNotice(
  savedBranchId: string | null | undefined,
  headerBranchId: string | null | undefined,
  branches: ProcedureBranchOption[],
): string | null {
  if (!savedBranchId || !headerBranchId || savedBranchId === headerBranchId) {
    return null;
  }
  const name =
    branches.find((branch) => branch.id === savedBranchId)?.name ||
    "another branch";
  return `Saved under ${name}. Switch branch to see it.`;
}
