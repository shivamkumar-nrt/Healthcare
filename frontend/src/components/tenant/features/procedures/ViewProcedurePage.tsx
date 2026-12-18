"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckSquare,
  Clock,
  Edit,
  FileText,
  Layers,
  Loader2,
  Package,
  Shield,
  Syringe,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  procedureCatalogService,
  type ProcedureCatalogDetail,
} from "@/services/procedure-catalog.service";
import {
  PROCEDURE_SESSION_STATUS_OPTIONS,
  computeSessionProgress,
  type ProcedureSessionStatus,
} from "./procedure-catalog.helpers";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { confirmAction } from "@/components/ui/confirm-dialog";

const SESSION_STATUS_STYLE: Record<string, { color: string; bg: string }> = {
  Completed: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "In Progress": { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  Planned: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

const CATEGORY_COLORS: Record<string, { color: string; bg: string }> = {
  Minor: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Major: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
  "Day Care": { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  Surgical: { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  Diagnostic: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDateTime(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "N/A";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function toOptionalText(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function ViewProcedurePage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, can } = useAuth();
  const canUpdate =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:procedure.catalog:update");
  const canChangeStatus = can("procedure.catalog", "status");
  const [procedure, setProcedure] = useState<ProcedureCatalogDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionUpdatingId, setSessionUpdatingId] = useState<string | null>(
    null,
  );

  const loadProcedure = useCallback(async () => {
    try {
      setLoading(true);
      const detail = await procedureCatalogService.getProcedureById(id);
      setProcedure(detail);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load procedure",
      );
      setProcedure(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadProcedure();
  }, [loadProcedure]);

  const categoryStyle = useMemo(
    () =>
      procedure
        ? CATEGORY_COLORS[procedure.category] ?? {
            color: "#6b7280",
            bg: "rgba(107,114,128,0.12)",
          }
        : CATEGORY_COLORS.Minor,
    [procedure],
  );

  const sessionProgress = useMemo(
    () => computeSessionProgress(procedure?.sessions ?? []),
    [procedure],
  );

  // Progress lives on the procedure record: changing one session's status
  // re-sends the whole session plan so the backend recomputes completion.
  const handleSessionStatusChange = useCallback(
    async (sessionId: string, nextStatus: ProcedureSessionStatus) => {
      if (!procedure) {
        return;
      }

      try {
        setSessionUpdatingId(sessionId);
        const updated = await procedureCatalogService.updateProcedureSessions(
          procedure.id,
          {
            sessions: procedure.sessions.map((session) => ({
              id: session.id,
              name: session.name,
              description: session.description ?? undefined,
              estimatedDurationMinutes:
                session.estimatedDurationMinutes ?? undefined,
              recommendedGapDays: session.recommendedGapDays ?? undefined,
              status: session.id === sessionId ? nextStatus : session.status,
            })),
          },
        );
        setProcedure(updated);
        toast.success("Session status updated");
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to update session status",
        );
      } finally {
        setSessionUpdatingId(null);
      }
    },
    [procedure],
  );

  if (loading) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!procedure) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <Syringe className="w-12 h-12 mx-auto text-gray-200 dark:text-zinc-700 mb-3" />
          <h2
            className="text-xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 600 }}
          >
            Procedure Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The procedure you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button onClick={() => navigateTo("/procedures/catalog")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Catalog
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Procedure Details"
        breadcrumbs={[
          { label: "Procedures", onClick: () => navigateTo("/procedures/catalog") },
          { label: "Catalog", onClick: () => navigateTo("/procedures/catalog") },
          { label: procedure.code },
        ]}
        actions={[
          ...(canChangeStatus
            ? [
                {
                  label: procedure.isActive ? "Deactivate" : "Activate",
                  icon: Zap,
                  onClick: async () => {
                    if (procedure.isActive) {
                      const confirmed = await confirmAction({
                        title: `Deactivate ${procedure.name}?`,
                        description: "The procedure can no longer be advised or booked until it is activated again.",
                        confirmLabel: "Deactivate",
                        destructive: false,
                      });
                      if (!confirmed) return;
                    }
                    try {
                      const updated =
                        await procedureCatalogService.updateProcedureStatus(
                          procedure.id,
                          { isActive: !procedure.isActive },
                        );
                      setProcedure(updated);
                      toast.success(
                        updated.isActive
                          ? `${updated.code} activated`
                          : `${updated.code} deactivated`,
                      );
                    } catch (error) {
                      toast.error(
                        error instanceof Error
                          ? error.message
                          : "Failed to update procedure status",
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
                    navigateTo(`/procedures/catalog/${procedure.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => loadProcedure()}
        reloadTooltip="Refresh"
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
                  <Syringe className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 700 }}
                  >
                    {procedure.name}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className="text-[0.625rem] border-0 px-2"
                      style={{
                        backgroundColor: categoryStyle.bg,
                        color: categoryStyle.color,
                        fontWeight: 600,
                      }}
                    >
                      {procedure.category}
                    </Badge>
                    <Badge
                      variant="outline"
                      className="text-[0.625rem] border-0 px-2"
                      style={{
                        backgroundColor: procedure.isActive
                          ? "rgba(16,185,129,0.12)"
                          : "rgba(107,114,128,0.12)",
                        color: procedure.isActive ? "#10b981" : "#6b7280",
                        fontWeight: 500,
                      }}
                    >
                      {procedure.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {toOptionalText(procedure.description) ||
                    "No description added yet."}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            {[
              { label: "Code", value: procedure.code },
              { label: "Department", value: procedure.departmentName },
              {
                label: "Duration",
                value: `${procedure.estimatedDurationMinutes} min`,
              },
              { label: "Base Cost", value: formatCurrency(procedure.baseCost) },
            ].map((item) => (
              <div key={item.label} className="bg-white dark:bg-black p-4 text-center">
                <p
                  className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1"
                  style={{ fontWeight: 600 }}
                >
                  {item.label}
                </p>
                <p
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Clinical Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Anesthesia and consent information.
              </p>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  {
                    icon: Shield,
                    label: "Anesthesia",
                    value: procedure.anesthesiaRequired
                      ? procedure.anesthesiaType
                      : "Not Required",
                  },
                  {
                    icon: FileText,
                    label: "Consent",
                    value: procedure.consentRequired ? "Required" : "Not Required",
                  },
                  {
                    icon: Package,
                    label: "Materials",
                    value: `${procedure.materialsCount} items`,
                  },
                  {
                    icon: Clock,
                    label: "Updated",
                    value: formatDateTime(procedure.updatedAt),
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-start gap-2.5 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900"
                  >
                    <item.icon className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        {item.label}
                      </p>
                      <p
                        className="text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {item.value}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {procedure.sessions.length > 0 && (
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  <Layers className="w-3.5 h-3.5 inline-block mr-1.5 -mt-0.5" />
                  Sessions
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {sessionProgress.completed} of {sessionProgress.total}{" "}
                  complete
                  {sessionProgress.inProgressIndex >= 0
                    ? ` · Session ${
                        sessionProgress.inProgressIndex + 1
                      } in progress`
                    : sessionProgress.nextPlannedIndex >= 0
                      ? ` · Next up: Session ${
                          sessionProgress.nextPlannedIndex + 1
                        }`
                      : " · All sessions done"}
                </p>
              </div>
              <div>
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs text-gray-600 dark:text-zinc-400">
                      Progress
                    </span>
                    <span
                      className="text-xs text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {sessionProgress.percentComplete}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-gray-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${sessionProgress.percentComplete}%`,
                        backgroundColor: "#10b981",
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  {procedure.sessions.map((session) => {
                    const style =
                      SESSION_STATUS_STYLE[session.status] ??
                      SESSION_STATUS_STYLE.Planned;
                    const isUpdating = sessionUpdatingId === session.id;
                    return (
                      <div
                        key={session.id}
                        className="flex items-start gap-3 border border-gray-200 dark:border-zinc-800 rounded-lg p-3"
                      >
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center text-xs shrink-0"
                          style={{
                            backgroundColor: style.bg,
                            color: style.color,
                            fontWeight: 600,
                          }}
                        >
                          {session.order}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="text-sm text-gray-900 dark:text-white"
                              style={{ fontWeight: 600 }}
                            >
                              {session.name}
                            </span>
                            <Badge
                              variant="outline"
                              className="text-[0.625rem] border-0 px-2"
                              style={{
                                backgroundColor: style.bg,
                                color: style.color,
                                fontWeight: 600,
                              }}
                            >
                              {session.status}
                            </Badge>
                          </div>
                          {session.estimatedDurationMinutes ||
                          session.recommendedGapDays ? (
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                              {session.estimatedDurationMinutes ? (
                                <span>
                                  {session.estimatedDurationMinutes} min
                                </span>
                              ) : null}
                              {session.recommendedGapDays ? (
                                <span>
                                  Gap {session.recommendedGapDays}d before next
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          {toOptionalText(session.description) ? (
                            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-1">
                              {toOptionalText(session.description)}
                            </p>
                          ) : null}
                        </div>
                        {canUpdate ? (
                          <div className="shrink-0 flex items-center gap-1.5">
                            {isUpdating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400" />
                            ) : null}
                            <Select
                              value={session.status}
                              onValueChange={(next) =>
                                void handleSessionStatusChange(
                                  session.id,
                                  next as ProcedureSessionStatus,
                                )
                              }
                              // Block every row while any session update is in
                              // flight: the handler rebuilds the payload from
                              // the current procedure snapshot, so overlapping
                              // updates would otherwise clobber each other.
                              disabled={sessionUpdatingId !== null}
                            >
                              <SelectTrigger className="h-8 w-32 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {PROCEDURE_SESSION_STATUS_OPTIONS.map(
                                  (status) => (
                                    <SelectItem key={status} value={status}>
                                      {status}
                                    </SelectItem>
                                  ),
                                )}
                              </SelectContent>
                            </Select>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Equipment Required
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {procedure.equipmentRequired.length} items needed.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {procedure.equipmentRequired.length > 0 ? (
                procedure.equipmentRequired.map((equipment, index) => (
                  <Badge
                    key={`${equipment.label}-${index}`}
                    variant="outline"
                    className="text-xs border-gray-200 dark:border-zinc-700 px-2.5 py-1"
                  >
                    {equipment.label}
                    {equipment.quantity > 1 ? ` x${equipment.quantity}` : ""}
                  </Badge>
                ))
              ) : (
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  No equipment added
                </span>
              )}
            </div>
          </div>

          {procedure.materialsRequired.length > 0 && (
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  Materials & Consumables
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {procedure.materialsRequired.length} items · Est.{" "}
                  {formatCurrency(procedure.estimatedMaterialsCost)}
                </p>
              </div>
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                <div className="grid grid-cols-[1fr_100px_80px_80px_100px] gap-0 bg-gray-50 dark:bg-zinc-900 text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider">
                  <div className="px-3 py-2">Item</div>
                  <div className="px-3 py-2">Category</div>
                  <div className="px-3 py-2 text-right">Qty</div>
                  <div className="px-3 py-2">Unit</div>
                  <div className="px-3 py-2 text-right">Cost</div>
                </div>
                {procedure.materialsRequired.map((material) => (
                  <div
                    key={`${material.name}-${material.unit}`}
                    className="grid grid-cols-[1fr_100px_80px_80px_100px] gap-0 border-t border-gray-100 dark:border-zinc-800/50"
                  >
                    <div className="px-3 py-2.5">
                      <p
                        className="text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {material.name}
                      </p>
                      {toOptionalText(material.notes) && (
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                          {toOptionalText(material.notes)}
                        </p>
                      )}
                    </div>
                    <div className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className="text-[0.625rem] border-0 px-1.5"
                        style={{
                          backgroundColor:
                            material.category === "Implant"
                              ? "rgba(139,92,246,0.12)"
                              : material.category === "Medicine"
                                ? "rgba(16,185,129,0.12)"
                                : material.category === "Consumable"
                                  ? "color-mix(in srgb, var(--brand-primary) 12%, transparent)"
                                  : "rgba(107,114,128,0.12)",
                          color:
                            material.category === "Implant"
                              ? "#8b5cf6"
                              : material.category === "Medicine"
                                ? "#10b981"
                                : material.category === "Consumable"
                                  ? "var(--brand-primary)"
                                  : "#6b7280",
                        }}
                      >
                        {material.category}
                      </Badge>
                    </div>
                    <div className="px-3 py-2.5 text-right">
                      <span
                        className="text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {material.quantity}
                      </span>
                    </div>
                    <div className="px-3 py-2.5">
                      <span className="text-xs text-gray-500 dark:text-zinc-400">
                        {material.unit}
                      </span>
                    </div>
                    <div className="px-3 py-2.5 text-right">
                      <span
                        className="text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {formatCurrency(material.quantity * material.unitCost)}
                      </span>
                    </div>
                  </div>
                ))}
                <div className="grid grid-cols-[1fr_100px_80px_80px_100px] gap-0 border-t border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                  <div className="px-3 py-2.5 col-span-4">
                    <span
                      className="text-xs text-gray-600 dark:text-zinc-400"
                      style={{ fontWeight: 600 }}
                    >
                      Total Estimated Materials Cost
                    </span>
                  </div>
                  <div className="px-3 py-2.5 text-right">
                    <span
                      className="text-xs"
                      style={{ fontWeight: 700, color: "var(--brand-primary)" }}
                    >
                      {formatCurrency(procedure.estimatedMaterialsCost)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Pre-Op Checklist
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {procedure.preOpChecklist.length} items to verify.
              </p>
            </div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {procedure.preOpChecklist.length > 0 ? (
                procedure.preOpChecklist.map((item, index) => (
                  <div
                    key={`${item}-${index}`}
                    className="flex items-center gap-2.5 px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-gray-300 dark:text-zinc-600 shrink-0" />
                    <span className="text-xs text-gray-700 dark:text-zinc-300">
                      {item}
                    </span>
                  </div>
                ))
              ) : (
                <div className="px-3 py-3 text-xs text-gray-500 dark:text-zinc-400">
                  No checklist items added
                </div>
              )}
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Post-Op Instructions
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {procedure.postOpInstructions.length} instructions for recovery.
              </p>
            </div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {procedure.postOpInstructions.length > 0 ? (
                procedure.postOpInstructions.map((instruction, index) => (
                  <div
                    key={`${instruction}-${index}`}
                    className="flex items-start gap-2.5 px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                  >
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5 w-4 text-center shrink-0">
                      {index + 1}.
                    </span>
                    <span className="text-xs text-gray-700 dark:text-zinc-300">
                      {instruction}
                    </span>
                  </div>
                ))
              ) : (
                <div className="px-3 py-3 text-xs text-gray-500 dark:text-zinc-400">
                  No post-op instructions added
                </div>
              )}
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Catalog Statistics
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Snapshot information derived from this catalog record.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                {
                  label: "Equipment",
                  value: String(procedure.equipmentCount),
                },
                {
                  label: "Materials",
                  value: String(procedure.materialsCount),
                },
                {
                  label: "Checklist",
                  value: String(procedure.preOpChecklistCount),
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800"
                >
                  <div
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {item.value}
                  </div>
                  <div
                    className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 500 }}
                  >
                    {item.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
