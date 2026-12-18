"use client";

import { useEffect, useState } from "react";
import { Loader2, Play } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { bloodBankLookupService } from "@/services/blood-bank-donors.service";
import { BloodBankErrorBanner, useBloodBankCan } from "./blood-bank-ui";
import { useEligibilityCheck } from "./use-eligibility-check";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { BloodBankEligibilityPanel } from "./BloodBankEligibilityPanel";

/**
 * Prominent eligibility banner for the donor profile. The check depends on the
 * blood bank (and optionally the donation type), so those are chosen here; a
 * sole active bank is picked automatically.
 */
export function BloodBankDonorEligibilityBanner({
  donorId,
  refreshKey,
}: {
  donorId: string;
  refreshKey: number;
}) {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const canCollect = can("tenant:blood_bank.collection:create");
  const [bloodBankId, setBloodBankId] = useState("");
  const [donationType, setDonationType] = useState("");

  useEffect(() => {
    let cancelled = false;
    bloodBankLookupService
      .listBanks()
      .then((response) => {
        if (!cancelled && response.data.length === 1) {
          setBloodBankId((current) => current || response.data[0].id);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const { check, loading, error } = useEligibilityCheck(
    donorId,
    bloodBankId,
    donationType,
    refreshKey,
  );

  return (
    <section aria-label="Donor eligibility" className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
        <div>
          <Label className="mb-1.5 block text-xs text-gray-600 dark:text-zinc-400">
            Blood bank
          </Label>
          <BloodBankBankSelect
            value={bloodBankId}
            onChange={(id) => setBloodBankId(id)}
            placeholder="Choose blood bank"
          />
        </div>
        <div>
          <Label className="mb-1.5 block text-xs text-gray-600 dark:text-zinc-400">
            Donation type (optional)
          </Label>
          <BloodBankMasterSelect
            type="DONATION_TYPE"
            value={donationType}
            onChange={(code) => setDonationType(code)}
            allowNone
            placeholder="Default rule"
          />
        </div>
      </div>

      {!bloodBankId ? (
        <p className="rounded-lg border border-dashed border-gray-300 px-4 py-3 text-xs text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
          Choose a blood bank to check whether this donor can donate today.
        </p>
      ) : null}
      {bloodBankId && loading && !check ? (
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking eligibility...
        </div>
      ) : null}
      {error ? <BloodBankErrorBanner message={error} /> : null}
      {check ? (
        <BloodBankEligibilityPanel
          check={check}
          actions={
            check.allowed && canCollect ? (
              <Button
                type="button"
                size="sm"
                style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
                onClick={() =>
                  navigateTo(`/blood-bank/collections/add?donorId=${donorId}`)
                }
              >
                <Play className="mr-1.5 h-3.5 w-3.5" /> Start collection
              </Button>
            ) : null
          }
        />
      ) : null}
    </section>
  );
}
