/*
 * Photo slots for the public site.
 *
 * To use a real photograph, drop the file in `public/marketing/photos/` and put
 * its path here, e.g. `hero: "/marketing/photos/hero.jpg"`. It is laid under
 * the section's colour wash, so text stays readable in light and dark mode.
 * Leave a slot as `null` to keep the drawn artwork on its own.
 *
 * Landscape photos around 1920px wide work best; keep each under ~300 KB.
 */
export const MARKETING_PHOTOS: Record<
  "hero" | "pageHero" | "journey" | "cta",
  string | null
> = {
  hero: null,
  pageHero: null,
  journey: null,
  cta: null,
};
