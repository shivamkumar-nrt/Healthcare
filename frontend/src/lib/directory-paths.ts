/*
 * URLs of the public hospital and doctor directory on the platform site.
 *
 * Doctor pages carry the name for readable, keyword-bearing URLs
 * (`/doctors/asha-mehta-<uuid>`), but only the trailing id is trusted when
 * the page loads, so a renamed doctor's old links keep working.
 */

const UUID_AT_END =
  /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function slugifyName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function doctorPath(doctor: { id: string; name: string }): string {
  const slug = slugifyName(doctor.name);
  return `/doctors/${slug ? `${slug}-` : ""}${doctor.id}`;
}

/** The doctor id at the end of a `/doctors/[segment]`, or null. */
export function doctorIdFromSegment(segment: string): string | null {
  const match = UUID_AT_END.exec(decodeURIComponent(segment));
  return match ? match[1].toLowerCase() : null;
}

export function hospitalPath(hospital: { slug: string }): string {
  return `/hospitals/${hospital.slug}`;
}

/** Builds a directory list URL, dropping empty values and page 1. */
export function directoryHref(
  base: "/hospitals" | "/doctors",
  params: Record<string, string | number | undefined | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (key === "page" && Number(value) <= 1) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `${base}?${text}` : base;
}
