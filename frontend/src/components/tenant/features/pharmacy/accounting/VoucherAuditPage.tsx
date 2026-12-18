"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyAccountingService,
  type VoucherAudit,
  type VoucherAuditFinding,
} from "@/services/pharmacy-accounting.service";

import {
  BalanceBanner,
  NoteBlock,
  StatCard,
  defaultRange,
  errorMessage,
  formatINR,
} from "./accounting-ui";

/**
 * Voucher Auditing (§2 → Verify Entries / Double Entry Checks).
 *
 * Every check on this screen is something that is possible *and* wrong. An
 * unbalanced voucher cannot exist — a database constraint sees to that — so
 * listing "unbalanced vouchers" would be a row that is always empty and always
 * reassuring, which is worse than not checking at all. These are the ones that
 * get through: suspense postings, unverified entries, stale drafts,
 * unexplained cancellations.
 *
 * Verifying is a two-person control. The API refuses a verification by the
 * person who entered the voucher, because a flag anybody can set on their own
 * work means "somebody clicked" and looks like a control while being none.
 */

const SEVERITY_TONE: Record<VoucherAuditFinding["severity"], string> = {
  high: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400",
  medium:
    "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
  low: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
};

export function VoucherAuditPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canVerify =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.billing:payment");

  const [range, setRange] = useState(defaultRange());
  const [audit, setAudit] = useState<VoucherAudit | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setAudit(await pharmacyAccountingService.buildVoucherAudit(range));
    } catch (error) {
      toast.error(errorMessage(error, "Failed to run the voucher audit"));
    } finally {
      setIsLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleVerify = async (voucherId: string, voucherNo: string | null) => {
    try {
      await pharmacyAccountingService.verifyVoucher(voucherId);
      toast.success(`${voucherNo ?? "Voucher"} verified`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to verify the voucher"));
    }
  };

  const filterPanel = (
    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400">From</span>
        <Input
          type="date"
          value={range.from}
          onChange={(event) =>
            setRange((current) => ({ ...current, from: event.target.value }))
          }
          className="h-9 w-[150px] text-sm"
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400">To</span>
        <Input
          type="date"
          value={range.to}
          onChange={(event) =>
            setRange((current) => ({ ...current, to: event.target.value }))
          }
          className="h-9 w-[150px] text-sm"
        />
      </div>
    </div>
  );

  const highCount =
    audit?.findings.filter((finding) => finding.severity === "high").length ?? 0;
  const flagged =
    audit?.findings.reduce(
      (sum, finding) => sum + finding.vouchers.length,
      0,
    ) ?? 0;

  return (
    <>
      <PageHeader
        title="Voucher Audit"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/vouchers") },
          { label: "Accounts" },
          { label: "Voucher Audit" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Vouchers in period" value={audit?.voucherCount ?? 0} />
          <StatCard
            label="Checks raising something"
            value={audit?.findings.length ?? 0}
          />
          <StatCard
            label="High severity"
            value={highCount}
            color={highCount > 0 ? "#dc2626" : "#059669"}
          />
          <StatCard label="Entries flagged" value={flagged} />
        </div>

        {audit ? (
          <BalanceBanner
            isBalanced={audit.trialBalanceIsBalanced}
            difference={audit.trialBalanceDifference}
            balancedLabel="The trial balance ties. Every posted voucher balanced and the opening balances square off."
          />
        ) : null}

        <NoteBlock>
          Nothing here lists unbalanced vouchers, because one cannot exist — a
          CHECK constraint refuses the row. A check that is always empty is
          always reassuring, which is worse than not running it.
        </NoteBlock>

        {audit?.cleanChecks ? (
          <div className="py-16 text-center">
            <ShieldCheck className="w-10 h-10 mx-auto mb-3 text-emerald-500" />
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              Every check passed for this period.
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">
              No suspense postings, no stale drafts, nothing cancelled without a
              reason, and every posted entry has been verified by a second
              person.
            </p>
          </div>
        ) : null}

        <div className="space-y-4">
          {audit?.findings.map((finding) => (
            <div
              key={finding.check}
              className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden"
            >
              <div className="px-4 py-3 bg-gray-50 dark:bg-zinc-900 border-b border-gray-200 dark:border-zinc-800">
                <div className="flex flex-wrap items-center gap-2">
                  <TriangleAlert className="w-4 h-4 text-gray-400 dark:text-zinc-600" />
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {finding.check}
                  </p>
                  <Badge className={SEVERITY_TONE[finding.severity]}>
                    {finding.severity}
                  </Badge>
                  <span className="text-xs text-gray-500 dark:text-zinc-400">
                    {finding.vouchers.length} entr
                    {finding.vouchers.length === 1 ? "y" : "ies"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                  {finding.description}
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full">
                  <tbody>
                    {finding.vouchers.slice(0, 25).map((voucher) => (
                      <tr
                        key={`${finding.check}-${voucher.id}`}
                        className="border-b border-gray-100 dark:border-zinc-900"
                      >
                        <td className="px-4 py-2">
                          <p className="text-sm text-gray-900 dark:text-white">
                            {voucher.voucherNo ?? "Draft — not yet numbered"}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-zinc-400">
                            {voucher.voucherDate} · {voucher.voucherType}
                          </p>
                        </td>
                        <td className="px-4 py-2 text-xs text-gray-600 dark:text-zinc-400">
                          {voucher.detail}
                        </td>
                        <td className="px-4 py-2 text-right text-sm text-gray-900 dark:text-white whitespace-nowrap">
                          {formatINR(voucher.amount)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          {canVerify &&
                          finding.check === "Posted but not verified" ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs"
                              onClick={() =>
                                void handleVerify(
                                  voucher.id,
                                  voucher.voucherNo,
                                )
                              }
                            >
                              Verify
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                    {finding.vouchers.length > 25 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-4 py-2 text-xs text-gray-500 dark:text-zinc-400"
                        >
                          and {finding.vouchers.length - 25} more — narrow the
                          date range to work through them.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
