import type { Metadata } from "next";

export const DEFAULT_SEO_SITE_NAME = "Klinivate EMR";
export const DEFAULT_SEO_DESCRIPTION =
  "Secure healthcare operations, patient management, billing, pharmacy, lab, and clinic administration in Klinivate EMR.";

const SENSITIVE_DYNAMIC_SEGMENT_PATTERN = /\[[^\]]+\]/g;

export interface SeoMetadataOptions {
  title?: string;
  description?: string;
  siteName?: string;
  isProtected?: boolean;
}

function cleanText(value: string | undefined): string {
  return value?.replace(/\s+/g, " ").trim() || "";
}

export function sanitizeSeoTitle(title: string | undefined): string {
  const cleaned = cleanText(
    cleanText(title).replace(SENSITIVE_DYNAMIC_SEGMENT_PATTERN, ""),
  );
  return cleaned || DEFAULT_SEO_SITE_NAME;
}

export function buildRouteDescription(
  title: string,
  category?: string,
  scope?: "admin" | "tenant" | "patient" | "public",
): string {
  const safeTitle = sanitizeSeoTitle(title);
  const safeCategory = cleanText(category);

  if (scope === "admin") {
    return safeCategory
      ? `Manage ${safeTitle.toLowerCase()} in the ${safeCategory} area of the Klinivate EMR admin console.`
      : `Manage ${safeTitle.toLowerCase()} in the Klinivate EMR admin console.`;
  }

  if (scope === "tenant") {
    return safeCategory
      ? `Review and manage ${safeTitle.toLowerCase()} in the ${safeCategory} workspace of Klinivate EMR.`
      : `Review and manage ${safeTitle.toLowerCase()} in the Klinivate EMR tenant workspace.`;
  }

  if (scope === "patient") {
    return `Access ${safeTitle.toLowerCase()} through the secure Klinivate EMR patient portal.`;
  }

  return `Learn about ${safeTitle.toLowerCase()} with Klinivate EMR.`;
}

/**
 * Page metadata.
 *
 * Without an explicit `siteName` the title is left bare ("Login"), so the root
 * layout's `title.template` appends the app name from Settings › Branding.
 * Baking the name in here froze every tab title on the default brand no matter
 * what was saved. Without a title at all, `title` is omitted and the layout's
 * default applies. Pass `siteName` only where the name is already known (the
 * root layout itself).
 */
export function buildSeoMetadata({
  title,
  description,
  siteName,
  isProtected = false,
}: SeoMetadataOptions = {}): Metadata {
  // Not sanitizeSeoTitle(): that falls back to the default brand name, which
  // would then be suffixed with the real one ("Klinivate EMR | HIMS").
  const safeTitle = cleanText(
    cleanText(title).replace(SENSITIVE_DYNAMIC_SEGMENT_PATTERN, ""),
  );
  const safeDescription = cleanText(description) || DEFAULT_SEO_DESCRIPTION;
  let resolvedTitle: string | undefined;
  if (siteName !== undefined) {
    const safeSiteName = cleanText(siteName) || DEFAULT_SEO_SITE_NAME;
    resolvedTitle =
      !safeTitle || safeTitle === safeSiteName
        ? safeSiteName
        : `${safeTitle} | ${safeSiteName}`;
  } else if (safeTitle) {
    resolvedTitle = safeTitle;
  }

  return {
    ...(resolvedTitle ? { title: resolvedTitle } : {}),
    description: safeDescription,
    ...(isProtected
      ? {
          robots: {
            index: false,
            follow: false,
          },
        }
      : {}),
  };
}
