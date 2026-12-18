export function formatOptionalPatientDate(
  value: string | null | undefined,
  options: Intl.DateTimeFormatOptions,
  fallback = "N/A",
): string {
  const normalized = value?.trim();
  if (!normalized) {
    return fallback;
  }

  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(normalized)
    ? new Date(`${normalized}T00:00:00`)
    : new Date(normalized);

  if (Number.isNaN(parsed.getTime())) {
    return fallback;
  }

  return parsed.toLocaleDateString("en-IN", options);
}
