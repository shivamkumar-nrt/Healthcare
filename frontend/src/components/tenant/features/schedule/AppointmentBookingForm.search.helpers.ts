export function normalizeRemotePatientSearchQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

interface ShouldRequestRemotePatientSearchInput {
  showResults: boolean;
  normalizedQuery: string;
  lastRequestedQuery: string | null;
}

export function shouldRequestRemotePatientSearch({
  showResults,
  normalizedQuery,
  lastRequestedQuery,
}: ShouldRequestRemotePatientSearchInput): boolean {
  if (!showResults || normalizedQuery.length < 2) {
    return false;
  }

  return normalizedQuery !== lastRequestedQuery;
}
