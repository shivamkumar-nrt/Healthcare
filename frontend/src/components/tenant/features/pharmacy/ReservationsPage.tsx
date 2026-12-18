"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlarmClock,
  Copy,
  IndianRupee,
  Link2,
  PackageCheck,
  Search,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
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
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyReservationStatus,
  type PharmacyStockReservation,
} from "@/services/pharmacy.service";

/**
 * §7.2's held orders.
 *
 * The brief asks for a payment link the patient can settle before collecting.
 * A link on its own is only half of it: between sending it and the patient
 * arriving, the counter can sell the last strip to whoever is standing in
 * front of it. So the hold is the feature and the link rides on it.
 *
 * Three things this screen is deliberate about:
 *
 *  - **The deadline is shown, not buried.** A hold nobody collects and nobody
 *    releases is a slow way of writing stock off, so how long is left is the
 *    column next to the name rather than a detail behind a click.
 *  - **Paid still holds.** A patient who has already paid has a stronger claim
 *    on the stock, not a weaker one, so `Paid` keeps the item off the shelf
 *    exactly as `Held` does.
 *  - **Releasing asks why.** This is the one action that takes back something
 *    a patient was promised, and "released" with no reason is indistinguishable
 *    from a mistake three weeks later.
 */

const STATUS_STYLES: Record<PharmacyReservationStatus, string> = {
  Held: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
  Paid: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  Collected: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  Released: "",
  Expired: "",
};

/**
 * How long is left, in the words somebody at a counter would use.
 *
 * Deliberately coarse. "1h 47m" reads as a promise the software cannot keep —
 * the sweep runs hourly — and nobody schedules their afternoon on the minute.
 */
function describeRemaining(expiresAt: string, now: number): string {
  const remainingMs = new Date(expiresAt).getTime() - now;
  if (Number.isNaN(remainingMs)) return "—";
  if (remainingMs <= 0) return "Lapsed";

  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  if (hours >= 48) return `${Math.floor(hours / 24)} days left`;
  if (hours >= 1) return `${hours}h left`;
  return "Under an hour";
}

