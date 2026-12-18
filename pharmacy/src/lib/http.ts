/**
 * Browser-side HTTP layer.
 *
 * Two rules hold everywhere in this app:
 *   - every URL is relative, so the request goes through this app's proxy and
 *     picks up the session and tenant there;
 *   - every response is the backend's envelope, so unwrapping happens once,
 *     here, instead of in forty screens.
 */

import { withBasePath } from './basePath';

export interface ApiEnvelope<T> {
  statusCode: number;
  message: string;
  data: T;
  error?: string | null;
}

export interface PaginationMeta {
  itemsPerPage: number;
  totalItems: number;
  currentPage: number;
  totalPages: number;
  sortBy?: unknown;
  search?: string;
  filter?: Record<string, unknown>;
}

export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
  links?: Record<string, string>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly details: unknown;

  constructor(message: string, status: number, code: string | null, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** The session is gone - the caller should send the user back to sign in. */
  get isUnauthenticated(): boolean {
    return this.status === 401;
  }

  /** Signed in, but this role may not do this. Screens soften these. */
  get isForbidden(): boolean {
    return this.status === 403;
  }
}

const API_PREFIX = '/api/v1';

function normalizePath(endpoint: string): string {
  const withSlash = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return withSlash.startsWith(API_PREFIX) ? withSlash.slice(API_PREFIX.length) || '/' : withSlash;
}

export function buildApiUrl(endpoint: string): string {
  // Under the base path, so the request reaches this app's proxy and not the
  // EMR's, which serves `/api/v1` at the root of the same host.
  return withBasePath(`${API_PREFIX}${normalizePath(endpoint)}`);
}

export type QueryValue = string | number | boolean | null | undefined | Array<string | number>;

/** Drops empty values so a blank filter box does not become `?search=`. */
export function toQueryString(params: Record<string, QueryValue> = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item === undefined || item === null || item === '') continue;
        search.append(key, String(item));
      }
      continue;
    }
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

let onUnauthenticated: (() => void) | null = null;

/**
 * Registered once by the session provider. A 401 anywhere in the app has to
 * end in the same place - the login screen - or the counter is left clicking
 * buttons that quietly do nothing.
 */
export function setUnauthenticatedHandler(handler: (() => void) | null): void {
  onUnauthenticated = handler;
}

async function readBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    const text = await response.text().catch(() => '');
    return text ? { message: text } : null;
  }
  return response.json().catch(() => null);
}

function messageFrom(body: unknown, fallback: string): string {
  const record = (body ?? {}) as Record<string, unknown>;
  const raw = record.message ?? record.error;
  if (Array.isArray(raw)) {
    return raw.filter((item) => typeof item === 'string').join(', ') || fallback;
  }
  return typeof raw === 'string' && raw.trim() ? raw : fallback;
}

export const NETWORK_UNREACHABLE_MESSAGE = 'Network unreachable. Check the connection and retry.';
export const BACKEND_UNREACHABLE_MESSAGE = 'Pharmacy backend is unreachable. Please try again.';
export const SERVER_ERROR_MESSAGE = 'Something went wrong on the server. Please try again.';

/** The backend's catch-all text for an unhandled error - says nothing useful. */
const GENERIC_SERVER_MESSAGES = new Set(['internal server error', 'request failed']);

function isEnvelope(body: unknown): body is { statusCode: unknown; message: unknown } {
  return (
    typeof body === 'object' &&
    body !== null &&
    'statusCode' in body &&
    'message' in body
  );
}

/**
 * What the operator is told when a request fails.
 *
 * Three different things go wrong and each needs its own words, or a bug in
 * one report reads as "the server is down" and the counter stops billing:
 *   - the backend could not be reached at all (this app's proxy says so with
 *     `BACKEND_UNAVAILABLE`, or a gateway in front of it answers 502/503/504
 *     with its own page instead of our envelope) - "unreachable";
 *   - the backend answered with a 5xx - "something went wrong", unless the
 *     envelope carries a deliberate message (an `HttpException` the service
 *     threw, e.g. "Payment gateway is not configured"), which is kept;
 *   - anything else (4xx) - the envelope's message, as before.
 * A gateway's HTML error page is never shown as text.
 */
