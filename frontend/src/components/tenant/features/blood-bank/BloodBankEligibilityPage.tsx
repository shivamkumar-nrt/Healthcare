"use client";

import { useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BloodBankEmptyState, useBloodBankCan } from "./blood-bank-ui";
import { BloodBankScreeningsTab } from "./BloodBankScreeningsTab";
import { BloodBankAssessmentsTab } from "./BloodBankAssessmentsTab";

export function BloodBankEligibilityPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const canScreenings = can("tenant:blood_bank.screening:read");
  const canAssessments = can("tenant:blood_bank.eligibility:read");
  const [chosenTab, setChosenTab] = useState<string | null>(null);
  const activeTab = chosenTab ?? (canScreenings ? "screenings" : "assessments");

  return (
    <>
      <PageHeader
        title="Donor Eligibility"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Eligibility" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className="px-4 pt-4 pb-6">
        {!canScreenings && !canAssessments ? (
          <BloodBankEmptyState
            title="No access"
            description="You do not have permission to view screenings or assessments."
          />
        ) : (
          <Tabs value={activeTab} onValueChange={setChosenTab} className="space-y-4">
            <TabsList>
              {canScreenings ? (
                <TabsTrigger value="screenings">Screenings</TabsTrigger>
              ) : null}
              {canAssessments ? (
                <TabsTrigger value="assessments">Assessments</TabsTrigger>
              ) : null}
            </TabsList>
            {canAssessments ? (
              <TabsContent value="assessments">
                <BloodBankAssessmentsTab />
              </TabsContent>
            ) : null}
            {canScreenings ? (
              <TabsContent value="screenings">
                <BloodBankScreeningsTab />
              </TabsContent>
            ) : null}
          </Tabs>
        )}
      </div>
    </>
  );
}
