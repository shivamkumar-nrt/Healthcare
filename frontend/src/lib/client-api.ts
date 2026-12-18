import type { ApiResponse } from "@/types/api";
import type { PaginatedData } from "@/types/api";
import { shouldApplyNoStoreCache } from "./cache-policy.js";
import {
  ACTIVE_BRANCH_HEADER,
  readActiveBranchId,
} from "@/lib/active-branch";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const READ_ONLY_WRITE_ALLOWLIST = [
  /^\/auth\/logout(?:[/?#]|$)/,
  /^\/billing\/subscription(?:[/?#]|$)/,
  /^\/onboarding\/payment\/session(?:[/?#]|$)/,
] as const;
let subscriptionReadOnlyMode = false;

export function setClientSubscriptionReadOnlyMode(enabled: boolean) {
  subscriptionReadOnlyMode = enabled;
}

function normalizeApiPath(endpoint: string): string {
  const withSlash = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  return withSlash.startsWith("/api/v1")
    ? withSlash.slice("/api/v1".length) || "/"
    : withSlash;
}

/**
 * Every browser-side call goes to the same place.
 *
 * This used to read the first path segment and, when it did not recognise it,
 * treat it as a branch and prepend it — a guess maintained against three copies
 * of an allowlist of module names. A branch is carried on a header now, so the
 * URL is simply the URL.
 */
export function buildClientApiUrl(endpoint: string): string {
  return `/api/v1${normalizeApiPath(endpoint)}`;
}

function assertSubscriptionWriteAllowed(
  endpoint: string,
  options: RequestInit,
) {
  const method = (options.method ?? "GET").toUpperCase();
  if (!subscriptionReadOnlyMode || !MUTATING_METHODS.has(method)) {
    return;
  }

  const path = normalizeApiPath(endpoint);
  if (READ_ONLY_WRITE_ALLOWLIST.some((pattern) => pattern.test(path))) {
    return;
  }

  const message = "Subscription paused. Renew to make changes.";
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("subscription-read-only-blocked", {
        detail: { message },
      }),
    );
  }
  throw new Error(message);
}


/**
 * Puts the selected branch on the request, unless the caller set it explicitly.
 *
 * One place, so that switching branch narrows every screen rather than the
 * handful of components that happen to read `activeBranch` themselves.
 */
function withActiveBranchHeader(headers: Headers): Headers {
  if (headers.has(ACTIVE_BRANCH_HEADER)) {
    return headers;
  }

  const activeBranchId = readActiveBranchId();
  if (activeBranchId) {
    headers.set(ACTIVE_BRANCH_HEADER, activeBranchId);
  }

  return headers;
}

const RAW_THROTTLE_TEXT = /throttlerexception|too many requests/i;

export const SESSION_EXPIRED_MESSAGE =
  "Your session has expired. Please sign in again.";

/** Fired on `window` when a signed-in call comes back 401. */
export const SESSION_EXPIRED_EVENT = "auth-session-expired";

/**
 * Whether a response means the signed-in session is over (04-11-2026).
 *
 * The access token lasts a day; a tab left open past that kept polling and
 * showed passport's bare "Unauthorized" on every screen. The sign-in calls are
 * left out: a wrong password or OTP is a 401 too, and must stay on the form.
 */
export function isSessionEndedResponse(status: number, path: string): boolean {
  return (
    status === 401 &&
    !path.startsWith("/auth/") &&
    !path.startsWith("/patient-auth/")
  );
}

function notifySessionEnded(status: number, path: string) {
  if (typeof window !== "undefined" && isSessionEndedResponse(status, path)) {
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
  }
}

/**
 * The message to show for a failed call.
 *
 * A rate limit used to reach the screen as the throttler's own words,
 * "ThrottlerException: Too Many Requests". The backend now words it itself;
 * this is the fallback for a 429 that arrives without that (an older backend,
 * or one answered by something in front of it).
 */
export function describeApiError(
  status: number,
  body: { message?: unknown; error?: unknown } | null | undefined,
  retryAfter?: string | null,
): string {
  const raw = body?.message || body?.error;
  const message = raw ? String(raw) : "";

  if (status === 401 && (!message || message === "Unauthorized")) {
    return SESSION_EXPIRED_MESSAGE;
  }

  if (status === 429 && (!message || RAW_THROTTLE_TEXT.test(message))) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      const wait =
        seconds < 60
          ? `${Math.ceil(seconds)} second${Math.ceil(seconds) === 1 ? "" : "s"}`
          : `${Math.ceil(seconds / 60)} minute${Math.ceil(seconds / 60) === 1 ? "" : "s"}`;
      return `Too many attempts. Please wait ${wait} and try again.`;
    }
    return "Too many attempts. Please wait a few minutes and try again.";
  }

  return message || "An error occurred";
}

export async function clientApi<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  assertSubscriptionWriteAllowed(endpoint, options);

  const headers = new Headers(options.headers || {});
  const shouldSetJsonContentType =
    typeof options.body === "string" && !headers.has("Content-Type");
  if (shouldSetJsonContentType) {
    headers.set("Content-Type", "application/json");
  }

  const path = normalizeApiPath(endpoint);
  const shouldApplyNoStore = shouldApplyNoStoreCache(path, options);

  const response = await fetch(buildClientApiUrl(path), {
    ...options,
    ...(shouldApplyNoStore ? { cache: "no-store" } : {}),
    headers: withActiveBranchHeader(headers),
  });

  if (!response.ok) {
    notifySessionEnded(response.status, path);
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      describeApiError(
        response.status,
        errorData,
        response.headers.get("retry-after"),
      ),
    );
  }

  const json = (await response.json()) as ApiResponse<T>;
  return json.data;
}

export async function clientPaginatedApi<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<PaginatedData<T>> {
  assertSubscriptionWriteAllowed(endpoint, options);

  const headers = new Headers(options.headers || {});
  const shouldSetJsonContentType =
    typeof options.body === "string" && !headers.has("Content-Type");
  if (shouldSetJsonContentType) {
    headers.set("Content-Type", "application/json");
  }

  const path = normalizeApiPath(endpoint);
  const shouldApplyNoStore = shouldApplyNoStoreCache(path, options);

  const response = await fetch(buildClientApiUrl(path), {
    ...options,
    ...(shouldApplyNoStore ? { cache: "no-store" } : {}),
    headers: withActiveBranchHeader(headers),
  });

  if (!response.ok) {
    notifySessionEnded(response.status, path);
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      describeApiError(
        response.status,
        errorData,
        response.headers.get("retry-after"),
      ),
    );
  }

  const json = (await response.json()) as ApiResponse<T[]> & {
    meta: PaginatedData<T>["meta"];
    links: PaginatedData<T>["links"];
  };

  return {
    data: json.data,
    meta: json.meta,
    links: json.links,
  };
}
