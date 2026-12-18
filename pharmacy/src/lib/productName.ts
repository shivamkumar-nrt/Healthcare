/**
 * A product's name with its strength, as the counter reads it.
 *
 * Most item masters already carry the strength in the name ("Paracetamol
 * 500mg"), and the strength field again ("500 mg"), so name + strength read
 * "Paracetamol 500mg 500 mg". The strength is added only when the name does
 * not already say it — compared without case or the space between number and
 * unit, and as a whole token, so "Crocin 50mg" still gains a "500mg".
 */

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(\d)\s+(?=[a-z%µμ])/g, '$1')
    .trim();
}

function containsToken(haystack: string, needle: string): boolean {
  let from = haystack.indexOf(needle);
  while (from !== -1) {
    const before = haystack[from - 1];
    const after = haystack[from + needle.length];
    const edge = /[a-z0-9.]/;
    if ((!before || !edge.test(before)) && (!after || !/[a-z0-9]/.test(after))) return true;
    from = haystack.indexOf(needle, from + 1);
  }
  return false;
}

/** The strength to show after the name, or '' when the name already has it. */
export function strengthSuffix(name: string, strength: string | null | undefined): string {
  const trimmed = strength?.trim() ?? '';
  if (!trimmed) return '';
  return containsToken(normalise(name), normalise(trimmed)) ? '' : trimmed;
}

/** "Name strength", with the strength left out when the name already says it. */
export function nameWithStrength(name: string, strength: string | null | undefined): string {
  const suffix = strengthSuffix(name, strength);
  return suffix ? `${name} ${suffix}` : name;
}
