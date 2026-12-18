"use client";

import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { Routes } from "@/config/routes";
import {
  isKnownPatientPortalPath,
  normalizePatientPortalPath,
} from "@/lib/patient-portal-paths";
import { authService, type AuthUserProfile } from "@/services/auth.service";
import { rolesService } from "@/services/roles.service";
import { navigationService } from "@/services/navigation.service";
import { hasTenantPermissionAndFeature } from "@/lib/tenant-permissions";
import {
  compileTenantNavigationManifest,
  isTenantNavigationManifest,
  EMPTY_TENANT_ACCESS_MANIFEST,
  type TenantAccessManifest,
} from "@/lib/tenant-navigation-manifest";
import { isTenantPublicClinicPath } from "@/lib/tenant-public-paths";
import { isPlatformPublicPath } from "@/lib/platform-public-paths";
import {
  SESSION_EXPIRED_EVENT,
  SESSION_EXPIRED_MESSAGE,
  setClientSubscriptionReadOnlyMode,
} from "@/lib/client-api";
import { toast } from "sonner";
import {
  buildTenantAwareRedirect,
  navigateClient,
  resolveTenantSlug,
} from "@/lib/auth-redirect";

type User = AuthUserProfile;
const PERMISSION_CACHE_KEY = "auth:permissionSlugs";
const PLAN_FEATURE_CACHE_KEY = "auth:planFeatureSlugs";
const NAVIGATION_MANIFEST_CACHE_KEY = "auth:tenantNavigationManifest";
/** Attempt 0 is immediate; the rest back off before giving up and saying so. */
const NAVIGATION_MANIFEST_RETRY_DELAYS = [0, 1_000, 3_000, 8_000] as const;
const MAX_RATE_LIMIT_RETRIES = 5;

/**
 * A staff member completing onboarding from an emailed link: no session is
 * needed, and someone already signed in (an admin checking the link) is not
 * sent away from it either.
 */
function isStaffSelfOnboardingPath(path: string) {
  const normalized = path.replace(/^\/(admin|tenant)(?=\/)/, "");
  return normalized === "/staff-onboarding";
}

function isAuthPath(path: string) {
  const normalized = path.startsWith("/admin") ? path.slice(6) || "/" : path;
  if (isPatientPortalSurface(normalized)) {
    return true;
  }

  return (
    isTenantPublicClinicPath(normalized) ||
    isPlatformPublicPath(normalized) ||
    normalized === "/public" ||
    normalized.startsWith("/onboarding") ||
    isStaffSelfOnboardingPath(normalized) ||
    normalized === Routes.Login ||
    normalized === Routes.OtpVerification ||
    normalized === Routes.ForgotPassword ||
    normalized === Routes.ResetPassword ||
    normalized === Routes.ForcePasswordChange ||
    normalized === Routes.AuthenticatorSetup
  );
}

function isPatientHost() {
  if (typeof window === "undefined") {
    return false;
  }

  const hostname = window.location.hostname.trim().toLowerCase();
  return hostname === "patient.localtest.me" || hostname.startsWith("patient.");
}

function isTenantHost() {
  if (typeof window === "undefined") {
    return false;
  }

  const hostname = window.location.hostname.trim().toLowerCase();
  if (
    hostname === "localhost" ||
    hostname === "admin.localhost" ||
    hostname === "admin.localtest.me" ||
    hostname === "patient.localtest.me" ||
    hostname === "www.localtest.me"
  ) {
    return false;
  }

  return (
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".localtest.me") ||
    (!hostname.startsWith("admin.") &&
      !hostname.startsWith("patient.") &&
      !hostname.startsWith("www.") &&
      hostname.split(".").length > 2)
  );
}

function isPatientPortalSurface(path: string) {
  if (!isPatientHost()) {
    return false;
  }

  return isKnownPatientPortalPath(normalizePatientPortalPath(path));
}

