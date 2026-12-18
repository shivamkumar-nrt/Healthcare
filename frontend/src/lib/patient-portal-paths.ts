export const patientPortalRoutes = {
  home: "/",
  login: "/login",
  setupPassword: "/setup-password",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  appointments: "/appointments",
  invoices: "/invoices",
  prescriptions: "/prescriptions",
  // Not "/pharmacy": in production Apache sends every host's /pharmacy to the
  // separate pharmacy app, so the portal page would never be reached there.
  pharmacy: "/medicines",
  records: "/records",
  emr: "/emr",
  chat: "/chat",
  book: "/book",
  profile: "/profile",
  support: "/support",
  privacy: "/privacy",
  terms: "/terms",
} as const;

const legacyPatientBasePath = "/patient";

const patientPortalRoutePrefixes = [
  patientPortalRoutes.appointments,
  patientPortalRoutes.invoices,
  patientPortalRoutes.prescriptions,
  patientPortalRoutes.pharmacy,
  patientPortalRoutes.records,
  patientPortalRoutes.emr,
  patientPortalRoutes.chat,
  patientPortalRoutes.book,
  patientPortalRoutes.profile,
  patientPortalRoutes.support,
] as const;

const patientAuthPathSet = new Set<string>([
  patientPortalRoutes.login,
  patientPortalRoutes.setupPassword,
  patientPortalRoutes.forgotPassword,
  patientPortalRoutes.resetPassword,
]);

export function normalizePatientPortalPath(path?: string | null): string {
  const url = new URL(
    path ?? patientPortalRoutes.home,
    "https://patient.local",
  );
  let normalizedPathname = url.pathname.trim() || patientPortalRoutes.home;

  if (normalizedPathname === legacyPatientBasePath) {
    normalizedPathname = patientPortalRoutes.home;
  } else if (normalizedPathname.startsWith(`${legacyPatientBasePath}/`)) {
    normalizedPathname =
      normalizedPathname.slice(legacyPatientBasePath.length) ||
      patientPortalRoutes.home;
  }

  if (!normalizedPathname.startsWith("/")) {
    normalizedPathname = `/${normalizedPathname}`;
  }

  url.pathname = normalizedPathname || patientPortalRoutes.home;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function isPatientAuthPortalPath(path?: string | null): boolean {
  const normalizedPath = new URL(
    normalizePatientPortalPath(path),
    "https://patient.local",
  ).pathname;

  return patientAuthPathSet.has(normalizedPath);
}

/**
 * Portal pages anyone may read, signed in or not (the legal pages the footer
 * and sign-up screens link to). Unlike auth pages, a signed-in patient is not
 * bounced away from them.
 */
const patientPublicPathSet = new Set<string>([
  patientPortalRoutes.privacy,
  patientPortalRoutes.terms,
]);

export function isPatientPublicPortalPath(path?: string | null): boolean {
  const normalizedPath = new URL(
    normalizePatientPortalPath(path),
    "https://patient.local",
  ).pathname;

  return patientPublicPathSet.has(normalizedPath);
}

export function isKnownPatientPortalPath(path?: string | null): boolean {
  const normalizedPath = new URL(
    normalizePatientPortalPath(path),
    "https://patient.local",
  ).pathname;

  if (
    normalizedPath === patientPortalRoutes.home ||
    isPatientAuthPortalPath(normalizedPath) ||
    isPatientPublicPortalPath(normalizedPath)
  ) {
    return true;
  }

  return patientPortalRoutePrefixes.some(
    (prefix) =>
      normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`),
  );
}

export function toLegacyPatientPortalPath(path?: string | null): string {
  const normalized = new URL(
    normalizePatientPortalPath(path),
    "https://patient.local",
  );
  const legacyPathname =
    normalized.pathname === patientPortalRoutes.home
      ? legacyPatientBasePath
      : `${legacyPatientBasePath}${normalized.pathname}`;

  return `${legacyPathname}${normalized.search}${normalized.hash}`;
}
