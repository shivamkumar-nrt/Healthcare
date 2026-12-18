"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, OctagonAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  bloodBankTestingService,
  type BloodBankTest,
  type BloodBankTestUnit,
} from "@/services/blood-bank-testing.service";
import {
  BloodBankErrorBanner,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import { computeTestProgress, type RequiredTestState } from "./testing.helpers";
import { BloodBankTestingResultForm } from "./BloodBankTestingResultForm";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";

const STATE_LABEL: Record<RequiredTestState, string> = {
  MISSING: "Not recorded",
  PENDING: "Pending",
  UNVERIFIED: "Recorded · awaiting verification",
  VERIFIED: "Verified",
  ADVERSE: "Adverse result",
};

const TESTABLE = new Set(["COLLECTED", "TESTING", "QUARANTINE"]);

interface Props {
  unitId: string | null;
  onClose: () => void;
  /** Called after any change so the lists behind the sheet can refresh. */
  onChanged: () => void;
}

export function BloodBankTestingUnitSheet({ unitId, onClose, onChanged }: Props) {
  const can = useBloodBankCan();
  const [unit, setUnit] = useState<BloodBankTestUnit | null>(null);
  const [tests, setTests] = useState<BloodBankTest[]>([]);
  const [required, setRequired] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preset, setPreset] = useState<string | undefined>();
  const [cancelTarget, setCancelTarget] = useState<BloodBankTest | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);

  const load = useCallback(async () => {
    if (!unitId) return;
    setLoading(true);
    setError(null);
    try {
      const [unitData, testData, settings, types] = await Promise.all([
        bloodBankTestingService.getUnit(unitId),
        bloodBankTestingService.listTestsForUnit(unitId),
        bloodBankTestingService.getSettings(),
        bloodBankTestingService.listTestTypes().catch(() => null),
      ]);
      setUnit(unitData);
      setTests(testData.data);
      setRequired(settings.requiredUnitTestTypes);
      if (types) {
        setNames(Object.fromEntries(types.data.map((type) => [type.code, type.name])));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load unit");
    } finally {
      setLoading(false);
    }
  }, [unitId]);

  useEffect(() => {
    setUnit(null);
    setTests([]);
    setActionError(null);
    setPreset(undefined);
    void load();
  }, [load]);

  const progress = useMemo(
    () =>
      computeTestProgress(
        tests.map((test) => ({ ...test, verifiedAt: test.verifiedAt ?? null })),
        required,
      ),
    [tests, required],
  );
  const label = (code: string) => names[code] ?? code;

  const changed = async () => {
    await load();
    onChanged();
  };

  const verify = async (test: BloodBankTest) => {
    setBusyId(test.id);
    setActionError(null);
    try {
      await bloodBankTestingService.verify(test.id);
      toast.success("Test result verified");
      await changed();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to verify result";
      setActionError(message);
      toast.error(message);
    } finally {
      setBusyId(null);
    }
  };

  const release = async () => {
    if (!unitId) return;
    setBusyId("release");
    setActionError(null);
    try {
      const result = await bloodBankTestingService.releaseUnit(unitId);
      toast.success(`Unit ${result.unitNumber} released`);
      setReleaseOpen(false);
      await changed();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to release unit";
      setActionError(message);
      setReleaseOpen(false);
      toast.error(message);
    } finally {
      setBusyId(null);
    }
  };

  const rejected = unit?.status === "REJECTED" || progress.hasAdverse;
  const testable = unit ? TESTABLE.has(unit.status) : false;
  const { user } = useAuth();
  const canVerify = can("tenant:blood_bank.testing:verify");
  // Maker / checker: the server refuses to let the person who recorded a result verify it.
  const recordedByMe = (test: unknown) =>
    !!user?.id && (test as { performedByUserId?: string | null }).performedByUserId === user.id;
  const canRecord = can("tenant:blood_bank.testing:results");
  const extraTests = tests.filter(
    (test) => !required.includes(test.testType) && test.resultStatus !== "CANCELLED",
  );

  return (
    <>
      <Sheet open={Boolean(unitId)} onOpenChange={(open) => !open && onClose()}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto p-0">
          <SheetHeader variant="brand">
            <SheetTitle>{unit ? `Unit ${unit.unitNumber}` : "Unit testing"}</SheetTitle>
            <SheetDescription className="flex flex-wrap items-center gap-2">
              {unit ? (
                <>
                  <BloodGroupBadge group={unit.bloodGroup} />
                  <BloodBankStatusBadge status={unit.status} />
                  <span>Collected {formatDateTime(unit.collectedAt)}</span>
                </>
              ) : (
                "Mandatory tests, results and release."
              )}
            </SheetDescription>
          </SheetHeader>

          <div className="p-4 space-y-5">
            {error ? <BloodBankErrorBanner message={error} /> : null}
            {loading && !unit ? <Skeleton className="h-48 w-full" /> : null}

            {unit && rejected ? (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border-2 border-red-500 bg-red-50 p-4 text-red-800 dark:bg-red-950/40 dark:text-red-200"
              >
                <OctagonAlert className="h-6 w-6 shrink-0" />
                <div className="space-y-1">
                  <div className="text-sm" style={{ fontWeight: 700 }}>
                    Unit rejected: it cannot be released
                  </div>
                  <div className="text-xs">
                    {progress.hasAdverse
                      ? "A reactive or rejected result was recorded, so this unit is now rejected."
                      : "This unit has been rejected."}
                    {unit.rejectionReason ? ` Reason: ${unit.rejectionReason}` : ""}
                  </div>
                </div>
              </div>
            ) : null}

            {unit ? (
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm" style={{ fontWeight: 600 }}>
                    Mandatory tests
                  </h3>
                  <span className="text-xs text-gray-600 dark:text-zinc-400">{progress.summary}</span>
                </div>
                {!progress.configured ? (
                  <BloodBankErrorBanner message={progress.blockedReason ?? ""} />
                ) : (
                  <ul className="divide-y divide-gray-200 dark:divide-zinc-800 rounded-lg border border-gray-200 dark:border-zinc-800">
                    {progress.rows.map((row) => (
                      <li key={row.testType} className="p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm" style={{ fontWeight: 600 }}>
                            {label(row.testType)}
                          </span>
                          <BloodBankStatusBadge
                            status={row.test?.resultStatus ?? "PENDING"}
                            label={STATE_LABEL[row.state]}
                            tone={
                              row.state === "ADVERSE"
                                ? "danger"
                                : row.state === "VERIFIED"
                                  ? "success"
                                  : row.state === "UNVERIFIED"
                                    ? "info"
                                    : "warning"
                            }
                          />
                        </div>
                        {row.test?.result ? (
                          <div className="text-xs text-gray-700 dark:text-zinc-300">
                            Result: {row.test.result}
                            {row.test.labReference ? ` · Ref ${row.test.labReference}` : ""}
                          </div>
                        ) : null}
                        {row.test?.remarks ? (
                          <div className="text-xs text-gray-500 dark:text-zinc-400">{row.test.remarks}</div>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          {(row.state === "MISSING" || row.state === "PENDING") &&
                          canRecord &&
                          testable &&
                          !rejected ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setPreset(row.testType)}
                            >
                              Record result
                            </Button>
                          ) : null}
                          {row.state === "UNVERIFIED" && row.test && canVerify && !recordedByMe(row.test) ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyId === row.test.id}
                              onClick={() => row.test && void verify(row.test)}
                              className="gap-1.5"
                            >
                              {busyId === row.test.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                              Verify
                            </Button>
                          ) : null}
                          {row.state === "UNVERIFIED" && row.test && canVerify && recordedByMe(row.test) ? (
                            <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                              Another user must verify this result
                            </span>
                          ) : null}
                          {row.test &&
                          (row.state === "UNVERIFIED" || row.state === "ADVERSE") &&
                          canRecord ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setCancelTarget(row.test)}
                            >
                              Cancel result
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {extraTests.length > 0 ? (
                  <div className="space-y-1.5 pt-2">
                    <h4 className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
                      Additional tests
                    </h4>
                    {extraTests.map((test) => (
                      <div
                        key={test.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-gray-200 dark:border-zinc-800 px-3 py-2 text-xs"
                      >
                        <span>
                          {label(test.testType)}
                          {test.result ? `: ${test.result}` : ""}
                        </span>
                        <BloodBankStatusBadge status={test.resultStatus} />
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {unit && canRecord && testable && !rejected ? (
              <section className="space-y-2">
                <h3 className="text-sm" style={{ fontWeight: 600 }}>
                  Record a result
                </h3>
                <BloodBankTestingResultForm
                  unitId={unit.id}
                  presetTestType={preset}
                  onRecorded={() => void changed()}
                />
              </section>
            ) : null}

            {actionError ? <BloodBankErrorBanner message={actionError} /> : null}

            {unit && canVerify && testable ? (
              <section className="space-y-2 border-t border-gray-200 dark:border-zinc-800 pt-4">
                <h3 className="text-sm" style={{ fontWeight: 600 }}>
                  Unit decision
                </h3>
                {!progress.canRelease && progress.blockedReason ? (
                  <p className="text-xs text-gray-600 dark:text-zinc-400">{progress.blockedReason}</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!progress.canRelease || busyId === "release"}
                    onClick={() => setReleaseOpen(true)}
                  >
                    Release unit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => setRejectOpen(true)}
                  >
                    Reject unit
                  </Button>
                </div>
              </section>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={releaseOpen} onOpenChange={(open) => busyId !== "release" && setReleaseOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Release unit {unit?.unitNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              Every mandatory test is acceptable and verified. Releasing makes the unit available for
              component processing.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyId === "release"}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={busyId === "release"} onClick={() => void release()} className="gap-1.5">
              {busyId === "release" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Release unit
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BloodBankCollectionReasonDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title={`Reject unit ${unit?.unitNumber ?? ""}?`}
        description="A rejected unit can never be released. A reason is required."
        confirmLabel="Reject unit"
        onConfirm={async (reason) => {
          if (!unitId) return;
          await bloodBankTestingService.rejectUnit(unitId, reason);
          toast.success("Unit rejected");
          await changed();
        }}
      />

      <BloodBankCollectionReasonDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        title="Cancel this test result?"
        description="Only an unverified result can be cancelled. A reason is required."
        confirmLabel="Cancel result"
        onConfirm={async (reason) => {
          if (!cancelTarget) return;
          await bloodBankTestingService.cancel(cancelTarget.id, reason);
          toast.success("Test result cancelled");
          await changed();
        }}
      />
    </>
  );
}
