/**
 * Renders a patient age for the compact "age / gender" labels.
 *
 * `age` is null whenever the patient has no recorded date of birth. Printing
 * that as `0y` claimed a real clinical fact the record does not hold — a
 * newborn — so an unknown age reads as a dash instead.
 *
 * Whole years read "0y" for every baby, so when the date of birth is passed a
 * patient under one year shows months ("6 mo"), and under one month days.
 */
export interface PatientAgeOptions {
  /** YYYY-MM-DD or a full ISO timestamp. */
  dateOfBirth?: string | null;
  today?: Date;
}

type InfantAge = { unit: "month" | "day"; value: number };

function parseBirthDate(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value?.trim() ?? "");
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Months (or days, under a month) for a patient younger than one year. */
function infantAge(options?: PatientAgeOptions): InfantAge | null {
  const birth = parseBirthDate(options?.dateOfBirth);
  if (!birth) return null;
  const today = options?.today ?? new Date();
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (birth.getTime() > now.getTime()) return null;
  let months =
    (now.getFullYear() - birth.getFullYear()) * 12 +
    (now.getMonth() - birth.getMonth());
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months >= 12) return null;
  if (months >= 1) return { unit: "month", value: months };
  const days = Math.round((now.getTime() - birth.getTime()) / 86_400_000);
  return { unit: "day", value: days };
}

export function formatPatientAge(
  age: number | null | undefined,
  fallback = "—",
  options?: PatientAgeOptions,
): string {
  const infant = infantAge(options);
  if (infant) return `${infant.value} ${infant.unit === "month" ? "mo" : "d"}`;
  return typeof age === "number" && Number.isFinite(age)
    ? `${age}y`
    : fallback;
}

/** Spelled-out form ("36 years", "6 months") for detail screens. */
export function formatPatientAgeLong(
  age: number | null | undefined,
  fallback = "—",
  options?: PatientAgeOptions,
): string {
  const plural = (value: number, unit: string) =>
    `${value} ${unit}${value === 1 ? "" : "s"}`;
  const infant = infantAge(options);
  if (infant) return plural(infant.value, infant.unit);
  return typeof age === "number" && Number.isFinite(age)
    ? plural(age, "year")
    : fallback;
}
