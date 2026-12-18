"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import {
  pharmacyService,
  type PharmacyRefillRow,
  type PharmacyRefillWorklist,
} from "@/services/pharmacy.service";

/**
 * §5.3's "due for refill" worklist, which existed only as an endpoint.
 *
 * The distinction the screen is built around is the one §5.3 makes: a patient
 * can be *due* and not *entitled*. The doctor capped the repeats, or the
 * authorisation lapsed — and in that case the brief says the answer is a
 * review appointment, not another dispense. Mixing the two lists together
 * would have the pharmacy quietly refilling prescriptions nobody renewed, so
 * they are shown as two tabs with the reason spelled out on every blocked row.
 */

type Tab = "due" | "blocked";

const emptyWorklist: PharmacyRefillWorklist = {
  asOf: "",
  due: [],
  blocked: [],
};

export function RefillsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();

  const [worklist, setWorklist] =
    useState<PharmacyRefillWorklist>(emptyWorklist);
  const [tab, setTab] = useState<Tab>("due");
  const [remindDaysBefore, setRemindDaysBefore] = useState("3");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const loadWorklist = useCallback(async () => {
    setIsLoading(true);
    try {
      setWorklist(
        await pharmacyService.getRefillWorklist({
          remindDaysBefore: Number(remindDaysBefore) || 3,
          branchId: activeBranch?.id,
        }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load the refill worklist",
      );
    } finally {
      setIsLoading(false);
    }
  }, [remindDaysBefore, activeBranch?.id]);

  useEffect(() => {
    void loadWorklist();
  }, [loadWorklist]);

  const rows = useMemo(() => {
    const source = tab === "due" ? worklist.due : worklist.blocked;
    const term = searchQuery.trim().toLowerCase();
    if (!term) return source;
    return source.filter(
      (row) =>
        (row.patientName ?? "").toLowerCase().includes(term) ||
        (row.medicineName ?? "").toLowerCase().includes(term),
    );
  }, [worklist, tab, searchQuery]);

  const columns = useMemo<ColumnDef<PharmacyRefillRow>[]>(
    () => [
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) =>
          row.original.patientId ? (
            <button
              type="button"
              className="text-sm font-medium text-left text-gray-900 dark:text-white hover:underline"
              onClick={() =>
                row.original.patientId &&
                openPatientDetail(
                  row.original.patientId,
                  row.original.patientName ?? undefined,
                )
              }
            >
              {row.original.patientName ?? "Unnamed patient"}
            </button>
          ) : (
            <span className="text-sm text-gray-500 dark:text-zinc-400">
              Walk-in
            </span>
          ),
      },
      {
        accessorKey: "medicineName",
        header: "Medicine",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.medicineName ?? "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.dispensedQty} dispensed on{" "}
              {row.original.dispensedOn}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "runOutDate",
        header: "Runs out",
        cell: ({ row }) => {
          const days = row.original.daysUntilRunOut;
          const tone =
            days === null ? undefined : days < 0 ? "#b91c1c" : "#c2410c";
          return (
            <div>
              <p className="text-sm" style={{ color: tone }}>
                {row.original.runOutDate ?? "—"}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {days === null
                  ? "no predictable run-out"
                  : days < 0
                    ? `${Math.abs(days)}d ago`
                    : days === 0
                      ? "today"
                      : `in ${days}d`}
              </p>
            </div>
          );
        },
      },
      {
        id: "authorisation",
        header: "Repeats",
        cell: ({ row }) => (
          <div className="text-xs text-gray-600 dark:text-zinc-300">
            <p>
              {row.original.refillsAuthorised === null
                ? "not recorded"
                : `${row.original.refillsUsed ?? 0} of ${
                    row.original.refillsAuthorised
                  } used`}
            </p>
            {row.original.validUntil ? (
              <p className="text-gray-500 dark:text-zinc-400">
                valid to {row.original.validUntil}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "state",
        header: tab === "due" ? "Basis" : "Why blocked",
        cell: ({ row }) =>
          tab === "due" ? (
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.interpretation}
            </span>
          ) : (
            <div className="space-y-1">
              <Badge className="bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
                {row.original.blockedReason ?? "Not entitled"}
              </Badge>
              {row.original.requiresReviewAppointment ? (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Book a review rather than dispensing.
                </p>
              ) : null}
            </div>
          ),
      },
    ],
    [tab, openPatientDetail],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by patient or medicine..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select value={remindDaysBefore} onValueChange={setRemindDaysBefore}>
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Look-ahead" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1">Running out within 1 day</SelectItem>
          <SelectItem value="3">Running out within 3 days</SelectItem>
          <SelectItem value="7">Running out within 7 days</SelectItem>
          <SelectItem value="14">Running out within 14 days</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Refills"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Refills" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Due for refill" value={worklist.due.length} />
          <StatCard
            label="Due but not entitled"
            value={worklist.blocked.length}
            color={worklist.blocked.length > 0 ? "#f59e0b" : undefined}
          />
          <StatCard label="As of" value={worklist.asOf || "—"} />
        </div>

        <div className="flex gap-2">
          {(["due", "blocked"] as Tab[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                tab === value
                  ? "text-white"
                  : "bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300 hover:bg-gray-200 dark:hover:bg-zinc-700"
              }`}
              style={
                tab === value
                  ? { backgroundColor: "var(--brand-primary)" }
                  : undefined
              }
            >
              {value === "due"
                ? `Due (${worklist.due.length})`
                : `Blocked (${worklist.blocked.length})`}
            </button>
          ))}
        </div>

        {tab === "blocked" ? (
          <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30">
            <p className="text-xs text-amber-800 dark:text-amber-300">
              These patients are running out, but the prescription no longer
              authorises a repeat. The brief asks for a review appointment here
              rather than another dispense &mdash; and no reminder is sent to
              them.
            </p>
          </div>
        ) : (
          <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              A reminder goes out automatically each morning to everyone on this
              list who has consented to be messaged. This screen is for the ones
              worth a call.
            </p>
          </div>
        )}

        <DataTable
          columns={columns}
          data={rows}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <CalendarClock className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                {tab === "due"
                  ? "Nobody is due a refill in this window."
                  : "No blocked refills."}
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}
