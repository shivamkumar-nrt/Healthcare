/**
 * The one place a brand colour is written down.
 *
 * These are fallbacks only — the live values come from Settings › Branding and
 * are injected as `--brand-primary` / `--brand-secondary` / `--brand-accent`.
 * They are used where no tenant value has loaded yet (SSR, first paint) and as
 * the seed for the settings form.
 *
 * Deliberately free of a `"use client"` directive so the server layout can read
 * it too; the matching hook lives in `hooks/use-brand-colors`.
 */
export interface BrandColors {
  primary: string;
  secondary: string;
  accent: string;
}

export const BRAND_FALLBACK: BrandColors & { primaryHover: string } = {
  primary: "#6c35f5",
  primaryHover: "#581ccb",
  secondary: "#4d4d4d",
  accent: "#f59e0b",
};

export interface BrandColorPreset {
  color: string;
  name: string;
}

/**
 * One-tap choices offered by both branding screens — the tenant's General
 * settings and the platform admin's Branding tab — so the two never drift.
 *
 * Teal / slate / amber is the system default palette. Plum and gold, the
 * previous defaults, stay as presets so a clinic that preferred that look can
 * return to it in one click.
 */
export const PRIMARY_COLOR_PRESETS: BrandColorPreset[] = [
  { color: BRAND_FALLBACK.primary, name: "Iris (default)" },
  { color: "#2596be", name: "Teal (previous default)" },
  { color: "#915287", name: "Plum" },
  { color: "#8b5cf6", name: "Purple" },
  { color: "#ec4899", name: "Pink" },
  { color: "#f59e0b", name: "Amber" },
  { color: "#10b981", name: "Green" },
  { color: "#71717a", name: "Neutral" },
];

export const SECONDARY_COLOR_PRESETS: BrandColorPreset[] = [
  { color: BRAND_FALLBACK.secondary, name: "Graphite (default)" },
  { color: "#1e7a9a", name: "Teal (previous pairing)" },
  { color: "#57668d", name: "Slate (previous default)" },
  { color: "#0f766e", name: "Deep teal" },
  { color: "#7c3aed", name: "Violet" },
];

export const ACCENT_COLOR_PRESETS: BrandColorPreset[] = [
  { color: BRAND_FALLBACK.accent, name: "Amber (default)" },
  { color: "#c9a24b", name: "Gold (previous default)" },
  { color: "#ec4899", name: "Pink" },
  { color: "#10b981", name: "Green" },
  { color: "#71717a", name: "Neutral" },
];
