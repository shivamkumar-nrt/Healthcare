"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCheck,
  CheckCircle2,
  Pencil,
  Send,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { departmentsService } from "@/services/departments.service";
import {
  bloodBankCrossMatchService,
  type BloodCrossMatch,
} from "@/services/blood-bank-crossmatch.service";
import {
  bloodBankRequestsService,
  type BloodRequest,
  type BloodRequestIssue,
} from "@/services/blood-bank-requests.service";
import {
  bloodBankReservationsService,
  type BloodReservation,
} from "@/services/blood-bank-reservations.service";
import {
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime, humanizeStatus, TONE_STYLES } from "./blood-bank.helpers";
import { useAuth } from "@/contexts/AuthContext";
import { useBankName, useMasterNames, useStaffNames } from "./BloodBankFlowLabels";
import {
  BloodBankRequestActionDialogs,
  type RequestWorkflowAction,
} from "./BloodBankRequestActionDialogs";
import { BloodBankRequestCrossMatchPanel } from "./BloodBankRequestCrossMatchPanel";
import { BloodBankRequestIssuesPanel } from "./BloodBankRequestIssuesPanel";
import { BloodBankRequestProgress } from "./BloodBankRequestProgress";
import { BloodBankRequestReservationPanel } from "./BloodBankRequestReservationPanel";
import { CROSSMATCH_PERMISSIONS } from "./crossmatch.helpers";
import {
  getRequestActions,
  requestProgress,
  requiredAtTone,
  type RequestRowAction,
} from "./request.helpers";
import { RESERVATION_PERMISSIONS } from "./reservation.helpers";

const HEADER_ACTIONS: Record<
  Exclude<RequestRowAction, "view">,
  { label: string; icon: typeof Pencil; variant: "primary" | "outline" }
> = {
  edit: { label: "Edit", icon: Pencil, variant: "outline" },
  submit: { label: "Submit", icon: Send, variant: "primary" },
  acknowledge: { label: "Acknowledge", icon: CheckCircle2, variant: "outline" },
  approve: { label: "Approve", icon: ThumbsUp, variant: "primary" },
  reject: { label: "Reject", icon: XCircle, variant: "outline" },
  cancel: { label: "Cancel request", icon: Ban, variant: "outline" },
  complete: { label: "Complete", icon: CheckCheck, variant: "primary" },
};

interface Related {
  crossMatches: BloodCrossMatch[];
  reservations: BloodReservation[];
  issues: BloodRequestIssue[];
}

