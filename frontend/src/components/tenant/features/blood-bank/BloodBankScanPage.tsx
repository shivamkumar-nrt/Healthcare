"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { Loader2, ScanLine } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { bloodBankInventoryService } from "@/services/blood-bank-inventory.service";
import {
  bloodBankQrService,
  type BloodBankScanResult,
} from "@/services/blood-bank-qr.service";
import {
  BloodBankEmptyState,
  BloodBankErrorBanner,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { BloodBankScanCamera } from "./BloodBankScanCamera";
import { BloodBankScanResultView } from "./BloodBankScanResult";
import { formatDateTime } from "./blood-bank.helpers";
import { INVENTORY_PERMISSIONS } from "./inventory.helpers";
import {
  addRecentScan,
  extractScanToken,
  isScanNotFoundMessage,
  parseRecentScans,
  RECENT_SCANS_STORAGE_KEY,
  type RecentScan,
} from "./scan.helpers";

type ScanState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "found"; result: BloodBankScanResult }
  | { phase: "not-found" }
  | { phase: "error"; message: string };

const RECENT_CHANGED_EVENT = "bb-recent-scans-changed";

function readRecentRaw(): string | null {
  try {
    return window.sessionStorage.getItem(RECENT_SCANS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeRecent(list: RecentScan[]) {
  try {
    window.sessionStorage.setItem(RECENT_SCANS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Recent scans are a convenience; a blocked store must not break scanning.
  }
  window.dispatchEvent(new Event(RECENT_CHANGED_EVENT));
}

function subscribeRecent(onChange: () => void) {
  window.addEventListener(RECENT_CHANGED_EVENT, onChange);
  return () => window.removeEventListener(RECENT_CHANGED_EVENT, onChange);
}

function initialStateFor(token: string | undefined): ScanState {
  if (!token) return { phase: "idle" };
  return extractScanToken(token) ? { phase: "loading" } : { phase: "not-found" };
}

export function BloodBankScanPage({ initialToken }: { initialToken?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const canScan = can(INVENTORY_PERMISSIONS.qrRead);
  const canReadSettings = can(INVENTORY_PERMISSIONS.settingsRead);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [state, setState] = useState<ScanState>(() => initialStateFor(initialToken));
  const recentRaw = useSyncExternalStore(subscribeRecent, readRecentRaw, () => null);
  const recent = useMemo(() => parseRecentScans(recentRaw), [recentRaw]);
  const [nearExpiryHours, setNearExpiryHours] = useState<number | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!canReadSettings) return;
    bloodBankInventoryService
      .getNearExpiryHours()
      .then(setNearExpiryHours)
      .catch(() => {
        // Only drives the orange tone on the expiry line.
      });
  }, [canReadSettings]);

  const fetchScan = useCallback(async (token: string) => {
    const current = ++requestId.current;
    try {
      const result = await bloodBankQrService.scan(token);
      if (current !== requestId.current) return;
      setState({ phase: "found", result });
      writeRecent(
        addRecentScan(parseRecentScans(readRecentRaw()), {
          kind: result.kind,
          unitNumber: result.traceability.unit.unitNumber,
          componentNumber: result.componentNumber,
          unitId: result.unitId,
          componentId: result.componentId,
          scannedAt: new Date().toISOString(),
        }),
      );
    } catch (caught) {
      if (current !== requestId.current) return;
      const message = caught instanceof Error ? caught.message : "Scan failed";
      setState(
        isScanNotFoundMessage(message)
          ? { phase: "not-found" }
          : { phase: "error", message },
      );
    }
  }, []);

  const lookup = useCallback(
    (token: string) => {
      setState({ phase: "loading" });
      return fetchScan(token);
    },
    [fetchScan],
  );

  useEffect(() => {
    const token = canScan ? extractScanToken(initialToken) : null;
    if (!token) return;
    // Deferred so the lookup never sets state in the effect's own synchronous pass.
    const timer = window.setTimeout(() => void fetchScan(token), 0);
    return () => window.clearTimeout(timer);
  }, [initialToken, canScan, fetchScan]);

  const submitValue = useCallback(
    (raw: string) => {
      const token = extractScanToken(raw);
      if (!token) {
        setInputError("That is not a valid QR code or scan link.");
        return;
      }
      setInputError(null);
      setValue("");
      void lookup(token);
      inputRef.current?.focus();
    },
    [lookup],
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submitValue(value);
  };

  // Keyboard-wedge scanners type fast and end with Enter, which submits the form.
  useEffect(() => {
    if (canScan) inputRef.current?.focus();
  }, [canScan]);

  return (
    <>
      <PageHeader
        title="Scan QR"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Scan" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className="px-4 pt-4 pb-6 space-y-4">
        {!canScan ? (
          <BloodBankErrorBanner message="You do not have access to QR scanning." />
        ) : (
          <>
            <Card className="p-4 space-y-3">
              <form onSubmit={onSubmit} className="space-y-2" noValidate>
                <label htmlFor="scan-token" className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  Scan or paste a code
                </label>
                <div className="flex gap-2">
                  <Input
                    id="scan-token"
                    ref={inputRef}
                    value={value}
                    onChange={(event) => {
                      setValue(event.target.value);
                      if (inputError) setInputError(null);
                    }}
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Scan a label, or paste the code or link"
                    aria-invalid={Boolean(inputError)}
                    className="h-10 text-sm"
                  />
                  <Button type="submit" disabled={state.phase === "loading" || !value.trim()}>
                    {state.phase === "loading" ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <ScanLine className="mr-2 h-4 w-4" />
                    )}
                    Look up
                  </Button>
                </div>
                {inputError ? <p className="text-xs text-red-600">{inputError}</p> : null}
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Looking up a code is read-only and never changes a status.
                </p>
              </form>
              <BloodBankScanCamera onValue={submitValue} />
            </Card>

            {state.phase === "not-found" ? (
              <Card>
                <BloodBankEmptyState
                  title="Not found for your organisation"
                  description="This code is not recognised here. Check the label and try again."
                />
              </Card>
            ) : null}
            {state.phase === "error" ? <BloodBankErrorBanner message={state.message} /> : null}
            {state.phase === "found" ? (
              <BloodBankScanResultView result={state.result} nearExpiryHours={nearExpiryHours} />
            ) : null}
            {state.phase === "idle" && recent.length === 0 ? (
              <Card>
                <BloodBankEmptyState
                  title="Ready to scan"
                  description="Point a handheld scanner at a unit or component label."
                />
              </Card>
            ) : null}

            {recent.length > 0 ? (
              <Card className="p-4 space-y-2">
                <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  Recent scans
                </h3>
                <ul className="divide-y divide-gray-100 dark:divide-zinc-900">
                  {recent.map((entry) => (
                    <li
                      key={`${entry.kind}:${entry.componentNumber ?? entry.unitNumber}`}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <button
                        className="text-left text-sm text-gray-900 hover:underline dark:text-white"
                        style={{ fontWeight: 600 }}
                        onClick={() =>
                          navigateTo(
                            entry.kind === "COMPONENT" && entry.componentId
                              ? `/blood-bank/inventory/${entry.componentId}`
                              : `/blood-bank/inventory/units/${entry.unitId}`,
                          )
                        }
                      >
                        {entry.componentNumber ?? entry.unitNumber}
                      </button>
                      <span className="flex items-center gap-2">
                        <BloodBankStatusBadge
                          status={entry.kind}
                          label={entry.kind === "COMPONENT" ? "Component" : "Unit"}
                          tone="neutral"
                        />
                        <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                          {formatDateTime(entry.scannedAt)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
