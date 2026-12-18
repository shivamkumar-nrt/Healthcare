const API_PREFIX = "/api/v1";

function ensureLeadingSlash(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}

function stripQueryAndHash(path: string): string {
  const queryIndex = path.indexOf("?");
  const hashIndex = path.indexOf("#");
  const endIndex =
    queryIndex === -1
      ? hashIndex
      : hashIndex === -1
        ? queryIndex
        : Math.min(queryIndex, hashIndex);

  return endIndex === -1 ? path : path.slice(0, endIndex);
}

function stripApiPrefix(path: string): string {
  if (path === API_PREFIX) {
    return "/";
  }

  if (path.startsWith(`${API_PREFIX}/`)) {
    return path.slice(API_PREFIX.length);
  }

  return path;
}

function startsWithSegment(path: string, segment: string): boolean {
  return path === segment || path.startsWith(`${segment}/`);
}

export function normalizeEndpointPath(endpoint: string): string {
  const normalized = ensureLeadingSlash(stripQueryAndHash(endpoint));
  return stripApiPrefix(normalized);
}

export function isCriticalNoStoreEndpoint(endpoint: string): boolean {
  const path = normalizeEndpointPath(endpoint);
  return (
    startsWithSegment(path, "/settings") ||
    startsWithSegment(path, "/patient-portal") ||
    startsWithSegment(path, "/tenants") ||
    startsWithSegment(path, "/subscriptions")
  );
}

export function shouldApplyNoStoreCache(
  endpoint: string,
  options: RequestInit = {},
): boolean {
  if (options.cache !== undefined) {
    return false;
  }

  const method = (options.method || "GET").toUpperCase();
  if (method !== "GET") {
    return false;
  }

  return isCriticalNoStoreEndpoint(endpoint);
}
