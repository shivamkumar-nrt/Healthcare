"use client";

import { createContext, useContext } from "react";

/**
 * Whether the screen being rendered is inside a route modal, and how to leave.
 *
 * This lives on its own, importing nothing, because both ends of the
 * relationship need it: the host that opens the dialogs, and `PageHeader`,
 * which the screens inside those dialogs render. Putting it beside either one
 * would make the two import each other.
 */
export type RouteModalShell = {
  close: () => void;
  back: () => void;
  /** How many screens deep — a Back button is only meaningful past the first. */
  depth: number;
};

export const RouteModalShellContext = createContext<RouteModalShell | null>(
  null,
);

export function useRouteModalShell() {
  return useContext(RouteModalShellContext);
}
