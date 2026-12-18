const TENANT_PUBLIC_CLINIC_PATHS = new Set([
  "/",
  "/services",
  "/about",
  "/contact",
  "/book-appointment",
  "/clinic",
  "/privacy",
  "/terms",
]);

export function normalizeTenantPublicClinicPath(pathname: string): string {
  const normalized = pathname.startsWith("/admin")
    ? pathname.slice(6) || "/"
    : pathname;

  if (normalized === "/tenant") {
    return "/";
  }

  if (normalized.startsWith("/tenant/")) {
    return normalized.slice("/tenant".length) || "/";
  }

  return normalized || "/";
}

export function isTenantPublicClinicPath(pathname: string): boolean {
  const normalized = normalizeTenantPublicClinicPath(pathname);

  return (
    TENANT_PUBLIC_CLINIC_PATHS.has(normalized) ||
    normalized.startsWith("/doctors/") ||
    normalized === "/doctors" ||
    normalized.startsWith("/clinic/")
  );
}
