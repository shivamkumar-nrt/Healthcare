const LOGIN_CREDENTIAL_QUERY_KEYS = [
  "email",
  "password",
  "pass",
  "username",
  "remember",
  "rememberDevice",
] as const;

export function stripLoginCredentialQueryParams(inputUrl: URL): {
  changed: boolean;
  url: URL;
} {
  const url = new URL(inputUrl.toString());
  let changed = false;

  for (const key of LOGIN_CREDENTIAL_QUERY_KEYS) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }

  return { changed, url };
}
