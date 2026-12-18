"use client";

import { useCallback, useEffect, useState } from "react";
import {
  bloodBankReportsService,
  type BloodBankReportCatalogEntry,
} from "@/services/blood-bank-reports.service";
import {
  parseRecentReports,
  pushRecentReport,
} from "./reports.helpers";

export function useBloodBankReportCatalog() {
  const [entries, setEntries] = useState<BloodBankReportCatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEntries(await bloodBankReportsService.catalog());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { entries, loading, error, reload: load };
}

const RECENT_KEY = "blood-bank:recent-reports";

export function readRecentReportKeys(): string[] {
  try {
    return parseRecentReports(window.sessionStorage.getItem(RECENT_KEY));
  } catch {
    return [];
  }
}

export function rememberReportKey(key: string): void {
  try {
    window.sessionStorage.setItem(
      RECENT_KEY,
      JSON.stringify(pushRecentReport(readRecentReportKeys(), key)),
    );
  } catch {
    // Storage can be blocked; the recent list is only a convenience.
  }
}
