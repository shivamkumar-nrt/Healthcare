/**
 * The form a pharmacy item is dispensed in, as the prescription sees it.
 *
 * The pharmacy records it in `dosageForm` (Tablet, Lotion, Shampoo, Eye
 * Drops…). Items saved before that field existed carried the form in
 * `category`, which now holds a classification ("Allopathic Medicine"), so
 * `category` counts only when it names a form. The name and pack are read
 * last, and an item none of them place gets no form at all - a wrong
 * "Tablet" would dose a lotion as a tablet.
 */

const FORM_WORDS =
  /\b(tab|tablet|cap|capsule|softgel|syrup|suspension|elixir|drops?|injection|inj|ampoule|vial|cream|ointment|gel|lotion|solution|serum|face\s*wash|sunscreen|shampoo|soap|foam|powder|sachet|granules?|spray|inhaler|rotacap|respule|suppository|patch|lozenge|mouthwash)s?\b/i;

/** Read from a name or pack, most specific first: "Shampoo Sachet" is a shampoo. */
const NAME_FORMS: Array<[RegExp, string]> = [
  [/\bshampoo\b/i, "Shampoo"],
  [/\bface\s*wash\b/i, "Face Wash"],
  [/\bsunscreen\b/i, "Sunscreen"],
  [/\bsoap\b/i, "Soap"],
  [/\blotion\b/i, "Lotion"],
  [/\bserum\b/i, "Serum"],
  [/\bfoam\b/i, "Foam"],
  [/\bnasal\s*spray\b/i, "Nasal Spray"],
  [/\beye\s*drops?\b/i, "Eye Drops"],
  [/\bear\s*drops?\b/i, "Ear Drops"],
  [/\bdrops?\b/i, "Drops"],
  [/\binhaler\b/i, "Inhaler"],
  [/\b(inj|injection)\b/i, "Injection"],
  [/\b(ampoule|vial)s?\b/i, "Injection"],
  [/\b(syrup|syp)\b/i, "Syrup"],
  [/\b(suspension|susp)\b/i, "Suspension"],
  [/\bsolution\b/i, "Solution"],
  [/\bointment\b/i, "Ointment"],
  [/\bcream\b/i, "Cream"],
  [/\bgel\b/i, "Gel"],
  [/\bsachet\b/i, "Sachet"],
  [/\bpowder\b/i, "Powder"],
  [/\bspray\b/i, "Spray"],
  [/\bsuppository\b/i, "Suppository"],
  [/\bpatch\b/i, "Patch"],
  [/\b(cap|capsule|softgel)s?\b/i, "Capsule"],
  [/\b(tab|tablet)s?\b/i, "Tablet"],
];

export function resolvePharmacyDosageForm(item: {
  dosageForm?: string | null;
  category?: string | null;
  name?: string | null;
  packSize?: string | null;
  salesUnitLabel?: string | null;
}): string {
  const dosageForm = item.dosageForm?.trim();
  if (dosageForm) return dosageForm;

  const category = item.category?.trim();
  if (category && FORM_WORDS.test(category)) return category;

  const text = [item.name, item.packSize, item.salesUnitLabel]
    .filter(Boolean)
    .join(" ");
  return NAME_FORMS.find(([pattern]) => pattern.test(text))?.[1] ?? "";
}

/** How a form is taken, for the prescription's route column. */
export function routeForDosageForm(form: string): string {
  if (/\b(inj|injection|ampoule|vial)\b/i.test(form)) return "IV";
  if (/\b(inhaler|rotacap|respule)\b/i.test(form)) return "Inhalation";
  if (/\beye\b/i.test(form)) return "Ophthalmic";
  if (/\bear\b/i.test(form)) return "Otic";
  if (/\bnasal\b/i.test(form)) return "Nasal";
  if (/\bsuppository\b/i.test(form)) return "Rectal";
  if (
    /\b(cream|ointment|gel|lotion|serum|shampoo|soap|face\s*wash|sunscreen|foam|spray|dusting\s*powder|patch|paint)\b/i.test(
      form,
    )
  ) {
    return "Topical";
  }
  // Plain "Drops" were mapped to the eye before; kept so old lines read the same.
  if (/\bdrops?\b/i.test(form)) return "Ophthalmic";
  return "Oral";
}
