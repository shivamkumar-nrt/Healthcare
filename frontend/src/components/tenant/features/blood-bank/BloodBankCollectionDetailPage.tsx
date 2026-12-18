"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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
  bloodBankCollectionsService,
  type BloodBankCollection,
} from "@/services/blood-bank-collections.service";
import {
  BloodBankDetailSection,
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime, formatVolume } from "./blood-bank.helpers";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import { useBloodBankMasterLabel } from "./use-master-label";
import { BloodBankCollectionLabel } from "./BloodBankCollectionLabel";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";

export function BloodBankCollectionDetailPage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();
  const donationTypeLabel = useBloodBankMasterLabel("DONATION_TYPE");
  const collectionTypeLabel = useBloodBankMasterLabel("COLLECTION_TYPE");

  const [collection, setCollection] = useState<BloodBankCollection | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [abortOpen, setAbortOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCollection(await bloodBankCollectionsService.get(id));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load collection";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const complete = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const done = await bloodBankCollectionsService.complete(id);
      setCollection(done);
      toast.success(`Collection completed. Unit ${done.unitNumber ?? ""} created`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to complete collection";
      setActionError(message);
      toast.error(message);
    } finally {
      setBusy(false);
      setConfirmComplete(false);
    }
  };

  const canUpdate = can("tenant:blood_bank.collection:update");

  return (
    <>
      <PageHeader
        title={collection ? `Collection ${collection.collectionNumber}` : "Collection"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Collections", onClick: () => navigateTo("/blood-bank/collections") },
          { label: collection?.collectionNumber ?? "Details" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        showBack
        onBack={() => navigateTo("/blood-bank/collections")}
        onReload={() => load()}
        isReloading={loading}
        reloadTooltip="Refresh collection"
        actions={
          collection?.status === "IN_PROGRESS" && canUpdate
            ? [
                {
                  label: "Abort",
                  onClick: () => setAbortOpen(true),
                  variant: "outline" as const,
                },
                {
                  label: "Complete collection",
                  onClick: () => setConfirmComplete(true),
                  variant: "primary" as const,
                },
              ]
            : []
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        {error ? <BloodBankErrorBanner message={error} /> : null}
        {actionError ? <BloodBankErrorBanner message={actionError} /> : null}
        {loading && !collection ? (
          <Skeleton className="h-64 w-full" />
        ) : collection ? (
          <Card className="overflow-hidden">
            <BloodBankDetailSection title="Summary" description="Collection status and donor reference.">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <BloodBankField label="Status" value={<BloodBankStatusBadge status={collection.status} />} />
                <BloodBankField label="Collection number" value={collection.collectionNumber} />
                <BloodBankField label="Donor" value={collection.donorNumber ?? "—"} />
                <BloodBankField label="Blood group" value={<BloodGroupBadge group={collection.bloodGroup} />} />
                <BloodBankField label="Blood bank" value={bankNames[collection.bloodBankId] ?? "—"} />
                <BloodBankField label="Volume" value={formatVolume(collection.volumeMl)} />
                <BloodBankField label="Collected at" value={formatDateTime(collection.collectedAt)} />
                <BloodBankField
                  label="Collector"
                  value={collection.collectorUserId === user?.id ? "You" : "Staff member"}
                />
              </div>
            </BloodBankDetailSection>
            <BloodBankDetailSection title="Collection details">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <BloodBankField label="Donation type" value={donationTypeLabel(collection.donationType)} />
                <BloodBankField label="Collection type" value={collectionTypeLabel(collection.collectionType)} />
                <BloodBankField label="Equipment reference" value={collection.equipmentReference ?? "—"} />
                <BloodBankField label="Created" value={formatDateTime(collection.createdAt)} />
                <div className="col-span-2 md:col-span-4">
                  <BloodBankField label="Notes" value={collection.notes ?? "—"} />
                </div>
                {collection.status === "ABORTED" ? (
                  <div className="col-span-2 md:col-span-4">
                    <BloodBankErrorBanner
                      message={`Aborted${collection.abortReason ? `: ${collection.abortReason}` : "."}`}
                    />
                  </div>
                ) : null}
              </div>
            </BloodBankDetailSection>
            <BloodBankDetailSection
              title="Blood unit"
              description="The unit is created when the collection is completed."
            >
              {collection.unitId ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span style={{ fontWeight: 600 }}>{collection.unitNumber}</span>
                    {can("tenant:blood_bank.inventory:read") ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => navigateTo(`/blood-bank/inventory/units/${collection.unitId}`)}
                      >
                        View unit
                      </Button>
                    ) : null}
                  </div>
                  <BloodBankCollectionLabel unitId={collection.unitId} />
                </div>
              ) : (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  No unit yet.
                </p>
              )}
            </BloodBankDetailSection>
          </Card>
        ) : null}
      </div>

      <AlertDialog open={confirmComplete} onOpenChange={(open) => !busy && setConfirmComplete(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Complete this collection?</AlertDialogTitle>
            <AlertDialogDescription>
              This generates the blood unit with its unit number and QR token and
              starts mandatory testing. It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={busy} onClick={() => void complete()} className="gap-1.5">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Complete collection
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {collection ? (
        <BloodBankCollectionReasonDialog
          open={abortOpen}
          onOpenChange={setAbortOpen}
          title={`Abort collection ${collection.collectionNumber}?`}
          description="The assessment is released so the donor can be collected again. A reason is required."
          confirmLabel="Abort collection"
          onConfirm={async (reason) => {
            setCollection(await bloodBankCollectionsService.abort(id, reason));
            toast.success("Collection aborted");
          }}
        />
      ) : null}
    </>
  );
}
