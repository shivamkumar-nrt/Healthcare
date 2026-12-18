"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, Edit, FlaskConical } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bloodBankDonorsService,
  type BloodBankDonorDetail,
  type BloodBankDonorHistory,
} from "@/services/blood-bank-donors.service";
import {
  BloodBankErrorBanner,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDate } from "./blood-bank.helpers";
import { BloodBankDonorEligibilityBanner } from "./BloodBankDonorEligibilityBanner";
import { BloodBankDonorHistoryTabs } from "./BloodBankDonorHistoryTabs";
import { RecordScreeningDialog } from "./BloodBankScreeningDialogs";
import { BloodBankAssessmentDialog } from "./BloodBankAssessmentDialog";

function HeaderFact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
        {label}
      </div>
      <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
        {value}
      </div>
    </div>
  );
}

export function BloodBankDonorProfilePage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const canUpdate = can("tenant:blood_bank.donor:update");
  const canScreen = can("tenant:blood_bank.screening:create");
  const canAssess = can("tenant:blood_bank.eligibility:create");

  const [donor, setDonor] = useState<BloodBankDonorDetail | null>(null);
  const [history, setHistory] = useState<BloodBankDonorHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [screeningOpen, setScreeningOpen] = useState(false);
  const [assessmentOpen, setAssessmentOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [donorResponse, historyResponse] = await Promise.all([
        bloodBankDonorsService.get(id),
        bloodBankDonorsService.history(id),
      ]);
      setDonor(donorResponse);
      setHistory(historyResponse);
      setError(null);
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Failed to load donor";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const actions = [
    ...(canScreen
      ? [
          {
            label: "Record screening",
            icon: FlaskConical,
            onClick: () => setScreeningOpen(true),
            variant: "outline" as const,
            disabled: !donor,
          },
        ]
      : []),
    ...(canAssess
      ? [
          {
            label: "Assess eligibility",
            icon: ClipboardCheck,
            onClick: () => setAssessmentOpen(true),
            variant: "outline" as const,
            disabled: !donor,
          },
        ]
      : []),
    ...(canUpdate
      ? [
          {
            label: "Edit",
            icon: Edit,
            onClick: () => navigateTo(`/blood-bank/donors/${id}/edit`),
            variant: "primary" as const,
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={donor ? donor.fullName : "Donor"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Donors", onClick: () => navigateTo("/blood-bank/donors") },
          { label: donor?.donorNumber ?? "Profile" },
        ]}
        actions={actions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void load()}
        isReloading={loading}
        reloadTooltip="Refresh donor"
        showBack
        onBack={() => navigateTo("/blood-bank/donors")}
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        {error && !donor ? <BloodBankErrorBanner message={error} /> : null}

        {loading && !donor ? (
          <div className="space-y-4">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : null}

        {donor ? (
          <>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
              <div className="flex items-center gap-3">
                <BloodGroupBadge group={donor.bloodGroup} />
                <div>
                  <div className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                    {donor.fullName}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {donor.donorNumber}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <BloodBankStatusBadge status={donor.status} />
                <BloodBankStatusBadge status={donor.eligibilityStatus} />
              </div>
              <HeaderFact label="Last donation" value={formatDate(donor.lastDonationDate)} />
              <HeaderFact label="Next eligible" value={formatDate(donor.nextEligibleDate)} />
              <HeaderFact label="Total donations" value={String(donor.totalDonations)} />
            </div>

            <BloodBankDonorEligibilityBanner donorId={id} refreshKey={refreshKey} />

            {history ? <BloodBankDonorHistoryTabs donor={donor} history={history} /> : null}
          </>
        ) : null}
      </div>

      <RecordScreeningDialog
        open={screeningOpen}
        onOpenChange={setScreeningOpen}
        presetDonorId={id}
        onSaved={() => void load()}
      />
      <BloodBankAssessmentDialog
        open={assessmentOpen}
        onOpenChange={setAssessmentOpen}
        presetDonorId={id}
        onSaved={() => void load()}
      />
    </>
  );
}
