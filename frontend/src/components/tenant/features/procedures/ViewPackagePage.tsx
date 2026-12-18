"use client";

// @ts-nocheck
import { useEffect, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Edit, ArrowLeft, Package, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  procedurePackagesService,
  type ProcedurePackage,
} from "@/services/procedure-packages.service";
import {
  procedureCatalogService,
  type ProcedureCatalogDetail,
} from "@/services/procedure-catalog.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { useAuth } from "@/contexts/AuthContext";
import { confirmAction } from "@/components/ui/confirm-dialog";

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 0,
    // GST can land on paise; show them rather than round the total away.
    maximumFractionDigits: 2,
  }).format(n);
}

export function ViewPackagePage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canUpdate = can("procedure.packages", "update");
  const canChangeStatus = can("procedure.packages", "status");

  const [pkg, setPkg] = useState<ProcedurePackage | null>(null);
  const [procedureDetails, setProcedureDetails] = useState<
    Record<string, ProcedureCatalogDetail>
  >({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const loadPackage = async () => {
      try {
        setLoading(true);
        const detail = await procedurePackagesService.getPackageById(id);
        if (cancelled) {
          return;
        }

        setPkg(detail);

        const procedureResponses = await Promise.all(
          detail.procedures.map(async (procedure) => {
            try {
              const response = await procedureCatalogService.getProcedureById(
                procedure.procedureId,
              );
              return [procedure.procedureId, response] as const;
            } catch {
              return null;
            }
          }),
        );

        if (!cancelled) {
          setProcedureDetails(
            Object.fromEntries(
              procedureResponses.filter(
                (entry): entry is readonly [string, ProcedureCatalogDetail] =>
                  Boolean(entry),
              ),
            ),
          );
        }
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load package",
          );
          setPkg(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadPackage();

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!pkg) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <Package className="w-12 h-12 mx-auto text-gray-200 dark:text-zinc-700 mb-3" />
          <h2
            className="text-xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 600 }}
          >
            Package Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The package you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button onClick={() => navigateTo("/procedure-master/packages")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Packages
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Package Details"
        breadcrumbs={[
          {
            label: "Procedure Master",
            onClick: () => navigateTo("/procedure-master/packages"),
          },
          {
            label: "Packages",
            onClick: () => navigateTo("/procedure-master/packages"),
          },
          { label: pkg.code },
        ]}
        actions={[
          ...(canChangeStatus
            ? [
                {
                  label: pkg.isActive ? "Deactivate" : "Activate",
                  icon: Zap,
                  onClick: async () => {
                    if (pkg.isActive) {
                      const confirmed = await confirmAction({
                        title: `Deactivate package ${pkg.name}?`,
                        description: "The package can no longer be sold or booked until it is activated again.",
                        confirmLabel: "Deactivate",
                        destructive: false,
                      });
                      if (!confirmed) return;
                    }
                    try {
                      const updated =
                        await procedurePackagesService.updatePackageStatus(
                          pkg.id,
                          { isActive: !pkg.isActive },
                        );
                      setPkg(updated);
                      toast.success(
                        updated.isActive
                          ? `${updated.code} activated`
                          : `${updated.code} deactivated`,
                      );
                    } catch (error) {
                      toast.error(
                        error instanceof Error
                          ? error.message
                          : "Failed to update package status",
                      );
                    }
                  },
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canUpdate
            ? [
                {
                  label: "Edit",
                  icon: Edit,
                  onClick: () =>
                    navigateTo(`/procedure-master/packages/${pkg.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  <Package className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 700 }}
                  >
                    {pkg.name}
                  </h2>
                  <Badge
                    variant="outline"
                    className="text-[0.625rem] border-0 px-2 w-fit"
                    style={{
                      backgroundColor: pkg.isActive
                        ? "rgba(16,185,129,0.12)"
                        : "rgba(107,114,128,0.12)",
                      color: pkg.isActive ? "#10b981" : "#6b7280",
                      fontWeight: 500,
                    }}
                  >
                    {pkg.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {pkg.description}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            {[
              // The patient pays package price + room + GST, so that is the
              // headline. The services' own total is shown struck through —
              // for comparison, never charged.
              {
                label: "Final Price",
                value: formatCurrency(pkg.finalPrice),
                color: "var(--brand-primary)",
              },
              {
                label: "Individual Total",
                value: formatCurrency(pkg.individualTotal),
                strike: true,
                note:
                  pkg.savings > 0
                    ? `You save ${formatCurrency(pkg.savings)}`
                    : undefined,
              },
              {
                label: "Package Price",
                value: formatCurrency(pkg.packagePrice),
              },
              {
                label: `GST (${pkg.gstPercent}%)`,
                value: formatCurrency(pkg.gstAmount),
                note: `on ${formatCurrency(pkg.packageSubtotal)} subtotal`,
              },
              { label: "Validity", value: `${pkg.validity} days` },
            ].map(
              (item: {
                label: string;
                value: string;
                color?: string;
                strike?: boolean;
                note?: string;
              }) => (
                <div
                  key={item.label}
                  className="bg-white dark:bg-black p-4 text-center"
                >
                  <p
                    className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    {item.label}
                  </p>
                  <p
                    className={
                      item.strike
                        ? "text-sm text-gray-400 dark:text-zinc-500 line-through"
                        : "text-sm text-gray-900 dark:text-white"
                    }
                    style={{ fontWeight: 600, color: item.color }}
                  >
                    {item.value}
                  </p>
                  {item.note ? (
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-0.5">
                      {item.note}
                    </p>
                  ) : null}
                </div>
              ),
            )}
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Included Procedures
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {pkg.procedures.length} procedure
                {pkg.procedures.length > 1 ? "s" : ""} included.
              </p>
            </div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {pkg.procedures.map((procedure) => {
                const detail = procedureDetails[procedure.procedureId];
                return (
                  <div
                    key={procedure.procedureId}
                    className="flex items-center justify-between px-3 py-3 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                  >
                    <div className="min-w-0">
                      <p
                        className="text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {procedure.name}
                      </p>
                      {detail && (
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                          {detail.category} · {detail.estimatedDurationMinutes}{" "}
                          min
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0 ml-3">
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        x{procedure.count}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-zinc-400">
                        {formatCurrency(
                          procedure.totalCost ?? procedure.baseCost,
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Additional Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Room charges and package info.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <div
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {pkg.roomCharges > 0
                    ? formatCurrency(pkg.roomCharges)
                    : "N/A"}
                </div>
                <div
                  className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                  style={{ fontWeight: 500 }}
                >
                  Room Charges
                </div>
              </div>
              <div className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <div
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {pkg.department}
                </div>
                <div
                  className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                  style={{ fontWeight: 500 }}
                >
                  Department
                </div>
              </div>
              <div className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <div
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {pkg.code}
                </div>
                <div
                  className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                  style={{ fontWeight: 500 }}
                >
                  Package Code
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
