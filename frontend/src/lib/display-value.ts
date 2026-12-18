export function displayOptionalText(
  value: string | null | undefined,
  fallback = "N/A",
): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || fallback;
}

export function displayOptionalNumber(
  value: number | null | undefined,
  fallback = "N/A",
): string {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : fallback;
}