export function failureMessage(status: number, body: unknown, fallback: string): string {
  const record = (body ?? {}) as Record<string, unknown>;
  if (record.error === 'BACKEND_UNAVAILABLE') return BACKEND_UNREACHABLE_MESSAGE;
  if (status < 500) return messageFrom(body, fallback);

  if (!isEnvelope(body)) {
    return status === 502 || status === 503 || status === 504
      ? BACKEND_UNREACHABLE_MESSAGE
      : SERVER_ERROR_MESSAGE;
  }
  const message = messageFrom(body, '').trim();
  const looksSafe =
    message.length > 0 &&
    message.length <= 300 &&
    !message.includes('<') &&
    !GENERIC_SERVER_MESSAGES.has(message.toLowerCase());
  return looksSafe ? message : SERVER_ERROR_MESSAGE;
}

/**
 * The clinic branch the app is working in, sent on every call as
 * `x-active-branch-id` - the header the EMR sends, read by the same backend
 * rule: it narrows what a list returns and can never widen it.
 *
 * Held here rather than read from storage per request, so a branch changed in
 * another tab cannot make this tab's requests disagree with what its screen
 * says it is showing. The session store sets it.
 */
let activeBranchHeaderValue: string | null = null;

export function setActiveBranchHeader(branchId: string | null): void {
  activeBranchHeaderValue = branchId;
}

function withActiveBranch(headers: Headers): Headers {
  if (activeBranchHeaderValue && !headers.has('x-active-branch-id')) {
    headers.set('x-active-branch-id', activeBranchHeaderValue);
  }
  return headers;
}

async function request(endpoint: string, options: RequestInit = {}): Promise<unknown> {
  const headers = withActiveBranch(new Headers(options.headers ?? {}));
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl(endpoint), {
      ...options,
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(NETWORK_UNREACHABLE_MESSAGE, 0, 'NETWORK');
  }

  const body = await readBody(response);

  if (!response.ok) {
    const record = (body ?? {}) as Record<string, unknown>;
    const error = new ApiError(
      failureMessage(response.status, body, `Request failed (${response.status})`),
      response.status,
      typeof record.error === 'string' ? record.error : null,
      body,
    );
    if (error.isUnauthenticated) {
      onUnauthenticated?.();
    }
    throw error;
  }

  return body;
}

/** Unwraps `{ statusCode, message, data }` and hands back `data`. */
export async function apiGet<T>(endpoint: string): Promise<T> {
  const body = (await request(endpoint, { method: 'GET' })) as ApiEnvelope<T> | null;
  return (body?.data ?? null) as T;
}

export async function apiPost<T>(endpoint: string, payload?: unknown): Promise<T> {
  const body = (await request(endpoint, {
    method: 'POST',
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })) as ApiEnvelope<T> | null;
  return (body?.data ?? null) as T;
}

/**
 * A multipart POST (a file and its fields). The browser sets the boundary, so
 * no Content-Type is given; the active branch header goes as on every call.
 */
export async function apiPostForm<T>(endpoint: string, form: FormData): Promise<T> {
  const body = (await request(endpoint, { method: 'POST', body: form })) as ApiEnvelope<T> | null;
  return (body?.data ?? null) as T;
}

export async function apiPut<T>(endpoint: string, payload?: unknown): Promise<T> {
  const body = (await request(endpoint, {
    method: 'PUT',
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })) as ApiEnvelope<T> | null;
  return (body?.data ?? null) as T;
}

export async function apiPatch<T>(endpoint: string, payload?: unknown): Promise<T> {
  const body = (await request(endpoint, {
    method: 'PATCH',
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })) as ApiEnvelope<T> | null;
  return (body?.data ?? null) as T;
}

export async function apiDelete<T>(endpoint: string): Promise<T> {
  const body = (await request(endpoint, { method: 'DELETE' })) as ApiEnvelope<T> | null;
  return (body?.data ?? null) as T;
}

/**
 * Paginated reads keep `meta` alongside the rows - a table that only gets the
 * current page has no way to say "showing 50 of 1,240" without it.
 */
export async function apiGetPaginated<T>(endpoint: string): Promise<Paginated<T>> {
  const body = (await request(endpoint, { method: 'GET' })) as
    | (ApiEnvelope<T[]> & { meta?: PaginationMeta; links?: Record<string, string> })
    | null;

  const rows = Array.isArray(body?.data) ? (body?.data as T[]) : [];
  return {
    data: rows,
    meta:
      body?.meta ??
      ({
        itemsPerPage: rows.length,
        totalItems: rows.length,
        currentPage: 1,
        totalPages: 1,
      } as PaginationMeta),
    links: body?.links,
  };
}

