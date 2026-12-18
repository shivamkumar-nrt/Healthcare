export type TenantDashboardBranchRecord = {
  id: string;
  name: string;
  code?: string | null;
  isPrimary: boolean;
  slug?: string | null;
  childTenantSlug?: string | null;
};

export function mapTenantDashboardBranches<
  T extends {
    id: string;
    name: string;
    code?: unknown;
    isPrimary: boolean;
    slug?: unknown;
    childTenantSlug?: unknown;
  },
>(branches: T[]): TenantDashboardBranchRecord[] {
  return branches.map((branch) => ({
    id: branch.id,
    name: branch.name,
    code: typeof branch.code === "string" ? branch.code : null,
    isPrimary: branch.isPrimary,
    childTenantSlug:
      typeof branch.childTenantSlug === "string"
        ? branch.childTenantSlug
        : typeof branch.slug === "string"
          ? branch.slug
        : null,
  }));
}

export function resolveActiveTenantDashboardBranchId(
  branches: TenantDashboardBranchRecord[],
  currentBranchId?: string | null,
  preferredBranchId?: string | null,
): string | null {
  return (
    branches.find((branch) => branch.id === preferredBranchId)?.id ??
    branches.find((branch) => branch.id === currentBranchId)?.id ??
    branches.find((branch) => branch.isPrimary)?.id ??
    branches[0]?.id ??
    null
  );
}
