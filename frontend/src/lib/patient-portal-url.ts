const RESERVED_SUBDOMAINS = new Set(["admin", "www", "patient"]);
const PATIENT_LOGIN_PATH = "/login";

function normalizePatientPortalNextPath(path?: string | null): string {
  const url = new URL(path ?? "/", "https://patient.local");

  if (url.pathname === "/patient") {
    url.pathname = "/";
  } else if (url.pathname.startsWith("/patient/")) {
    url.pathname = url.pathname.slice("/patient".length) || "/";
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

function normalizeRootDomain(rootDomain?: string | null): string {
  const normalized = (rootDomain ?? "localhost").trim().toLowerCase();
  return normalized || "localhost";
}

function shouldIncludeExplicitPort(params: {
  rootDomain?: string | null;
  port?: string | null;
}): boolean {
  if (!params.port) {
    return false;
  }

  const normalizedRootDomain = normalizeRootDomain(params.rootDomain);
  return (
    normalizedRootDomain === "localhost" ||
    normalizedRootDomain.endsWith("localtest.me")
  );
}

export function resolveTenantSlugFromHost(
  host: string,
  rootDomain?: string | null,
): string | null {
  const hostname = host.split(":")[0]?.trim().toLowerCase();
  const normalizedRootDomain = normalizeRootDomain(rootDomain);

  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === normalizedRootDomain
  ) {
    return null;
  }

  if (!hostname.endsWith(`.${normalizedRootDomain}`)) {
    return null;
  }

  const candidate = hostname.slice(0, -`.${normalizedRootDomain}`.length);
  const slug = candidate.split(".")[0]?.trim().toLowerCase() ?? "";
  if (!slug || RESERVED_SUBDOMAINS.has(slug)) {
    return null;
  }

  return slug;
}

export function buildPatientPortalLoginUrl(params: {
  protocol: string;
  port?: string | null;
  rootDomain?: string | null;
  tenantSlug?: string | null;
  next?: string | null;
  forceLogin?: boolean;
}): string {
  const normalizedRootDomain = normalizeRootDomain(params.rootDomain);
  const portSegment = shouldIncludeExplicitPort(params) ? `:${params.port}` : "";
  const url = new URL(
    `${params.protocol}//patient.${normalizedRootDomain}${portSegment}${PATIENT_LOGIN_PATH}`,
  );

  if (params.tenantSlug) {
    url.searchParams.set("tenantSlug", params.tenantSlug);
  }

  if (params.next) {
    url.searchParams.set("next", normalizePatientPortalNextPath(params.next));
  }

  if (params.forceLogin) {
    url.searchParams.set("forceLogin", "1");
  }

  return url.toString();
}
