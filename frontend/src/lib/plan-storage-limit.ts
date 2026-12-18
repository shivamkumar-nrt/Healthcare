// Storage on a plan is an explicit choice: either the admin ticks "Unlimited
// storage" (sent to the server as -1) or types a positive number of GB.
// An empty field used to mean unlimited silently, which left every clinic with
// unlimited storage by default — so empty is now an error, not a default.

export const UNLIMITED_STORAGE_GB = -1;

export const STORAGE_LIMIT_REQUIRED_MESSAGE =
  "Enter a storage limit of 1 GB or more, or tick Unlimited storage.";

export type StorageLimitResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

export function resolveStorageLimit(
  unlimited: boolean,
  input: string,
): StorageLimitResult {
  if (unlimited) {
    return { ok: true, value: UNLIMITED_STORAGE_GB };
  }
  const trimmed = input.trim();
  if (trimmed === "") {
    return { ok: false, error: STORAGE_LIMIT_REQUIRED_MESSAGE };
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return { ok: false, error: STORAGE_LIMIT_REQUIRED_MESSAGE };
  }
  return { ok: true, value: parsed };
}

/** Splits a saved plan's storage limit into the form's switch + number. */
export function toStorageLimitFormState(value: number | null | undefined): {
  storageUnlimited: boolean;
  storageLimitGb: string;
} {
  if (value === null || value === undefined) {
    return { storageUnlimited: false, storageLimitGb: "" };
  }
  if (value < 0) {
    return { storageUnlimited: true, storageLimitGb: "" };
  }
  return { storageUnlimited: false, storageLimitGb: String(value) };
}
