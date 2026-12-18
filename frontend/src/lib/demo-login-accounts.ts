/**
 * Sign-in shortcuts for a demo clinic, and the gate that keeps them there.
 *
 * One frontend build serves every subdomain — `admin.*`, the demo tenant, and
 * each real clinic — so an ungated block of credentials on `/login` would print
 * a working Director password on a paying customer's sign-in page.
 *
 * Two things follow from that, and both matter:
 *
 * 1. Nothing renders unless the host's tenant slug is named in
 *    `NEXT_PUBLIC_DEMO_LOGIN_TENANTS`.
 * 2. The accounts themselves come from `NEXT_PUBLIC_DEMO_LOGIN_ACCOUNTS`
 *    rather than from a constant in this file. A hardcoded list would be
 *    compiled into the login chunk of *every* build and readable in the browser
 *    even where the gate hides it — the gate would cover the screen and not the
 *    bundle. A build that does not set the variable ships no credentials at all.
 *
 * Both are read as strings passed in by the caller rather than off `process`, so
 * the rules can be tested without a browser or a mutated environment.
 */

export type DemoLoginAccount = {
  /** Role name shown on the chip. */
  label: string;
  email: string;
  password: string;
};

/**
 * Parses `label:email:password` entries separated by commas.
 *
 * Split on the first two colons only: a password may contain one, and a
 * credential that silently loses its tail is worse than one that is absent.
 */
export function parseDemoLoginAccounts(
  rawAccounts: string | undefined | null,
): DemoLoginAccount[] {
  return (rawAccounts ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const firstColon = entry.indexOf(":");
      const secondColon = entry.indexOf(":", firstColon + 1);
      if (firstColon < 0 || secondColon < 0) {
        return null;
      }

      return {
        label: entry.slice(0, firstColon).trim(),
        email: entry.slice(firstColon + 1, secondColon).trim(),
        password: entry.slice(secondColon + 1),
      };
    })
    .filter(
      (account): account is DemoLoginAccount =>
        account !== null &&
        account.label.length > 0 &&
        account.email.length > 0 &&
        account.password.length > 0,
    );
}

/** Tenant slugs allowed to show the shortcuts, from a comma-separated list. */
export function parseDemoLoginTenants(
  rawAllowlist: string | undefined | null,
): string[] {
  return (rawAllowlist ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * The tenant a host belongs to, or `undefined` when it is not a tenant host.
 *
 * `admin` and `patient` run the platform console and the patient portal rather
 * than a clinic workspace, and a bare host (`localhost`, an IP) has no tenant at
 * all — none of them may match an allowlist entry.
 */
export function resolveHostTenantSlug(
  hostname: string | undefined | null,
): string | undefined {
  const host = hostname?.trim().toLowerCase().split(":")[0] ?? "";
  if (!host || !host.includes(".")) {
    return undefined;
  }

  const slug = host.split(".")[0];
  if (!slug || slug === "www" || slug === "admin" || slug === "patient") {
    return undefined;
  }

  return slug;
}

/**
 * The accounts to offer on this host — empty unless its tenant is allowlisted.
 */
export function resolveDemoLoginAccounts(
  hostname: string | undefined | null,
  rawAllowlist: string | undefined | null,
  rawAccounts: string | undefined | null,
): DemoLoginAccount[] {
  const allowedTenants = parseDemoLoginTenants(rawAllowlist);
  if (allowedTenants.length === 0) {
    return [];
  }

  const tenantSlug = resolveHostTenantSlug(hostname);
  if (!tenantSlug || !allowedTenants.includes(tenantSlug)) {
    return [];
  }

  return parseDemoLoginAccounts(rawAccounts);
}