export function BloodBankRequestDetailPage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const canCrossMatch = can(CROSSMATCH_PERMISSIONS.read);
  const canReservation = can(RESERVATION_PERMISSIONS.read);
  const canIssue = can("tenant:blood_bank.issue:read");
  const staffNames = useStaffNames();
  const componentNames = useMasterNames("COMPONENT");
  const priorityNames = useMasterNames("REQUEST_PRIORITY");
  const bankName = useBankName();

  const [request, setRequest] = useState<BloodRequest | null>(null);
  const [related, setRelated] = useState<Related>({ crossMatches: [], reservations: [], issues: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [relatedError, setRelatedError] = useState<string | null>(null);
  const [departmentName, setDepartmentName] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    action: RequestWorkflowAction;
    request: BloodRequest;
  } | null>(null);
  const [now] = useState(() => new Date());

  const loadRelated = useCallback(async () => {
    setRelatedError(null);
    const [crossMatches, reservations, issues] = await Promise.allSettled([
      canCrossMatch ? bloodBankCrossMatchService.listForRequest(id) : Promise.resolve(null),
      canReservation ? bloodBankReservationsService.listForRequest(id) : Promise.resolve(null),
      canIssue ? bloodBankRequestsService.listIssues(id) : Promise.resolve(null),
    ]);
    const failure = [crossMatches, reservations, issues].find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (failure) {
      setRelatedError(
        failure.reason instanceof Error ? failure.reason.message : "Failed to load request activity",
      );
    }
    setRelated({
      crossMatches: crossMatches.status === "fulfilled" ? (crossMatches.value?.data ?? []) : [],
      reservations: reservations.status === "fulfilled" ? (reservations.value?.data ?? []) : [],
      issues: issues.status === "fulfilled" ? (issues.value?.data ?? []) : [],
    });
  }, [id, canCrossMatch, canReservation, canIssue]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRequest(await bloodBankRequestsService.get(id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load request");
    } finally {
      setLoading(false);
    }
    await loadRelated();
  }, [id, loadRelated]);

  useEffect(() => {
    void load();
  }, [load]);

  const departmentId = request?.departmentId ?? null;
  useEffect(() => {
    if (!departmentId) return;
    let cancelled = false;
    departmentsService
      .getDepartmentOptions()
      .then((rows) => {
        if (!cancelled) setDepartmentName(rows.find((row) => row.id === departmentId)?.name ?? null);
      })
      .catch(() => {
        // Name is cosmetic; the field shows a dash.
      });
    return () => {
      cancelled = true;
    };
  }, [departmentId]);

  const progress = useMemo(
    () =>
      request
        ? requestProgress({
            quantity: request.quantity,
            fulfilledQuantity: request.fulfilledQuantity,
            activeReservations: related.reservations.filter((row) => row.status === "ACTIVE").length,
          })
        : null,
    [request, related.reservations],
  );

  const headerActions = request
    ? getRequestActions(request.status, can, request.requestedByUserId === user?.id)
        .filter((action): action is Exclude<RequestRowAction, "view"> => action !== "view")
        .map((action) => ({
          label: HEADER_ACTIONS[action].label,
          icon: HEADER_ACTIONS[action].icon,
          variant: HEADER_ACTIONS[action].variant,
          onClick: () => {
            if (action === "edit") navigateTo(`/blood-bank/requests/${request.id}/edit`);
            else setPending({ action, request });
          },
        }))
    : [];

  const tone = request ? requiredAtTone(request.requiredAt, request.status, now) : "neutral";

  return (
    <>
      <PageHeader
        title={request ? `Request ${request.requestNumber}` : "Blood request"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Requests", onClick: () => navigateTo("/blood-bank/requests") },
          { label: request?.requestNumber ?? "Details" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        showBack
        onBack={() => navigateTo("/blood-bank/requests")}
        onReload={() => load()}
        isReloading={loading}
        reloadTooltip="Refresh request"
        actions={headerActions}
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        {error ? <BloodBankErrorBanner message={error} /> : null}
        {loading && !request ? (
          <div className="space-y-4">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : null}

        {request && progress ? (
          <>
            <Card className="p-4 md:p-6 space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <BloodBankStatusBadge status={request.status} />
                <BloodGroupBadge group={request.bloodGroup} />
                <span className="text-sm text-gray-700 dark:text-zinc-300">
                  {componentNames[request.componentCode] ?? request.componentCode} ·{" "}
                  {request.quantity} {request.quantity === 1 ? "unit" : "units"}
                </span>
              </div>
              <BloodBankRequestProgress progress={progress} />
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                <BloodBankField
                  label="Patient"
                  value={
                    request.patient
                      ? `${request.patient.fullName} (${request.patient.patientNumber})`
                      : "—"
                  }
                />
                <BloodBankField
                  label="Encounter"
                  value={
                    request.encounterType
                      ? `${request.encounterType}${request.encounterId ? ` · ${request.encounterId}` : ""}`
                      : "—"
                  }
                />
                <BloodBankField label="Department" value={departmentName ?? "—"} />
                <BloodBankField
                  label="Ward / bed"
                  value={[request.wardName, request.bedLabel].filter(Boolean).join(" / ") || "—"}
                />
                <BloodBankField
                  label="Doctor"
                  value={request.doctorUserId ? (staffNames[request.doctorUserId] ?? "—") : "—"}
                />
                <BloodBankField
                  label="Priority"
                  value={priorityNames[request.priority] ?? humanizeStatus(request.priority)}
                />
                <BloodBankField
                  label="Required at"
                  value={
                    <span
                      style={tone === "neutral" ? undefined : { color: TONE_STYLES[tone].color }}
                    >
                      {formatDateTime(request.requiredAt)}
                      {tone === "danger" ? " (overdue)" : ""}
                    </span>
                  }
                />
                <BloodBankField
                  label="Blood bank"
                  value={request.bloodBankId ? (bankName(request.bloodBankId) ?? "—") : "Any"}
                />
                <BloodBankField label="Created" value={formatDateTime(request.createdAt)} />
                <BloodBankField label="Approved at" value={formatDateTime(request.approvedAt)} />
                <div className="col-span-2">
                  <BloodBankField label="Clinical indication" value={request.clinicalIndication ?? "—"} />
                </div>
                <div className="col-span-2">
                  <BloodBankField label="Notes" value={request.notes ?? "—"} />
                </div>
                {request.decisionReason ? (
                  <div className="col-span-2">
                    <BloodBankField
                      label={request.status === "REJECTED" ? "Rejection reason" : "Decision reason"}
                      value={request.decisionReason}
                    />
                  </div>
                ) : null}
              </div>
            </Card>

            {relatedError ? <BloodBankErrorBanner message={relatedError} /> : null}

            {canCrossMatch ? (
              <BloodBankRequestCrossMatchPanel
                request={request}
                crossMatches={related.crossMatches}
                reservations={related.reservations}
                onChanged={() => void load()}
              />
            ) : null}
            {canReservation ? (
              <BloodBankRequestReservationPanel
                request={request}
                reservations={related.reservations}
                onChanged={() => void load()}
              />
            ) : null}
            {canIssue ? (
              <BloodBankRequestIssuesPanel request={request} issues={related.issues} />
            ) : null}
          </>
        ) : null}
      </div>

      <BloodBankRequestActionDialogs
        pending={pending}
        onClose={() => setPending(null)}
        onDone={(updated) => {
          setPending(null);
          setRequest(updated);
          void loadRelated();
        }}
      />
    </>
  );
}