export function ReservationsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canDispense =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.dispensing:issue");
  const canTakePayment =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.billing:payment");

  const [rows, setRows] = useState<PharmacyStockReservation[]>([]);
  const [statusFilter, setStatusFilter] = useState<"live" | "all">("live");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [releaseTarget, setReleaseTarget] =
    useState<PharmacyStockReservation | null>(null);
  const [releaseReason, setReleaseReason] = useState("");

  const [collectTarget, setCollectTarget] =
    useState<PharmacyStockReservation | null>(null);
  const [collectMethod, setCollectMethod] = useState<"Cash" | "Card" | "UPI">(
    "Cash",
  );

  // Read once per render pass rather than per row: a hundred rows calling
  // Date.now() would each get a slightly different "now" and sort oddly.
  const now = Date.now();

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      // The server filters by one status at a time, and "live" is two of them
      // — Held and Paid both still hold stock — so they are fetched together.
      const data =
        statusFilter === "live"
          ? (
              await Promise.all([
                pharmacyService.listStockReservations({ status: "Held" }),
                pharmacyService.listStockReservations({ status: "Paid" }),
              ])
            ).flat()
          : await pharmacyService.listStockReservations();

      setRows(
        [...data].sort(
          (a, b) =>
            new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime(),
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load reservations",
      );
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        (row.customerName ?? "").toLowerCase().includes(term) ||
        (row.customerMobile ?? "").includes(term) ||
        row.items.some((item) =>
          item.medicineName.toLowerCase().includes(term),
        ),
    );
  }, [rows, searchQuery]);

  const liveCount = useMemo(
    () => rows.filter((row) => row.status === "Held" || row.status === "Paid")
      .length,
    [rows],
  );
  const paidCount = useMemo(
    () => rows.filter((row) => row.status === "Paid").length,
    [rows],
  );
  const lapsingSoon = useMemo(
    () =>
      rows.filter(
        (row) =>
          (row.status === "Held" || row.status === "Paid") &&
          new Date(row.expiresAt).getTime() - now < 24 * 60 * 60 * 1000,
      ).length,
    [rows, now],
  );
  const heldValue = useMemo(
    () =>
      rows
        .filter((row) => row.status === "Held" || row.status === "Paid")
        .reduce((sum, row) => sum + Number(row.totalAmount ?? 0), 0),
    [rows],
  );

  const runAction = async (
    id: string,
    action: () => Promise<unknown>,
    successMessage: string,
  ) => {
    setBusyId(id);
    try {
      await action();
      toast.success(successMessage);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "The action did not go through",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePaymentLink = (row: PharmacyStockReservation) =>
    runAction(
      row.id,
      async () => {
        const updated = await pharmacyService.createReservationPaymentLink(
          row.id,
        );
        if (updated.paymentLinkUrl) {
          await navigator.clipboard
            ?.writeText(updated.paymentLinkUrl)
            .catch(() => undefined);
        }
      },
      "Payment link created and copied",
    );

  const handleCopyLink = async (row: PharmacyStockReservation) => {
    if (!row.paymentLinkUrl) return;
    try {
      await navigator.clipboard.writeText(row.paymentLinkUrl);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  };

  const handleRelease = async () => {
    if (!releaseTarget) return;
    const reason = releaseReason.trim();
    if (!reason) {
      toast.error("Say why the stock is going back on the shelf");
      return;
    }
    await runAction(
      releaseTarget.id,
      () => pharmacyService.releaseStockReservation(releaseTarget.id, reason),
      "Stock released",
    );
    setReleaseTarget(null);
    setReleaseReason("");
  };

  const handleCollect = async () => {
    if (!collectTarget) return;
    await runAction(
      collectTarget.id,
      () =>
        pharmacyService.collectStockReservation(collectTarget.id, {
          paymentMethod: collectMethod,
        }),
      "Bill raised against the reservation",
    );
    setCollectTarget(null);
  };

  const columns = useMemo<ColumnDef<PharmacyStockReservation>[]>(
    () => [
      {
        id: "customer",
        header: "Held for",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.customerName ?? "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code}
              {row.original.customerMobile
                ? ` · ${row.original.customerMobile}`
                : ""}
            </p>
          </div>
        ),
      },
      {
        id: "items",
        header: "Items",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            {row.original.items.slice(0, 2).map((item) => (
              <p
                key={item.id}
                className="text-xs text-gray-700 dark:text-zinc-300"
              >
                {item.medicineName} &times; {item.qty}
                {item.batchNo ? (
                  <span className="text-gray-400 dark:text-zinc-500">
                    {" "}
                    · {item.batchNo}
                  </span>
                ) : null}
              </p>
            ))}
            {row.original.items.length > 2 ? (
              <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                +{row.original.items.length - 2} more
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "expiry",
        header: "Hold expires",
        cell: ({ row }) => {
          const remaining = describeRemaining(row.original.expiresAt, now);
          const urgent =
            remaining === "Lapsed" || remaining === "Under an hour";
          return (
            <div>
              <p
                className={`text-sm ${
                  urgent
                    ? "text-red-600 dark:text-red-400"
                    : "text-gray-900 dark:text-white"
                }`}
              >
                {remaining}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {new Date(row.original.expiresAt).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
            </div>
          );
        },
      },
      {
        id: "amount",
        header: "Value",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              &#8377;{Number(row.original.totalAmount ?? 0).toFixed(2)}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.paymentStatus === "paid"
                ? "Paid"
                : row.original.paymentStatus === "pending"
                  ? "Link sent"
                  : "Not requested"}
            </p>
          </div>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => {
          const style = STATUS_STYLES[row.original.status];
          return style ? (
            <Badge className={style}>{row.original.status}</Badge>
          ) : (
            <Badge variant="outline">{row.original.status}</Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const live =
            row.original.status === "Held" || row.original.status === "Paid";
          if (!live) return null;
          const busy = busyId === row.original.id;

          return (
            <div className="flex justify-end gap-1">
              {canTakePayment && row.original.paymentStatus !== "paid" ? (
                row.original.paymentLinkUrl ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() => void handleCopyLink(row.original)}
                  >
                    <Copy className="w-3.5 h-3.5 mr-1" />
                    Copy link
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() => void handlePaymentLink(row.original)}
                  >
                    <Link2 className="w-3.5 h-3.5 mr-1" />
                    Payment link
                  </Button>
                )
              ) : null}

              {canTakePayment && row.original.paymentStatus !== "paid" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      row.original.id,
                      () => pharmacyService.markReservationPaid(row.original.id),
                      "Marked paid",
                    )
                  }
                >
                  <IndianRupee className="w-3.5 h-3.5 mr-1" />
                  Mark paid
                </Button>
              ) : null}

              {canDispense ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={busy}
                  onClick={() => {
                    setCollectMethod("Cash");
                    setCollectTarget(row.original);
                  }}
                >
                  <PackageCheck className="w-3.5 h-3.5 mr-1" />
                  Collect
                </Button>
              ) : null}

              {canDispense ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={busy}
                  onClick={() => {
                    setReleaseReason("");
                    setReleaseTarget(row.original);
                  }}
                >
                  <Undo2 className="w-3.5 h-3.5 mr-1" />
                  Release
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canDispense, canTakePayment, busyId, now],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by name, number, code or medicine..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={statusFilter}
        onValueChange={(value) => setStatusFilter(value as "live" | "all")}
      >
        <SelectTrigger className="w-full md:w-[240px] h-9 text-sm">
          <SelectValue placeholder="Show" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="live">Holding stock right now</SelectItem>
          <SelectItem value="all">Everything, including closed</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Reservations"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Reservations" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Holding stock" value={liveCount} />
          <StatCard label="Already paid" value={paidCount} />
          <StatCard
            label="Lapsing today"
            value={lapsingSoon}
            color={lapsingSoon > 0 ? "#dc2626" : undefined}
          />
          <StatCard
            label="Value held"
            value={`₹${heldValue.toFixed(0)}`}
          />
        </div>

        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Stock on this list is off the shelf &mdash; the counter cannot sell
            it and reorder suggestions do not count it as available. A hold that
            passes its deadline is released automatically, so nothing sits here
            ageing towards expiry because somebody forgot about it.
          </p>
        </div>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <AlarmClock className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Nothing is being held right now.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Hold a cart from the counter when a patient is collecting later
                or paying by link.
              </p>
            </div>
          }
        />
      </div>

      <Dialog
        open={Boolean(releaseTarget)}
        onOpenChange={(open) => {
          if (!open) setReleaseTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Put this stock back on the shelf</DialogTitle>
            <DialogDescription>
              {releaseTarget?.customerName ?? "This customer"} was promised
              these items. The reason is recorded against the release.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {releaseTarget?.paymentStatus === "paid" ? (
              <div className="px-3 py-2 rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40">
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  This order is already paid. Releasing it does not refund
                  anything &mdash; settle the payment separately.
                </p>
              </div>
            ) : null}

            <div>
              <Label className="mb-2 block text-xs font-medium">Reason</Label>
              <Input
                value={releaseReason}
                onChange={(event) => setReleaseReason(event.target.value)}
                placeholder="Patient cancelled over the phone"
                maxLength={500}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => setReleaseTarget(null)}
                disabled={busyId === releaseTarget?.id}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void handleRelease()}
                disabled={busyId === releaseTarget?.id}
              >
                {busyId === releaseTarget?.id ? "Releasing..." : "Release"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(collectTarget)}
        onOpenChange={(open) => {
          if (!open) setCollectTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hand over and bill</DialogTitle>
            <DialogDescription>
              The held batches carry through to the invoice &mdash; the patient
              was promised those expiry dates.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="px-3 py-2 rounded-md bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
              <p className="text-sm text-gray-900 dark:text-white">
                &#8377;{Number(collectTarget?.totalAmount ?? 0).toFixed(2)}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {collectTarget?.paymentStatus === "paid"
                  ? "Already settled through the payment link — collect nothing at the counter."
                  : "To be collected now."}
              </p>
            </div>

            {collectTarget?.paymentStatus !== "paid" ? (
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Payment method
                </Label>
                <Select
                  value={collectMethod}
                  onValueChange={(value) =>
                    setCollectMethod(value as "Cash" | "Card" | "UPI")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Card">Card</SelectItem>
                    <SelectItem value="UPI">UPI</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => setCollectTarget(null)}
                disabled={busyId === collectTarget?.id}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void handleCollect()}
                disabled={busyId === collectTarget?.id}
              >
                {busyId === collectTarget?.id ? "Billing..." : "Raise bill"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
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
