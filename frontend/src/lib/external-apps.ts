/**
 * Where the platform's separately deployed apps live, from here.
 *
 * Most of Klinivate is one Next build, but not all of it. The pharmacy counter
 * terminal is its own app on its own origin, sharing this one's session cookie
 * and API. A navigation tab can name it (`externalApp` in the navigation
 * manifest) and this is what turns that name into an address.
 *
 * The address is resolved in the browser rather than sent by the API on
 * purpose. It depends on the host the operator is already on - which tenant's
 * subdomain, http or https, which port - and the API serves one manifest to
 * every tenant on every host. Deriving it from `window.location` keeps a
 * pharmacist on `acme.klinivate.in` going to Acme's terminal and not to
 * whichever one happened to be configured when the manifest was built.
 */

export const EXTERNAL_APP_IDS = {
  pharmacyTerminal: "pharmacy-terminal",
} as const;

export type PharmacyTerminalPlacement = {
  /**
   * Explicit origin for the terminal, when it is not simply this host - a
   * separate subdomain, say. Wins over everything else.
   */
  origin?: string;
  /**
   * Path the terminal is mounted under on this same host, behind a reverse
   * proxy (`/pharmacy` in production). Keeps the tenant subdomain and the
   * session cookie without leaving the origin.
   */
  path?: string;
  /** The port the terminal's own `npm run dev`/`start` binds. */
  port?: string;
};

const PHARMACY_TERMINAL_PLACEMENT: PharmacyTerminalPlacement = {
  origin: process.env.NEXT_PUBLIC_PHARMACY_TERMINAL_ORIGIN,
  path: process.env.NEXT_PUBLIC_PHARMACY_TERMINAL_PATH,
  port: process.env.NEXT_PUBLIC_PHARMACY_TERMINAL_PORT,
};

function stripTrailingSlash(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

/**
 * The URL for an external app, or null if this build cannot place it.
 *
 * Null rather than a guess: a tab that goes nowhere is worse than a tab that
 * is not shown, because the operator learns to distrust the navigation.
 */
export function resolveExternalAppUrl(
  appId: string,
  location: Pick<Location, "protocol" | "hostname"> | null | undefined,
  placement: PharmacyTerminalPlacement = PHARMACY_TERMINAL_PLACEMENT,
): string | null {
  if (appId !== EXTERNAL_APP_IDS.pharmacyTerminal) {
    return null;
  }

  const origin = placement.origin?.trim();
  if (origin) {
    return stripTrailingSlash(origin);
  }

  // Same origin, so a root-relative path is the whole address: whatever tenant
  // subdomain, scheme and port the operator is on carry over untouched. Only a
  // single-slash path is honoured - `//host` would leave the origin.
  const path = placement.path?.trim();
  if (path && path.startsWith("/") && !path.startsWith("//")) {
    return stripTrailingSlash(path) || "/";
  }

  // No configured origin: the terminal is this same host on its own port. That
  // is the dev setup and the single-box deployment, and it keeps the tenant
  // subdomain - which is what the terminal resolves its own tenant from.
  const hostname = location?.hostname?.trim();
  if (!hostname) {
    return null;
  }

  const protocol = location?.protocol === "https:" ? "https:" : "http:";
  const port = placement.port?.trim() || "3020";
  return `${protocol}//${hostname}:${port}`;
}

/** `/pharmacy`, `/pharmacy/...`, `/pharmacy?...` - not `/pharmacy-x` or `/pharmacyfoo`. */
const PHARMACY_APP_PATH_PREFIX = /^\/pharmacy(?=$|[/?#])/;

/**
 * Where a `/pharmacy/...` link (a notification's `actionUrl`, say) really goes,
 * or null when the link is not the pharmacy terminal's.
 *
 * The API writes these links as the terminal sees itself in production:
 * mounted at `/pharmacy` on the tenant host. That is not a route in this app,
 * so they need a full-page navigation to wherever the terminal is placed. The
 * `/pharmacy` prefix is swapped for the terminal's resolved address - the
 * same one its navigation tab opens - so under Apache it stays `/pharmacy/...`
 * and in development it becomes `http://<host>:3020/...`, where the terminal
 * has no base path. With nothing to resolve against, the link is kept as is:
 * a same-origin path is the best remaining guess.
 */
export function resolvePharmacyAppLink(
  actionUrl: string,
  location: Pick<Location, "protocol" | "hostname"> | null | undefined,
  placement: PharmacyTerminalPlacement = PHARMACY_TERMINAL_PLACEMENT,
): string | null {
  const prefix = PHARMACY_APP_PATH_PREFIX.exec(actionUrl);
  if (!prefix) {
    return null;
  }

  let rest = actionUrl.slice(prefix[0].length);
  if (rest.startsWith("?") || rest.startsWith("#")) {
    rest = `/${rest}`;
  }

  const base = resolveExternalAppUrl(
    EXTERNAL_APP_IDS.pharmacyTerminal,
    location,
    placement,
  );
  if (base === null) {
    return actionUrl;
  }

  const root = base === "/" ? "" : base;
  return `${root}${rest}` || "/";
}

/**
 * Whether this build knows how to place an app at all.
 *
 * Separate from resolving the URL because it has to be answerable on the
 * server, where there is no host: navigation is decided during the first
 * render, so a check that needs `window` would drop every external tab before
 * hydration and never reconsider. This answers "is this a real app id", which
 * is all the render needs; the address itself is only wanted on click.
 */
export function isKnownExternalApp(appId: string | undefined): boolean {
  return (
    typeof appId === "string" &&
    (Object.values(EXTERNAL_APP_IDS) as string[]).includes(appId)
  );
}

/**
 * The URL for an external app as seen from the current page.
 *
 * Null on the server, where there is no host to resolve against. Callers use
 * this at the moment of navigation, never to decide what to render.
 */
export function resolveExternalAppUrlFromWindow(appId: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return resolveExternalAppUrl(appId, window.location);
}

/** {@link resolvePharmacyAppLink} as seen from the current page; null on the server. */
export function resolvePharmacyAppLinkFromWindow(actionUrl: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return resolvePharmacyAppLink(actionUrl, window.location);
}
