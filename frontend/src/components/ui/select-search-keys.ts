/**
 * Whether a key pressed while an option has focus belongs in the search box.
 * Hovering an option moves focus onto it, so without this a Backspace did
 * nothing: the text stayed and the list never refreshed.
 */
export function belongsInSearchBox(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">,
): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key === "Backspace" || event.key === "Delete") return true;
  return event.key.length === 1 && event.key !== " ";
}