function readCachedPermissionSlugs(): Set<string> {
  if (typeof window === "undefined") {
    return new Set();
  }

  try {
    const raw = window.sessionStorage.getItem(PERMISSION_CACHE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

function writeCachedPermissionSlugs(slugs: Set<string>) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (slugs.size === 0) {
      window.sessionStorage.removeItem(PERMISSION_CACHE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      PERMISSION_CACHE_KEY,
      JSON.stringify(Array.from(slugs)),
    );
  } catch {
    // Ignore cache persistence failures.
  }
}

function readCachedPlanFeatureSlugs(): Set<string> {
  if (typeof window === "undefined") {
    return new Set();
  }

  try {
    const raw = window.sessionStorage.getItem(PLAN_FEATURE_CACHE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

function writeCachedPlanFeatureSlugs(slugs: Set<string>) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (slugs.size === 0) {
      window.sessionStorage.removeItem(PLAN_FEATURE_CACHE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      PLAN_FEATURE_CACHE_KEY,
      JSON.stringify(Array.from(slugs)),
    );
  } catch {
    // Ignore cache persistence failures.
  }
}

/**
 * The manifest is static per deployment, so it is cached for the session.
 *
 * Read back through `isTenantNavigationManifest` rather than trusted: a
 * truncated or stale payload compiles into a manifest with no route rules,
 * which fails closed and empties the sidebar instead of erroring — a symptom
 * that reads as a permissions bug and is very hard to trace back to here.
 */
function readCachedNavigationManifest(): TenantAccessManifest {
  if (typeof window === "undefined") {
    return EMPTY_TENANT_ACCESS_MANIFEST;
  }

  try {
    const raw = window.sessionStorage.getItem(NAVIGATION_MANIFEST_CACHE_KEY);
    if (!raw) return EMPTY_TENANT_ACCESS_MANIFEST;
    const parsed: unknown = JSON.parse(raw);
    if (!isTenantNavigationManifest(parsed)) {
      window.sessionStorage.removeItem(NAVIGATION_MANIFEST_CACHE_KEY);
      return EMPTY_TENANT_ACCESS_MANIFEST;
    }
    return compileTenantNavigationManifest(parsed);
  } catch {
    return EMPTY_TENANT_ACCESS_MANIFEST;
  }
}

function writeCachedNavigationManifest(manifest: unknown) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.setItem(
      NAVIGATION_MANIFEST_CACHE_KEY,
      JSON.stringify(manifest),
    );
  } catch {
    // Ignore cache persistence failures.
  }
}

function isRateLimitError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const message = error.message.toUpperCase();
  return (
    message.includes("RATE_LIMITED") ||
    message.includes("TOO MANY REQUESTS") ||
    message.includes("THROTTLEREXCEPTION")
  );
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  permissionsLoading: boolean;
  permissionSlugs: Set<string>;
  planFeatureSlugs: Set<string>;
  /**
   * False until a profile response has actually set the plan features.
   *
   * An empty plan-feature set is not "this plan grants nothing" — it is almost
   * always "the profile has not come back yet". The two are indistinguishable
   * from the set alone, and getting it wrong refuses every permission the app
   * has: the sidebar renders empty and the user is redirected to their profile
   * page as though they were entitled to nothing.
   */
  planFeaturesResolved: boolean;
  /** The navigation and access manifest; empty (and refusing) until it lands. */
  navigationManifest: TenantAccessManifest;
  navigationManifestLoading: boolean;
  /** Set when every attempt to fetch it failed, so the shell can say so. */
  navigationManifestFailed: boolean;
  retryNavigationManifest: () => void;
  subscriptionActive: boolean | null;
  subscriptionReadOnlyMode: boolean;
  isAuthenticated: boolean;
  checkSession: () => Promise<void>;
  can: (feature: string, action?: string | string[]) => boolean;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [permissionsLoading, setPermissionsLoading] = useState(false);
  const [permissionSlugs, setPermissionSlugs] = useState<Set<string>>(
    readCachedPermissionSlugs,
  );
  const [planFeatureSlugs, setPlanFeatureSlugs] = useState<Set<string>>(
    readCachedPlanFeatureSlugs,
  );
  // A warm cache counts as resolved: it is what makes a reload render instantly,
  // and the profile response replaces it moments later either way.
  const [planFeaturesResolved, setPlanFeaturesResolved] = useState(
    () => planFeatureSlugs.size > 0,
  );
  const [navigationManifest, setNavigationManifest] =
    useState<TenantAccessManifest>(readCachedNavigationManifest);
  const [navigationManifestFailed, setNavigationManifestFailed] =
    useState(false);
  const [navigationManifestAttempt, setNavigationManifestAttempt] = useState(0);
  /**
   * Whether this session has been to the server for the manifest yet.
   *
   * The cache is a first-paint optimisation, not a source of truth. Treating it
   * as one meant a tab that cached a manifest before a deploy kept the old menu
   * for as long as it stayed open - and because `sessionStorage` survives a
   * reload, refreshing the page did not help either. The only cure was closing
   * the tab, which is not something a user would think to try.
   */
  const hasRevalidatedManifestRef = useRef(false);
  const [subscriptionActive, setSubscriptionActive] = useState<boolean | null>(
    null,
  );
  const [subscriptionReadOnlyMode, setSubscriptionReadOnlyMode] =
    useState(false);
  const [hasSessionHydrated, setHasSessionHydrated] = useState(false);
  const [sessionCheckedPath, setSessionCheckedPath] = useState<string | null>(
    null,
  );
  const latestSessionRequestId = useRef(0);
  const isSessionCheckInFlightRef = useRef(false);
  const hasBootstrappedSessionCheckRef = useRef(false);
  const rateLimitRetryCountRef = useRef(0);
  const rateLimitRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const router = useRouter();
  const pathname = usePathname();

  const checkSession = useCallback(
    async (pathForCheck?: string) => {
      const checkPath = pathForCheck ?? pathname;
      if (isPatientPortalSurface(checkPath)) {
        setIsLoading(false);
        setHasSessionHydrated(true);
        setSessionCheckedPath(checkPath);
        return;
      }

      if (isSessionCheckInFlightRef.current) {
        return;
      }

      isSessionCheckInFlightRef.current = true;
      const requestId = ++latestSessionRequestId.current;
      let deferFinalization = false;
      setIsLoading(true);
      if (pathForCheck) {
        setSessionCheckedPath(null);
      }

      try {
        const sessionUser = await authService.getProfile();
        if (requestId !== latestSessionRequestId.current) {
          return;
        }
        rateLimitRetryCountRef.current = 0;
        if (rateLimitRetryTimerRef.current) {
          clearTimeout(rateLimitRetryTimerRef.current);
          rateLimitRetryTimerRef.current = null;
        }
        setUser(sessionUser);
        setSubscriptionActive(
          typeof sessionUser.subscriptionActive === "boolean"
            ? sessionUser.subscriptionActive
            : null,
        );
        setSubscriptionReadOnlyMode(
          Boolean(sessionUser.subscriptionReadOnlyMode),
        );
        if (Array.isArray(sessionUser.planFeatureSlugs)) {
          const nextPlanFeatureSlugs = new Set(
            sessionUser.planFeatureSlugs
              .map((feature) =>
                typeof feature === "string" ? feature.trim() : "",
              )
              .filter(Boolean),
          );
          setPlanFeatureSlugs(nextPlanFeatureSlugs);
          writeCachedPlanFeatureSlugs(nextPlanFeatureSlugs);
          setPlanFeaturesResolved(true);
        } else {
          const emptyPlanFeatureSlugs = new Set<string>();
          setPlanFeatureSlugs(emptyPlanFeatureSlugs);
          writeCachedPlanFeatureSlugs(emptyPlanFeatureSlugs);
          // Resolved even when empty: the server has answered, and a tenant
          // whose plan really grants nothing must not be held on a loader.
          setPlanFeaturesResolved(true);
        }

        if (Array.isArray(sessionUser.permissionSlugs)) {
          const nextPermissionSlugs = new Set(
            sessionUser.permissionSlugs
              .map((permission) =>
                typeof permission === "string" ? permission.trim() : "",
              )
              .filter(Boolean),
          );
          setPermissionSlugs(nextPermissionSlugs);
          writeCachedPermissionSlugs(nextPermissionSlugs);
          setPermissionsLoading(false);
        } else if (!sessionUser.roleId) {
          const emptyPermissions = new Set<string>();
          setPermissionSlugs(emptyPermissions);
          writeCachedPermissionSlugs(emptyPermissions);
          setPermissionsLoading(false);
        } else {
          setPermissionsLoading(permissionSlugs.size === 0);
          try {
            const role = await rolesService.getRoleById(sessionUser.roleId);
            if (requestId !== latestSessionRequestId.current) {
              return;
            }
            const nextPermissionSlugs = new Set(
              new Set(role.permissions.map((permission) => permission.slug)),
            );
            setPermissionSlugs(nextPermissionSlugs);
            writeCachedPermissionSlugs(nextPermissionSlugs);
          } catch {
            if (requestId !== latestSessionRequestId.current) {
              return;
            }
            const emptyPermissions = new Set<string>();
            setPermissionSlugs(emptyPermissions);
            writeCachedPermissionSlugs(emptyPermissions);
          } finally {
            if (requestId === latestSessionRequestId.current) {
              setPermissionsLoading(false);
            }
          }
        }
      } catch (error) {
        if (requestId !== latestSessionRequestId.current) {
          return;
        }

        if (
          isRateLimitError(error) &&
          rateLimitRetryCountRef.current < MAX_RATE_LIMIT_RETRIES
        ) {
          rateLimitRetryCountRef.current += 1;
          const retryDelayMs = Math.min(
            8000,
            500 * 2 ** (rateLimitRetryCountRef.current - 1),
          );

          setPermissionsLoading(true);
          deferFinalization = true;

          if (rateLimitRetryTimerRef.current) {
            clearTimeout(rateLimitRetryTimerRef.current);
          }

          rateLimitRetryTimerRef.current = setTimeout(() => {
            if (requestId !== latestSessionRequestId.current) {
              return;
            }
            void checkSession(checkPath);
          }, retryDelayMs);

          return;
        }

        rateLimitRetryCountRef.current = 0;
        if (rateLimitRetryTimerRef.current) {
          clearTimeout(rateLimitRetryTimerRef.current);
          rateLimitRetryTimerRef.current = null;
        }
        setUser(null);
        setSubscriptionActive(null);
        setSubscriptionReadOnlyMode(false);
        const emptyPermissions = new Set<string>();
        const emptyPlanFeatureSlugs = new Set<string>();
        setPermissionSlugs(emptyPermissions);
        setPlanFeatureSlugs(emptyPlanFeatureSlugs);
        writeCachedPermissionSlugs(emptyPermissions);
        writeCachedPlanFeatureSlugs(emptyPlanFeatureSlugs);
        setPermissionsLoading(false);
        setPlanFeaturesResolved(false);
      } finally {
        if (requestId === latestSessionRequestId.current) {
          isSessionCheckInFlightRef.current = false;
        }

        if (
          requestId === latestSessionRequestId.current &&
          !deferFinalization
        ) {
          setIsLoading(false);
          setHasSessionHydrated(true);
          setSessionCheckedPath(checkPath);
        }
      }
    },
    [pathname, permissionSlugs.size],
  );

  /**
   * Fetch the navigation manifest once a tenant session exists.
   *
   * Separate from the session check rather than folded into it, for two
   * reasons. It is static per deployment, so a cache hit means no request at
   * all and the sidebar renders on the first paint. And a failure here must not
   * fail the session: the user stays signed in with an empty manifest, which
   * fails closed to their profile page rather than logging them out.
   *
   * Platform admins are skipped — the manifest describes the tenant dashboard,
   * and their app is built from `sidebar.json`.
   */
  useEffect(() => {
    if (!user || user.userType !== "TENANT") {
      return;
    }
    // Fetched once per session even when the cache was warm: the cached copy
    // renders the first paint, and the server's copy replaces it. Skipping the
    // request whenever anything was cached is what let a stale menu survive a
    // deploy indefinitely.
    if (navigationManifest.isLoaded && hasRevalidatedManifestRef.current) {
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const loadManifest = async () => {
      try {
        const manifest = await navigationService.getTenantManifest();
        if (cancelled) {
          return;
        }
        if (!isTenantNavigationManifest(manifest)) {
          throw new Error("navigation manifest failed validation");
        }
        hasRevalidatedManifestRef.current = true;
        setNavigationManifest(compileTenantNavigationManifest(manifest));
        writeCachedNavigationManifest(manifest);
        setNavigationManifestFailed(false);
      } catch {
        if (cancelled) {
          return;
        }
        // Retried rather than shrugged off. Without a manifest the shell has no
        // navigation and every route check refuses, so a single dropped request
        // on a cold session would strand the user — this is not a degraded
        // experience, it is no experience.
        const nextAttempt = navigationManifestAttempt + 1;
        if (nextAttempt < NAVIGATION_MANIFEST_RETRY_DELAYS.length) {
          retryTimer = setTimeout(
            () => setNavigationManifestAttempt(nextAttempt),
            NAVIGATION_MANIFEST_RETRY_DELAYS[nextAttempt],
          );
          return;
        }
        // Out of attempts. A session that never had a manifest has nothing to
        // render, so it is told; one that is only failing to *revalidate* still
        // holds the cached copy and carries on with it - a dropped request is no
        // reason to blank an app that is working.
        if (!navigationManifest.isLoaded) {
          setNavigationManifestFailed(true);
        }
      }
    };

    void loadManifest();

    return () => {
      cancelled = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
    };
  }, [user, navigationManifest.isLoaded, navigationManifestAttempt]);

  const retryNavigationManifest = useCallback(() => {
    setNavigationManifestFailed(false);
    setNavigationManifestAttempt(0);
    hasRevalidatedManifestRef.current = false;
  }, []);

  useEffect(() => {
    setClientSubscriptionReadOnlyMode(subscriptionReadOnlyMode);

    return () => {
      setClientSubscriptionReadOnlyMode(false);
    };
  }, [subscriptionReadOnlyMode]);

  useEffect(() => {
    return () => {
      if (rateLimitRetryTimerRef.current) {
        clearTimeout(rateLimitRetryTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isPatientPortalSurface(pathname)) {
      setIsLoading(false);
      setHasSessionHydrated(true);
      setSessionCheckedPath(pathname);
      return;
    }

    if (!hasSessionHydrated) {
      if (hasBootstrappedSessionCheckRef.current) {
        return;
      }

      hasBootstrappedSessionCheckRef.current = true;
      void checkSession(pathname);
      return;
    }

    const isPublicPath = isAuthPath(pathname);
    if (
      !isPublicPath &&
      !user &&
      !isLoading &&
      sessionCheckedPath !== pathname
    ) {
      void checkSession(pathname);
      return;
    }

    setSessionCheckedPath(pathname);
  }, [
    checkSession,
    hasSessionHydrated,
    isLoading,
    pathname,
    sessionCheckedPath,
    user,
  ]);

  useEffect(() => {
    if (isPatientPortalSurface(pathname)) {
      return;
    }

    if (sessionCheckedPath !== pathname) {
      return;
    }

    const isPublic = isAuthPath(pathname);

    if (!hasSessionHydrated || isLoading) {
      return;
    }

    // Public pages a signed-in user may still browse: a hospital's own site,
    // and the platform's marketing/directory pages on the root domain.
    const isTenantLandingPublicPath =
      (isTenantHost() && isTenantPublicClinicPath(pathname)) ||
      (!isTenantHost() &&
        isPlatformPublicPath(pathname.replace(/^\/admin(?=\/)/, ""))) ||
      isStaffSelfOnboardingPath(pathname);

    if (isPublic && user && !isTenantLandingPublicPath) {
      const redirectUrl = buildTenantAwareRedirect(
        user.requiresPaymentGate
          ? Routes.TenantPendingPayment
          : Routes.DashboardOverview,
        resolveTenantSlug(user),
      );
      navigateClient(redirectUrl, router.push);
      return;
    }

    if (!isPublic && !user) {
      router.push(Routes.Login);
    }
  }, [
    hasSessionHydrated,
    isLoading,
    pathname,
    router,
    sessionCheckedPath,
    user,
  ]);

  const logout = () => {
    const run = async () => {
      try {
        await authService.logout();
      } catch {
        // Ignore API failures and continue with local logout UX
      } finally {
        setUser(null);
        setSubscriptionActive(null);
        setSubscriptionReadOnlyMode(false);
        const emptyPermissions = new Set<string>();
        const emptyPlanFeatureSlugs = new Set<string>();
        setPermissionSlugs(emptyPermissions);
        setPlanFeatureSlugs(emptyPlanFeatureSlugs);
        writeCachedPermissionSlugs(emptyPermissions);
        writeCachedPlanFeatureSlugs(emptyPlanFeatureSlugs);
        setPermissionsLoading(false);
        setPlanFeaturesResolved(false);
        router.push(Routes.Login);
      }
    };
    void run();
  };

  // A signed-in call came back 401: the token outlived its day while the tab
  // stayed open. Sign out once, however many calls failed together, rather
  // than leaving every screen showing "Unauthorized".
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  const sessionEndingRef = useRef(false);
  useEffect(() => {
    if (!user) {
      sessionEndingRef.current = false;
      return;
    }
    const handleSessionExpired = () => {
      if (sessionEndingRef.current) return;
      sessionEndingRef.current = true;
      toast.error(SESSION_EXPIRED_MESSAGE, { id: SESSION_EXPIRED_EVENT });
      logoutRef.current();
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () =>
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, [user]);

  const can = useCallback(
    (feature: string, action: string | string[] = "read"): boolean => {
      const requiredActions = Array.isArray(action) ? action : [action];
      for (const requiredAction of requiredActions) {
        const featureAction = `${feature}:${requiredAction}`;
        for (const slug of permissionSlugs) {
          if (slug === featureAction || slug.endsWith(`:${featureAction}`)) {
            return hasTenantPermissionAndFeature(
              navigationManifest,
              permissionSlugs,
              slug,
              planFeatureSlugs,
            );
          }
        }
      }
      return false;
    },
    [navigationManifest, permissionSlugs, planFeatureSlugs],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        permissionsLoading,
        permissionSlugs,
        planFeatureSlugs,
        planFeaturesResolved,
        navigationManifest,
        navigationManifestLoading:
          !navigationManifest.isLoaded && !navigationManifestFailed,
        navigationManifestFailed,
        retryNavigationManifest,
        subscriptionActive,
        subscriptionReadOnlyMode,
        isAuthenticated: !!user,
        checkSession,
        can,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
