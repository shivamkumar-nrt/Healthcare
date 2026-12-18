const PUBLIC_UPLOADS_PREFIX = "/public/uploads/";
const API_ASSETS_UPLOADS_PREFIX = "/api/v1/assets/uploads/";
const LEGACY_ASSETS_UPLOADS_PREFIX = "/assets/uploads/";
const UPLOADS_PREFIX = "/uploads/";
const BARE_UPLOADS_PREFIX = "uploads/";

const hasUploadsMarker = (value: string): boolean =>
  value.includes(PUBLIC_UPLOADS_PREFIX) ||
  value.includes("public/uploads/") ||
  value.includes(API_ASSETS_UPLOADS_PREFIX) ||
  value.includes(LEGACY_ASSETS_UPLOADS_PREFIX) ||
  value.includes(UPLOADS_PREFIX) ||
  value.includes(BARE_UPLOADS_PREFIX);

function normalizePathLikeUrl(value: string): string {
  const trimmed = value.trim().replaceAll("\\", "/");
  if (!trimmed) {
    return "";
  }

  if (
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("javascript:")
  ) {
    return trimmed;
  }

  const markers = [
    PUBLIC_UPLOADS_PREFIX,
    "public/uploads/",
    API_ASSETS_UPLOADS_PREFIX,
    LEGACY_ASSETS_UPLOADS_PREFIX,
    UPLOADS_PREFIX,
    BARE_UPLOADS_PREFIX,
  ];

  for (const marker of markers) {
    const idx = trimmed.indexOf(marker);
    if (idx < 0) {
      continue;
    }
    const suffix = trimmed.slice(idx + marker.length).replace(/^\/+/, "");
    return `${PUBLIC_UPLOADS_PREFIX}${suffix}`;
  }

  if (trimmed.startsWith("/")) {
    return trimmed;
  }

  return `/${trimmed}`;
}

export function normalizeAssetUrl(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  try {
    const parsed = new URL(trimmed);
    const pathWithQueryAndHash = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (hasUploadsMarker(pathWithQueryAndHash)) {
      return normalizePathLikeUrl(pathWithQueryAndHash);
    }
    return trimmed;
  } catch {
    return normalizePathLikeUrl(trimmed);
  }
}
