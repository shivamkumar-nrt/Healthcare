/**
 * Display metadata for a plan feature's category.
 *
 * The taxonomy itself lives in the backend (`FeatureCategories.ts`) and rides
 * along on every feature response as `categoryLabel` / `categoryDescription` /
 * `categoryOrder`. Nothing is mirrored here — this module only unpacks those
 * fields and degrades gracefully when they are absent (a response cached before
 * the fields shipped, or a category row that outlived the catalogue).
 */
export interface FeatureCategoryDisplay {
  slug: string;
  label: string;
  description: string;
  order: number;
}

/** Unknown categories sort after every known one. Matches the backend. */
export const UNKNOWN_FEATURE_CATEGORY_ORDER = 9_000;

export interface CategorisedFeature {
  category?: string | null;
  categoryLabel?: string | null;
  categoryDescription?: string | null;
  categoryOrder?: number | null;
}

/** Words that are acronyms in clinic usage — "Opd" would read as a typo. */
const CATEGORY_ACRONYMS = new Set([
  "opd",
  "ipd",
  "ot",
  "er",
  "tpa",
  "cms",
  "emr",
  "ai",
  "pos",
]);

function titleCaseSlug(slug: string): string {
  return slug
    .split(/[-_.\s]+/)
    .filter(Boolean)
    .map((word) =>
      CATEGORY_ACRONYMS.has(word.toLowerCase())
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(" ");
}

export function getFeatureCategoryDisplay(
  feature: CategorisedFeature,
): FeatureCategoryDisplay {
  const slug = feature.category?.trim() || "other";

  return {
    slug,
    label: feature.categoryLabel?.trim() || titleCaseSlug(slug),
    description: feature.categoryDescription?.trim() || "",
    order: feature.categoryOrder ?? UNKNOWN_FEATURE_CATEGORY_ORDER,
  };
}

export interface FeatureCategoryGroup<TFeature> {
  category: FeatureCategoryDisplay;
  features: TFeature[];
}

/**
 * Groups features by category in product order — the order the clinic's own
 * sidebar uses — falling back to A→Z label order for anything unranked.
 */
export function groupFeaturesByCategory<TFeature extends CategorisedFeature>(
  features: TFeature[],
): FeatureCategoryGroup<TFeature>[] {
  const groups = new Map<string, FeatureCategoryGroup<TFeature>>();

  for (const feature of features) {
    const category = getFeatureCategoryDisplay(feature);
    const existing = groups.get(category.slug);

    if (existing) {
      existing.features.push(feature);
      continue;
    }

    groups.set(category.slug, { category, features: [feature] });
  }

  return Array.from(groups.values()).sort(
    (a, b) =>
      a.category.order - b.category.order ||
      a.category.label.localeCompare(b.category.label),
  );
}
