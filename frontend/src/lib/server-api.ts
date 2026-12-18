import { cookies, headers } from "next/headers";
import { getAuthCookieLookupNames } from "./auth-cookie";
import { shouldApplyNoStoreCache } from "./cache-policy.js";

function getSubdomain(host: string): string {
  const hostname = host.split(":")[0];
  const rootDomains = [
    "localhost",
    process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost",
    "klinivate.com",
  ];

  if (rootDomains.includes(hostname)) {
    return "admin";
  }

  return hostname.split(".")[0] || "admin";
}

type ServerFetchOptions = RequestInit & {
  next?: {
    revalidate?: number | false;
    tags?: string[];
  };
};

export async function serverFetch(
  endpoint: string,
  options: ServerFetchOptions = {},
) {
  const headersList = await headers();
  const cookieStore = await cookies();
  const host = headersList.get("host") || "localhost:3000";
  const subdomain = getSubdomain(host);
  const authToken = getAuthCookieLookupNames(subdomain)
    .map((cookieName) => cookieStore.get(cookieName)?.value)
    .find(Boolean);
  const requestId = headersList.get("x-request-id") ?? crypto.randomUUID();

  const normalizedPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const apiPath = normalizedPath.startsWith("/api/")
    ? normalizedPath
    : `/api/v1${normalizedPath}`;
  const backendBaseUrl = process.env.BACKEND_INTERNAL_URL || "http://localhost:3010";

  const reqHeaders = new Headers(options.headers || {});
  reqHeaders.set("x-tenant-subdomain", subdomain);
  reqHeaders.set("x-request-id", requestId);
  reqHeaders.set("host", host);
  if (authToken) {
    reqHeaders.set("authorization", `Bearer ${authToken}`);
  }

  const shouldApplyNoStore = shouldApplyNoStoreCache(normalizedPath, options);

  return fetch(`${backendBaseUrl}${apiPath}`, {
    ...options,
    ...(shouldApplyNoStore ? { cache: "no-store" } : {}),
    headers: reqHeaders,
  });
}
