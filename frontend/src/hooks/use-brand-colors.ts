"use client";

import { useTheme } from "@/contexts/ThemeContext";
import { BRAND_FALLBACK, type BrandColors } from "@/lib/brand-colors";

/**
 * The tenant's live brand colours as real hex strings.
 *
 * Styling should use the CSS variables (`bg-[var(--brand-primary)]`) so it
 * follows a colour change without a re-render. Reach for this hook only where a
 * hex is genuinely required at runtime: chart libraries that compute derived
 * shades from the value, SVG fills read back in JS, and third-party widgets
 * such as the payment gateway's theme — none of which can resolve `var()`.
 */
export function useBrandColors(): BrandColors {
  const { primaryColor, secondaryColor, accentColor } = useTheme();
  return {
    primary: primaryColor || BRAND_FALLBACK.primary,
    secondary: secondaryColor || BRAND_FALLBACK.secondary,
    accent: accentColor || BRAND_FALLBACK.accent,
  };
}
