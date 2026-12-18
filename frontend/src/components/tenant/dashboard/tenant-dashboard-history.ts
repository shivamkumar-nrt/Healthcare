/**
 * In-app history depth used by the header's Back button.
 *
 * `window.history.length` also counts entries from before the app was opened,
 * so popping it can throw the user out of the app. Instead we count route
 * changes we have actually seen: a screen opened by a deep link or in a new tab
 * starts at depth 0, which is what tells the Back button to use its fallback
 * (the parent breadcrumb) rather than the browser's history.
 */

export interface NavigationHistoryState {
  depth: number;
  /** Set while a `router.back()` we triggered is still in flight. */
  isPopping: boolean;
  previousPath: string | null;
}

export function createNavigationHistoryState(): NavigationHistoryState {
  return { depth: 0, isPopping: false, previousPath: null };
}

/** Folds a route change into the tracked depth. */
export function recordPathChange(
  state: NavigationHistoryState,
  pathname: string,
): NavigationHistoryState {
  if (state.previousPath === null) {
    state.previousPath = pathname;
    return state;
  }

  if (state.previousPath === pathname) {
    return state;
  }

  state.previousPath = pathname;

  if (state.isPopping) {
    state.isPopping = false;
    state.depth = Math.max(0, state.depth - 1);
    return state;
  }

  state.depth += 1;
  return state;
}

export function canPopHistory(state: NavigationHistoryState): boolean {
  return state.depth > 0;
}

/** Marks the next route change as the result of our own back navigation. */
export function markHistoryPop(state: NavigationHistoryState): void {
  state.isPopping = true;
}
