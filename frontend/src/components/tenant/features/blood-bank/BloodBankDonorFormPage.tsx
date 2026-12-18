"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { bloodBankDonorsService } from "@/services/blood-bank-donors.service";
import {
  BloodBankErrorBanner,
  BloodBankFormSection,
  RequiredMark,
} from "./blood-bank-ui";
import {
  BLOOD_GROUPS,
  mapServerErrorToField,
  todayLocalDate,
} from "./blood-bank.helpers";
import {
  DONOR_FORM_FIELDS,
  DONOR_GENDERS,
  donorFormSchema,
  donorValuesFromPatient,
  emptyDonorFormValues,
  toDonorPayload,
  type DonorFormValues,
} from "./donor.validation";
import { BloodBankDonorPatientLink } from "./BloodBankDonorPatientLink";

const LABEL = "text-xs font-medium text-gray-900 dark:text-white mb-2 block";

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="mt-1 text-xs text-red-500">
      {message}
    </p>
  ) : null;
}

export function BloodBankDonorFormPage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEdit = Boolean(id);
  const [loading, setLoading] = useState(isEdit);
  const [donorNumber, setDonorNumber] = useState<string | null>(null);
  const [linkedLabel, setLinkedLabel] = useState<string | null>(null);
  const [bloodGroupLockedMessage, setBloodGroupLockedMessage] = useState<
    string | null
  >(null);
  const [originalBloodGroup, setOriginalBloodGroup] = useState("");

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<DonorFormValues>({
    resolver: zodResolver(donorFormSchema),
    defaultValues: emptyDonorFormValues,
  });

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const load = async () => {
      try {
        const [donor, history] = await Promise.all([
          bloodBankDonorsService.get(id),
          bloodBankDonorsService.history(id),
        ]);
        if (cancelled) return;
        reset({
          patientId: typeof donor.patientId === "string" ? donor.patientId : "",
          fullName: donor.fullName,
          dateOfBirth: donor.dateOfBirth,
          gender: donor.gender,
          bloodGroup: donor.bloodGroup,
          contactNumber: donor.contactNumber ?? "",
          address: donor.address ?? "",
          notes: donor.notes ?? "",
        });
        setDonorNumber(donor.donorNumber);
        setOriginalBloodGroup(donor.bloodGroup);
        if (donor.patientId) setLinkedLabel("Linked patient");
        if (history.collections.length > 0) {
          setBloodGroupLockedMessage(
            "Blood group cannot be changed once the donor has collections.",
          );
        }
      } catch (error) {
        if (cancelled) return;
        toast.error(error instanceof Error ? error.message : "Failed to load donor");
        navigateTo("/blood-bank/donors", { replace: true });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, navigateTo, reset]);

  const onSubmit = async (values: DonorFormValues) => {
    const payload = toDonorPayload(values);
    try {
      if (id) {
        const updatePayload = { ...payload };
        delete updatePayload.patientId;
        const updated = await bloodBankDonorsService.update(id, updatePayload);
        toast.success(`Donor ${updated.donorNumber} updated`);
        navigateTo(`/blood-bank/donors/${updated.id}`, { replace: true });
        return;
      }
      const created = await bloodBankDonorsService.create(payload);
      toast.success(`Donor ${created.donorNumber} registered`);
      navigateTo(`/blood-bank/donors/${created.id}`, { replace: true });
    } catch (error) {
      const { field, message } = mapServerErrorToField(
        error,
        DONOR_FORM_FIELDS,
        "Failed to save donor",
      );
      if (field === "bloodGroup" && isEdit) {
        setBloodGroupLockedMessage(message);
        setValue("bloodGroup", originalBloodGroup);
      }
      setError(field === "root" ? "root" : field, { type: "server", message });
      toast.error(message);
    }
  };

  if (loading) {
    return (
      <div className="px-4 pt-4 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const title = isEdit ? `Edit donor ${donorNumber ?? ""}`.trim() : "Add donor";

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Donors", onClick: () => navigateTo("/blood-bank/donors") },
          { label: isEdit ? "Edit" : "Add" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        showBack
        onBack={() => navigateTo("/blood-bank/donors")}
      />

      <div className="px-4 pt-4 pb-6">
        <form
          noValidate
          onSubmit={handleSubmit(onSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden"
        >
          {errors.root?.message ? (
            <div className="px-4 md:px-6 pt-4">
              <BloodBankErrorBanner message={errors.root.message} />
            </div>
          ) : null}

          {!isEdit ? (
            <BloodBankFormSection
              title="Link to patient"
              description="Optional. Pick an existing patient to prefill the details below; everything stays editable."
            >
              <Controller
                control={control}
                name="patientId"
                render={() => (
                  <BloodBankDonorPatientLink
                    linkedLabel={linkedLabel}
                    disabled={isSubmitting}
                    onPick={(patient) => {
                      const prefill = donorValuesFromPatient(patient);
                      (Object.keys(prefill) as Array<keyof typeof prefill>).forEach(
                        (key) =>
                          setValue(key, prefill[key], {
                            shouldValidate: false,
                            shouldDirty: true,
                          }),
                      );
                      setLinkedLabel(`${patient.patientNumber} · ${patient.name}`);
                    }}
                    onClear={() => {
                      setValue("patientId", "");
                      setLinkedLabel(null);
                    }}
                  />
                )}
              />
            </BloodBankFormSection>
          ) : null}

          <BloodBankFormSection
            title="Donor details"
            description="Identity and blood group as recorded at registration."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <Label htmlFor="donor-fullName" className={LABEL}>
                  Full name <RequiredMark />
                </Label>
                <Input id="donor-fullName" maxLength={160} {...register("fullName")} />
                <FieldError message={errors.fullName?.message} />
              </div>
              <div>
                <Label htmlFor="donor-dob" className={LABEL}>
                  Date of birth <RequiredMark />
                </Label>
                <Input
                  id="donor-dob"
                  type="date"
                  max={todayLocalDate()}
                  {...register("dateOfBirth")}
                />
                <FieldError message={errors.dateOfBirth?.message} />
              </div>
              <div>
                <Label htmlFor="donor-gender" className={LABEL}>
                  Gender <RequiredMark />
                </Label>
                <Controller
                  control={control}
                  name="gender"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="donor-gender" ref={field.ref} className="w-full">
                        <SelectValue placeholder="Select gender" />
                      </SelectTrigger>
                      <SelectContent>
                        {DONOR_GENDERS.map((gender) => (
                          <SelectItem key={gender} value={gender}>
                            {gender}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError message={errors.gender?.message} />
              </div>
              <div>
                <Label htmlFor="donor-bloodGroup" className={LABEL}>
                  Blood group <RequiredMark />
                </Label>
                <Controller
                  control={control}
                  name="bloodGroup"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={bloodGroupLockedMessage !== null}
                    >
                      <SelectTrigger
                        id="donor-bloodGroup"
                        ref={field.ref}
                        className="w-full"
                      >
                        <SelectValue placeholder="Select blood group" />
                      </SelectTrigger>
                      <SelectContent>
                        {BLOOD_GROUPS.map((group) => (
                          <SelectItem key={group} value={group}>
                            {group}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {bloodGroupLockedMessage ? (
                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                    {bloodGroupLockedMessage}
                  </p>
                ) : null}
                <FieldError message={errors.bloodGroup?.message} />
              </div>
            </div>
          </BloodBankFormSection>

          <BloodBankFormSection
            title="Contact"
            description="Contact details are protected health information and are shown only on the donor profile."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="donor-contact" className={LABEL}>
                  Contact number
                </Label>
                <Input
                  id="donor-contact"
                  type="tel"
                  autoComplete="off"
                  maxLength={30}
                  {...register("contactNumber")}
                />
                <FieldError message={errors.contactNumber?.message} />
              </div>
              <div className="md:col-span-2">
                <Label htmlFor="donor-address" className={LABEL}>
                  Address
                </Label>
                <Textarea
                  id="donor-address"
                  rows={2}
                  maxLength={1000}
                  {...register("address")}
                />
                <FieldError message={errors.address?.message} />
              </div>
              <div className="md:col-span-2">
                <Label htmlFor="donor-notes" className={LABEL}>
                  Notes
                </Label>
                <Textarea
                  id="donor-notes"
                  rows={3}
                  maxLength={2000}
                  {...register("notes")}
                />
                <FieldError message={errors.notes?.message} />
              </div>
            </div>
          </BloodBankFormSection>

          <div className="flex justify-end gap-2 px-4 md:px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => navigateTo("/blood-bank/donors")}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Save className="w-4 h-4 mr-2" />
              )}
              {isEdit ? "Save changes" : "Register donor"}
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}
