"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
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
  type BloodBankAssessment,
  type BloodBankCollection,
  type BloodBankDonorEligibilityCheck,
} from "@/services/blood-bank-collections.service";
import { bloodBankTestingService } from "@/services/blood-bank-testing.service";
import {
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  RequiredMark,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import {
  assessmentStepGate,
  COLLECTION_STEPS,
  donorStepGate,
  toDateTimeLocal,
  usableAssessments,
} from "./collection.helpers";
import { useBloodBankMasterLabel } from "./use-master-label";
import {
  collectionFormSchema,
  collectionStepFields,
  toCreateCollectionPayload,
  type CollectionFormValues,
} from "./collection.validation";
import { BloodBankDonorPicker } from "./BloodBankDonorPicker";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { BloodBankCollectionEligibilityPanel } from "./BloodBankCollectionEligibilityPanel";
import { BloodBankCollectionLabel } from "./BloodBankCollectionLabel";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-red-600 mt-1">{message}</p> : null;
}

function Stepper({ step }: { step: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {COLLECTION_STEPS.map((label, index) => {
        const done = index < step;
        const active = index === step;
        return (
          <li key={label} className="flex items-center gap-2 text-xs">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full border text-[0.6875rem] ${
                done
                  ? "bg-emerald-500 border-emerald-500 text-white"
                  : active
                    ? "border-primary text-primary"
                    : "border-gray-300 text-gray-400 dark:border-zinc-700"
              }`}
              style={{ fontWeight: 700 }}
            >
              {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
            </span>
            <span
              className={active ? "text-gray-900 dark:text-white" : "text-gray-500 dark:text-zinc-400"}
              style={{ fontWeight: active ? 600 : 400 }}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function BloodBankCollectionAddPage({
  initialDonorId = "",
}: {
  initialDonorId?: string;
}) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const donationTypeLabel = useBloodBankMasterLabel("DONATION_TYPE");
  const collectionTypeLabel = useBloodBankMasterLabel("COLLECTION_TYPE");

  const [step, setStep] = useState(0);
  const [eligibility, setEligibility] =
    useState<BloodBankDonorEligibilityCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  const [assessments, setAssessments] = useState<BloodBankAssessment[] | null>(null);
  const [assessmentError, setAssessmentError] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [collection, setCollection] = useState<BloodBankCollection | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [abortOpen, setAbortOpen] = useState(false);
  const checkId = useRef(0);

  const {
    register,
    control,
    watch,
    setValue,
    trigger,
    getValues,
    setFocus,
    formState: { errors },
  } = useForm<CollectionFormValues>({
    resolver: zodResolver(collectionFormSchema),
    defaultValues: {
      donorId: initialDonorId,
      bloodBankId: "",
      assessmentId: "",
      donationType: "",
      collectionType: "",
      volumeMl: "450",
      collectedAt: toDateTimeLocal(new Date()),
      equipmentReference: "",
      notes: "",
    },
  });

  const donorId = watch("donorId");
  const bloodBankId = watch("bloodBankId");
  const assessmentId = watch("assessmentId");

  // The moment a donor and bank are chosen, ask the server; the answer gates "Continue".
  useEffect(() => {
    setEligibility(null);
    setEligibilityError(null);
    setValue("assessmentId", "");
    setAssessments(null);
    if (!donorId || !bloodBankId) return;
    const current = ++checkId.current;
    setChecking(true);
    bloodBankCollectionsService
      .eligibilityCheck(donorId, { bloodBankId })
      .then((result) => {
        if (current === checkId.current) setEligibility(result);
      })
      .catch((error: unknown) => {
        if (current !== checkId.current) return;
        const message =
          error instanceof Error ? error.message : "Eligibility check failed";
        setEligibilityError(message);
        toast.error(message);
      })
      .finally(() => {
        if (current === checkId.current) setChecking(false);
      });
  }, [donorId, bloodBankId, setValue]);

  const loadAssessments = useCallback(async () => {
    setAssessmentError(null);
    setAssessments(null);
    try {
      const [list, validityHours] = await Promise.all([
        bloodBankCollectionsService.listEligibleAssessments(getValues("donorId")),
        bloodBankTestingService
          .getSettings()
          .then((settings) => settings.assessmentValidityHours)
          .catch(() => null),
      ]);
      setAssessments(
        usableAssessments(
          list.data.filter((a) => a.bloodBankId === getValues("bloodBankId")),
          validityHours,
          new Date(),
        ),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load assessments";
      setAssessmentError(message);
      toast.error(message);
    }
  }, [getValues]);

  const donorGate = donorStepGate({
    donorId,
    bloodBankId,
    eligibility,
    checking,
  });
  const assessmentGate = assessmentStepGate(assessmentId, assessments ?? []);

  const goNext = async () => {
    setStepError(null);
    if (step === 0) {
      if (!donorGate.canContinue) return;
      setStep(1);
      void loadAssessments();
      return;
    }
    if (step === 1) {
      if (!assessmentGate.canContinue) return;
      setStep(2);
      return;
    }
    if (step === 2) {
      const ok = await trigger([...collectionStepFields[2]]);
      if (!ok) {
        const first = collectionStepFields[2].find(
          (field) => errors[field] || !getValues(field),
        );
        if (first) setFocus(first);
        return;
      }
      setStep(3);
    }
  };

  const createCollection = async () => {
    setStepError(null);
    const ok = await trigger();
    if (!ok) {
      toast.error("Please correct the highlighted fields");
      return;
    }
    setBusy(true);
    try {
      const created = await bloodBankCollectionsService.create(
        toCreateCollectionPayload(getValues(), user?.id),
      );
      setCollection(created);
      setStep(4);
      toast.success("Collection started");
    } catch (error) {
      // 409s (assessment already used, donor no longer eligible) keep the user here.
      const message =
        error instanceof Error ? error.message : "Failed to start collection";
      setStepError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const completeCollection = async () => {
    if (!collection) return;
    setBusy(true);
    setStepError(null);
    try {
      const done = await bloodBankCollectionsService.complete(collection.id);
      setCollection(done);
      setConfirmComplete(false);
      toast.success(`Collection completed. Unit ${done.unitNumber ?? ""} created`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to complete collection";
      setStepError(message);
      setConfirmComplete(false);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const completed = collection?.status === "COMPLETED";
  const aborted = collection?.status === "ABORTED";

  return (
    <>
      <PageHeader
        title="New collection"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Collections", onClick: () => navigateTo("/blood-bank/collections") },
          { label: "New" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        showBack
        onBack={() => navigateTo("/blood-bank/collections")}
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <Card className="p-4">
          <Stepper step={step} />
        </Card>

        <Card className="p-4 md:p-6 space-y-5">
          {step === 0 ? (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="donorId" className="text-xs">
                    Donor <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="donorId"
                    render={({ field }) => (
                      <BloodBankDonorPicker
                        id="donorId"
                        value={field.value}
                        onChange={(id) => field.onChange(id)}
                      />
                    )}
                  />
                  <FieldError message={errors.donorId?.message} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bloodBankId" className="text-xs">
                    Blood bank <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="bloodBankId"
                    render={({ field }) => (
                      <BloodBankBankSelect
                        id="bloodBankId"
                        value={field.value}
                        onChange={(id) => field.onChange(id)}
                      />
                    )}
                  />
                  <FieldError message={errors.bloodBankId?.message} />
                </div>
              </div>
              <BloodBankCollectionEligibilityPanel
                eligibility={eligibility}
                checking={checking}
                error={eligibilityError}
              />
              {!donorGate.canContinue && donorGate.reason && eligibility ? (
                <p className="text-xs text-red-600" role="status">
                  {donorGate.reason}
                </p>
              ) : null}
            </>
          ) : null}

          {step === 1 ? (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm" style={{ fontWeight: 600 }}>
                  Choose the eligibility assessment
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  A collection consumes one eligible, unexpired assessment.
                </p>
              </div>
              {assessmentError ? <BloodBankErrorBanner message={assessmentError} /> : null}
              {!assessments && !assessmentError ? <Skeleton className="h-20 w-full" /> : null}
              {assessments?.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm dark:border-amber-900/60 dark:bg-amber-950/30">
                  <p>{assessmentGate.reason}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => navigateTo(`/blood-bank/eligibility?donorId=${donorId}`)}
                  >
                    Open eligibility workspace
                  </Button>
                </div>
              ) : null}
              <div className="grid gap-2">
                {assessments?.map((assessment) => {
                  const selected = assessment.id === assessmentId;
                  return (
                    <button
                      key={assessment.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setValue("assessmentId", assessment.id, { shouldValidate: true })}
                      className={`flex items-center justify-between gap-3 rounded-lg border p-3 text-left ${
                        selected
                          ? "border-primary bg-primary/5"
                          : "border-gray-200 dark:border-zinc-800"
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm" style={{ fontWeight: 600 }}>
                          Assessed {formatDateTime(assessment.assessedAt)}
                        </div>
                        {assessment.notes ? (
                          <div className="text-xs text-gray-600 dark:text-zinc-400">
                            {assessment.notes}
                          </div>
                        ) : null}
                      </div>
                      <BloodBankStatusBadge status={assessment.status} />
                    </button>
                  );
                })}
              </div>
              <FieldError message={errors.assessmentId?.message} />
            </div>
          ) : null}

          {step === 2 ? (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Donation type</Label>
                <Controller
                  control={control}
                  name="donationType"
                  render={({ field }) => (
                    <BloodBankMasterSelect
                      type="DONATION_TYPE"
                      value={field.value}
                      onChange={(code) => field.onChange(code)}
                      allowNone
                    />
                  )}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Collection type</Label>
                <Controller
                  control={control}
                  name="collectionType"
                  render={({ field }) => (
                    <BloodBankMasterSelect
                      type="COLLECTION_TYPE"
                      value={field.value}
                      onChange={(code) => field.onChange(code)}
                      allowNone
                    />
                  )}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="volumeMl" className="text-xs">
                  Volume (mL) <RequiredMark />
                </Label>
                <Input
                  id="volumeMl"
                  inputMode="numeric"
                  className="h-9 text-sm"
                  aria-invalid={Boolean(errors.volumeMl)}
                  {...register("volumeMl")}
                />
                <FieldError message={errors.volumeMl?.message} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="collectedAt" className="text-xs">
                  Collected at <RequiredMark />
                </Label>
                <Input
                  id="collectedAt"
                  type="datetime-local"
                  className="h-9 text-sm"
                  max={toDateTimeLocal(new Date())}
                  aria-invalid={Boolean(errors.collectedAt)}
                  {...register("collectedAt")}
                />
                <FieldError message={errors.collectedAt?.message} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Collector</Label>
                <Input
                  className="h-9 text-sm"
                  value="Me (signed-in user)"
                  readOnly
                  disabled
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="equipmentReference" className="text-xs">
                  Equipment reference
                </Label>
                <Input
                  id="equipmentReference"
                  className="h-9 text-sm"
                  maxLength={120}
                  aria-invalid={Boolean(errors.equipmentReference)}
                  {...register("equipmentReference")}
                />
                <FieldError message={errors.equipmentReference?.message} />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="notes" className="text-xs">
                  Notes
                </Label>
                <Textarea
                  id="notes"
                  rows={3}
                  maxLength={2000}
                  aria-invalid={Boolean(errors.notes)}
                  {...register("notes")}
                />
                <FieldError message={errors.notes?.message} />
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm" style={{ fontWeight: 600 }}>
                  Review & create
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  Creating the collection starts it as In progress and consumes the
                  selected assessment. The unit number is generated when you complete it.
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <BloodBankField label="Donor" value={eligibility?.donorNumber} />
                <BloodBankField label="Volume" value={`${getValues("volumeMl")} mL`} />
                <BloodBankField label="Collected at" value={formatDateTime(getValues("collectedAt"))} />
                <BloodBankField label="Donation type" value={donationTypeLabel(getValues("donationType"))} />
                <BloodBankField label="Collection type" value={collectionTypeLabel(getValues("collectionType"))} />
                <BloodBankField label="Equipment" value={getValues("equipmentReference") || "—"} />
                <BloodBankField label="Notes" value={getValues("notes") || "—"} />
              </div>
            </div>
          ) : null}

          {step === 4 && collection ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-sm" style={{ fontWeight: 600 }}>
                  Collection {collection.collectionNumber}
                </h3>
                <BloodBankStatusBadge status={collection.status} />
              </div>
              {collection.status === "IN_PROGRESS" ? (
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  The collection is in progress. Complete it once the bag is filled to
                  generate the unit number and QR label, or abort it with a reason.
                </p>
              ) : null}
              {completed && collection.unitId ? (
                <div className="space-y-3">
                  <p className="text-sm text-emerald-700 dark:text-emerald-300" style={{ fontWeight: 600 }}>
                    Unit {collection.unitNumber} created.
                  </p>
                  <BloodBankCollectionLabel unitId={collection.unitId} />
                </div>
              ) : null}
              {aborted ? (
                <BloodBankErrorBanner
                  message={`Collection aborted${collection.abortReason ? `: ${collection.abortReason}` : "."}`}
                />
              ) : null}
            </div>
          ) : null}

          {stepError ? <BloodBankErrorBanner message={stepError} /> : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200 dark:border-zinc-800">
            <div>
              {step > 0 && step < 4 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  disabled={busy}
                  onClick={() => {
                    setStepError(null);
                    setStep(step - 1);
                  }}
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {step <= 2 ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  disabled={
                    (step === 0 && !donorGate.canContinue) ||
                    (step === 1 && !assessmentGate.canContinue)
                  }
                  onClick={() => void goNext()}
                >
                  Continue <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : null}
              {step === 3 ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  disabled={busy}
                  onClick={() => void createCollection()}
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Create collection
                </Button>
              ) : null}
              {step === 4 &&
              collection?.status === "IN_PROGRESS" &&
              can("tenant:blood_bank.collection:update") ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setAbortOpen(true)}
                  >
                    Abort
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmComplete(true)}
                  >
                    Complete collection
                  </Button>
                </>
              ) : null}
              {step === 4 && collection && collection.status !== "IN_PROGRESS" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigateTo(`/blood-bank/collections/${collection.id}`)}
                >
                  View collection
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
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
            <Button type="button" disabled={busy} onClick={() => void completeCollection()} className="gap-1.5">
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
            const aborted = await bloodBankCollectionsService.abort(collection.id, reason);
            setCollection(aborted);
            toast.success("Collection aborted");
          }}
        />
      ) : null}
    </>
  );
}
