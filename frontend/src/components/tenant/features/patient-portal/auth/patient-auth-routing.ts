"use client";

const patientPortalHomePath = "/";
const patientAuthPaths = new Set([
  "/login",
  "/setup-password",
  "/forgot-password",
  "/reset-password",
]);
const patientPortalPrefixes = [
  "/appointments",
  "/invoices",
  "/prescriptions",
  "/medicines",
  "/records",
  "/emr",
  "/chat",
  "/book",
  "/profile",
  "/support",
];

function normalizePatientPortalPath(path?: string | null): string {
  const url = new URL(path ?? patientPortalHomePath, "https://patient.local");

  if (url.pathname === "/patient") {
    url.pathname = patientPortalHomePath;
  } else if (url.pathname.startsWith("/patient/")) {
    url.pathname =
      url.pathname.slice("/patient".length) || patientPortalHomePath;
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

function isPatientAuthPortalPath(path: string): boolean {
  const pathname = new URL(path, "https://patient.local").pathname;
  return patientAuthPaths.has(pathname);
}

function isKnownPatientPortalPath(path: string): boolean {
  const pathname = new URL(path, "https://patient.local").pathname;
  if (pathname === patientPortalHomePath || isPatientAuthPortalPath(path)) {
    return true;
  }

  return patientPortalPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function buildPatientPostAuthPath(params: {
  next?: string | null;
  tenantSlug?: string | null;
}): string {
  const normalizedNext = normalizePatientPortalPath(params.next);
  const pathname =
    isKnownPatientPortalPath(normalizedNext) &&
    !isPatientAuthPortalPath(normalizedNext)
      ? normalizedNext
      : patientPortalHomePath;
  const url = new URL(pathname, "https://patient.local");

  if (params.tenantSlug && !url.searchParams.has("tenantSlug")) {
    url.searchParams.set("tenantSlug", params.tenantSlug);
  }

  return `${url.pathname}${url.search}${url.hash}`;
}