/**
 * A read whose failure should not blank the screen.
 *
 * Used for the secondary panels a dashboard is made of: one report the role
 * may not see should cost that panel, not the page. Genuine session loss is
 * rethrown, because that one does have to interrupt.
 */
export async function apiGetSafe<T>(endpoint: string, fallback: T): Promise<T> {
  try {
    return await apiGet<T>(endpoint);
  } catch (error) {
    if (error instanceof ApiError && error.isUnauthenticated) throw error;
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[pharmacy-api] ${endpoint} failed:`, (error as Error).message);
    }
    return fallback;
  }
}

export async function apiGetPaginatedSafe<T>(endpoint: string): Promise<Paginated<T>> {
  try {
    return await apiGetPaginated<T>(endpoint);
  } catch (error) {
    if (error instanceof ApiError && error.isUnauthenticated) throw error;
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[pharmacy-api] ${endpoint} failed:`, (error as Error).message);
    }
    return {
      data: [],
      meta: { itemsPerPage: 0, totalItems: 0, currentPage: 1, totalPages: 1 },
    };
  }
}

export interface AllPages<T> {
  rows: T[];
  /** What the server says exists, which can exceed `rows` if a page failed. */
  totalItems: number;
  /** False when some rows were not fetched (a failed page, or the page cap). */
  isComplete: boolean;
}

/**
 * Every page of a paginated list, for screens that show the whole set.
 *
 * A single `limit=50` request quietly shows the first fifty and calls that
 * "the queue" - and the API caps a page at 100, so asking for 200 does not
 * help either (it is clamped, not refused). Page one says how many pages there
 * are; the rest are fetched together.
 */
export async function apiGetAllPagesSafe<T>(
  endpointForPage: (page: number) => string,
  maxPages = 50,
): Promise<AllPages<T>> {
  const first = await apiGetPaginatedSafe<T>(endpointForPage(1));
  const totalPages = Math.max(1, Math.trunc(Number(first.meta.totalPages) || 1));
  const lastPage = Math.min(totalPages, maxPages);
  const rest =
    lastPage > 1
      ? await Promise.all(
          Array.from({ length: lastPage - 1 }, (_, index) =>
            apiGetPaginatedSafe<T>(endpointForPage(index + 2)),
          ),
        )
      : [];
  const rows = [...first.data, ...rest.flatMap((page) => page.data)];
  const totalItems = Math.max(rows.length, Math.trunc(Number(first.meta.totalItems) || 0));
  return { rows, totalItems, isComplete: rows.length >= totalItems };
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface Base64File {
  fileName: string;
  contentType: string;
  base64: string;
}

/**
 * Saves an export the backend returns inside the envelope as base64.
 *
 * Most pharmacy exports come back this way rather than as a stream, because
 * they are generated inside a normal service call. The distinction matters to
 * the caller, so it gets its own function instead of being guessed at.
 */
export async function apiDownloadBase64(
  endpoint: string,
  fallbackFilename: string,
): Promise<string> {
  const file = await apiGet<Base64File | null>(endpoint);
  if (!file?.base64) {
    throw new ApiError('Export returned no content.', 500, 'EMPTY_EXPORT');
  }

  const binary = atob(file.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  const filename = file.fileName || fallbackFilename;
  saveBlob(new Blob([bytes], { type: file.contentType || 'application/octet-stream' }), filename);
  return filename;
}

/** Downloads a file the backend streams (PDF invoices, challans). */
export async function apiDownload(endpoint: string, filename: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl(endpoint), {
      method: 'GET',
      headers: withActiveBranch(new Headers()),
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(NETWORK_UNREACHABLE_MESSAGE, 0, 'NETWORK');
  }

  if (!response.ok) {
    const body = await readBody(response);
    const error = new ApiError(
      failureMessage(response.status, body, `Download failed (${response.status})`),
      response.status,
      null,
      body,
    );
    if (error.isUnauthenticated) onUnauthenticated?.();
    throw error;
  }

  saveBlob(await response.blob(), filename);
}
