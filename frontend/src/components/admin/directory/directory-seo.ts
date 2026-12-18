import type { Metadata } from "next";
import { buildSeoMetadata } from "@/lib/seo";
import type { DirectoryQuery } from "@/services/public-directory.server";

/*
 * Titles for directory list pages. A specialty and/or city filter makes a
 * useful landing page of its own ("Cardiology doctors in Jaipur"), so those
 * stay indexable; free-text searches, the narrower doctor filters and deep
 * pages are thin duplicates and are kept out of the index (links are still
 * followed).
 */
export function directoryListMetadata(
  kind: "hospitals" | "doctors",
  query: DirectoryQuery,
): Metadata {
  const noun = kind === "hospitals" ? "Hospitals & clinics" : "Doctors";
  const specialty = query.specialty;
  const city = query.city;

  let title = kind === "hospitals" ? "Find a hospital" : "Find a doctor";
  if (specialty && city)
    title = `${specialty} ${noun.toLowerCase()} in ${city}`;
  else if (specialty) title = `${specialty} ${noun.toLowerCase()}`;
  else if (city) title = `${noun} in ${city}`;
  title = title.charAt(0).toUpperCase() + title.slice(1);

  const where = city ? ` in ${city}` : "";
  const what = specialty ? ` for ${specialty}` : "";
  const description =
    kind === "hospitals"
      ? `Search hospitals and clinics${where}${what}. Compare specialties, branches and doctors, and book an appointment online.`
      : `Search doctors${where}${what}. Compare qualifications, experience, consultation fees and timings, and book an appointment online.`;

  const metadata = buildSeoMetadata({ title, description });
  // Gender, language, fee and availability filters only narrow a list page.
  const narrowed = Boolean(
    query.gender ||
    query.language ||
    query.fee ||
    query.teleconsultation ||
    query.acceptingNewPatients,
  );
  const thin = Boolean(query.search) || narrowed || (query.page ?? 1) > 1;
  return thin
    ? { ...metadata, robots: { index: false, follow: true } }
    : metadata;
}

/** Serialises JSON-LD safely for a <script> tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
