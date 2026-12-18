/**
 * Where the clinic's own logo and favicon come from, and what to show when it
 * has not set one.
 *
 * Every surface that paints a brand mark reads these rather than hardcoding a
 * path, so a clinic that uploads its logo in Settings › General sees it in the
 * dashboard chrome, the patient portal and the tab icon at once, instead of a
 * different screen at a time.
 */

/** The product mark, shipped in `public/images/`. */
export const DEFAULT_LOGO_URL = "/images/logo.png";

/**
 * The product favicon, a static file in `public/`. It must not live in
 * `src/app/`: that file convention injects its own icon link ahead of the
 * branded one, and browsers keep showing the default.
 */
export const DEFAULT_FAVICON_URL = "/favicon.ico";

/**
 * An earlier default that points at a file the app does not ship, so anything
 * still carrying it would render a broken image. Treated as "no logo set".
 */
const LEGACY_DEFAULT_LOGO_URL = "/assets/logo.png";

/** True when the value is a clinic's own upload rather than a stand-in. */
export function isCustomBrandLogo(value: string | null | undefined): boolean {
  const trimmed = value?.trim();
  return Boolean(
    trimmed &&
    trimmed !== DEFAULT_LOGO_URL &&
    trimmed !== LEGACY_DEFAULT_LOGO_URL,
  );
}

/** The logo to paint: the clinic's own if it has one, the product mark if not. */
export function resolveBrandLogo(value: string | null | undefined): string {
  return isCustomBrandLogo(value) ? value!.trim() : DEFAULT_LOGO_URL;
}

/**
 * Up to two letters standing in for a logo that has not been uploaded:
 * the first letter of the first two words ("HIMS Care" -> "HC"), or the first
 * two letters of a single word ("HIMS" -> "HI").
 */
export function brandInitials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const letters =
    words.length === 1
      ? Array.from(words[0]).slice(0, 2)
      : [Array.from(words[0])[0], Array.from(words[1])[0]];
  return letters.join("").toUpperCase();
}

/** The tab icon to use: the clinic's own if it has one, the product's if not. */
export function resolveBrandFavicon(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed || DEFAULT_FAVICON_URL;
}
