/**
 * Normalises an in-app path.
 *
 * This file used to carry a branch-slug prefix on and off every route, and with
 * it one of three copies of a reserved-segment allowlist whose own comment
 * warned that a module missing from any one of them "walks the user out of the
 * app onto the public clinic site with no error raised anywhere". A branch no
 * longer owns a URL segment, so the guesswork — and all three copies — are gone.
 *
 * What remains is the one rewrite that was never about branches: the legacy
 * `/tenant-dashboard` prefix.
 */
export function normalizeTenantDashboardPath(target: string): string {
  if (!target) {
    return target;
  }

  const [pathOnly, hashOrQuery = ""] = target.split(/([?#].*)/, 2);
  let normalizedPath = pathOnly;

  if (!normalizedPath.startsWith("/")) {
    normalizedPath = `/${normalizedPath}`;
  }

  if (normalizedPath === "/tenant-dashboard") {
    normalizedPath = "/dashboard/overview";
  } else if (normalizedPath.startsWith("/tenant-dashboard/")) {
    normalizedPath = `/${normalizedPath.slice("/tenant-dashboard/".length)}`;
  }

  return `${normalizedPath}${hashOrQuery}`;
}
