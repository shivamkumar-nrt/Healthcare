/**
 * Arrow-key movement through the Quick Search list (17-11-2026).
 *
 * The footer always promised "↑ ↓ Navigate, ↵ Select", but nothing listened
 * for the arrows. The list is one flat run of whatever is on screen (recent
 * searches and quick links, or the AI answer's rows, record hits and pages),
 * and -1 means nothing is picked yet, so Enter still asks a question.
 */
export function nextSearchIndex(
  current: number,
  count: number,
  direction: "up" | "down",
): number {
  if (count <= 0) return -1;
  if (direction === "down") {
    return current < 0 || current >= count - 1 ? 0 : current + 1;
  }
  return current <= 0 || current >= count ? count - 1 : current - 1;
}
