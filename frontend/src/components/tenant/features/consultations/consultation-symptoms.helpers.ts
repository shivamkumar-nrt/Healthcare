/**
 * A symptom with where it is and how long it has been there.
 *
 * Stored as readable text in the existing symptoms list —
 * "Itching (Location: Forearms; Duration: 1 to 2 weeks)" — so the prescription
 * PDF, the patient portal and the journey print it properly without being
 * taught anything new, and records saved before the location and duration
 * columns read back as a symptom with neither.
 */

export interface SymptomEntry {
  name: string;
  location: string;
  duration: string;
}

const DETAIL = /^(.*?)\s*\(((?:Location|Duration):[^()]*)\)\s*$/;

/** "Itching (Location: Forearms; Duration: 1 to 2 weeks)" → its three parts. */
export function parseSymptomEntry(text: string): SymptomEntry {
  const value = (text ?? "").trim();
  const match = value.match(DETAIL);
  if (!match) {
    return { name: value, location: "", duration: "" };
  }
  let location = "";
  let duration = "";
  for (const part of match[2].split(";")) {
    const [label, ...rest] = part.split(":");
    // Only the leading space is the separator's: a trailing one may be the
    // doctor mid-word ("2 " on the way to "2 weeks").
    const content = rest.join(":").replace(/^\s+/, "");
    if (label.trim() === "Location") location = content;
    else if (label.trim() === "Duration") duration = content;
  }
  return { name: match[1].trim(), location, duration };
}

/** The three parts back into the stored text; the bare name when there is no detail. */
export function formatSymptomEntry(entry: SymptomEntry): string {
  const name = entry.name.trim();
  // Kept as typed, not trimmed: this runs on every keystroke, and trimming
  // would swallow the space between "2" and "weeks".
  const details = [
    entry.location.trim() ? `Location: ${entry.location}` : "",
    entry.duration.trim() ? `Duration: ${entry.duration}` : "",
  ].filter(Boolean);
  return details.length ? `${name} (${details.join("; ")})` : name;
}

/** The symptom's name alone, for telling whether it is already on the list. */
export function symptomName(text: string): string {
  return parseSymptomEntry(text).name;
}

/** Updates one field of one stored symptom, keeping the rest. */
export function updateSymptomEntry(
  symptoms: readonly string[],
  index: number,
  field: keyof SymptomEntry,
  value: string,
): string[] {
  return symptoms.map((text, i) =>
    i === index ? formatSymptomEntry({ ...parseSymptomEntry(text), [field]: value }) : text,
  );
}
