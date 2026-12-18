/**
 * Shortcuts that work on every screen of the pharmacy app (Ctrl+K and "/"
 * for search live in GlobalSearch itself).
 */

interface KeyLike {
  key: string;
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey?: boolean;
}

/**
 * Alt+P: open the POS from anywhere.
 *
 * Not on the POS itself, where Alt+P already puts the cursor in the
 * prescribing doctor box (posShortcuts.ts) — the counter's own shortcut wins
 * there, and "go to the POS" from the POS would do nothing anyway. `code` is
 * read as well as `key` because on some keyboards Alt+P types a symbol.
 */
export function opensPos(event: KeyLike, pathname: string | null): boolean {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return false;
  }
  if (event.key.toLowerCase() !== 'p' && event.code !== 'KeyP') {
    return false;
  }
  return !(pathname ?? '').startsWith('/pos');
}

export const POS_HREF = '/pos';
