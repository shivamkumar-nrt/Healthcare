"use client";

import { useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getTodayIsoDate } from "@/lib/iso-date";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import { createPatient } from "@/services/patients.service";
import {
  EMPTY_FAMILY_DECISION,
  FamilyOnNumberPanel,
  familyDecisionError,
  useFamilyOnNumber,
  type FamilyDecision,
} from "@/components/tenant/features/patients/family-on-number";

// Radix Dialog portals to document.body, outside the page's font wrapper, so
// the Poppins scope is re-applied on the dialog content (same as the reception
// wizard's other portalled surfaces).
const POPPINS_SCOPE = "[font-family:var(--font-poppins),system-ui,sans-serif]";

const GENDERS = ["Male", "Female", "Other"];

// The quick form asks only what registration actually requires (name, phone,
// gender, date of birth) plus an optional email, so reception can register and
// book in one pass; the full intake — concerns, history, consents — is filled
// later from the patient record or the full Add Patient page.
const quickPatientSchema = z.object({
  name: z.string().trim().min(1, "Full name is required"),
  phone: z.string().trim().min(1, "Phone number is required"),
  gender: z.string().trim().min(1, "Gender is required"),
  dateOfBirth: z
    .string()
    .trim()
    .min(1, "Date of birth is required")
    .refine((value) => value <= getTodayIsoDate(), {
      message: "Date of birth cannot be in the future",
    }),
  email: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || z.string().email().safeParse(value).success,
      "Enter a valid email address",
    ),
});

type QuickPatientValues = z.infer<typeof quickPatientSchema>;

export interface QuickAddedPatient {
  id: string;
  fullName: string;
  patientNumber: string;
  phone: string | null;
}

function mapServerError(
  message: string,
  setError: ReturnType<typeof useForm<QuickPatientValues>>["setError"],
) {
  const lowered = message.toLowerCase();

  if (lowered.includes("phone")) {
    setError("phone", { type: "server", message });
    return;
  }
  if (lowered.includes("email")) {
    setError("email", { type: "server", message });
    return;
  }
  setError("name", { type: "server", message });
}

export function QuickAddPatientDialog({
  open,
  onOpenChange,
  defaultName,
  defaultPhone,
  onCreated,
  fontVariableClass,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultName?: string;
  defaultPhone?: string;
  onCreated: (patient: QuickAddedPatient) => void;
  fontVariableClass?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          fontVariableClass,
          POPPINS_SCOPE,
          "flex max-h-[92vh] w-[min(560px,95vw)] max-w-none flex-col sm:max-w-none",
        )}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-white" />
            Add Patient
          </DialogTitle>
          <DialogDescription className="text-xs font-light sm:text-xs">
            Quick registration, without leaving the booking. Only name, phone,
            gender and date of birth are needed — the rest of the intake can be
            completed later from the patient record.
          </DialogDescription>
        </DialogHeader>

        {/* Mounted only while open, so every fresh open starts on a blank form
            and a seeded name or phone lands as the default — no reset effect. */}
        {open ? (
          <QuickAddPatientForm
            defaultName={defaultName}
            defaultPhone={defaultPhone}
            onOpenChange={onOpenChange}
            onCreated={onCreated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function QuickAddPatientForm({
  defaultName,
  defaultPhone,
  onOpenChange,
  onCreated,
}: {
  defaultName?: string;
  defaultPhone?: string;
  onOpenChange: (open: boolean) => void;
  onCreated: (patient: QuickAddedPatient) => void;
}) {
  const phoneCurrency = useTenantPhoneCurrency();
  const [familyDecision, setFamilyDecision] = useState<FamilyDecision>(
    EMPTY_FAMILY_DECISION,
  );
  const [familyError, setFamilyError] = useState<string | null>(null);
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<QuickPatientValues>({
    resolver: zodResolver(quickPatientSchema),
    // Seeded from whatever reception already typed in the search box — a
    // phone-looking query becomes the phone, anything else becomes the name.
    defaultValues: {
      name: defaultName ?? "",
      phone: defaultPhone
        ? formatPhoneForInput(defaultPhone, phoneCurrency)
        : "",
      gender: "",
      dateOfBirth: "",
      email: "",
    },
  });

  // One number can carry a whole family: whoever is already on it is shown
  // as it is typed, to pick, or to add a new member beside.
  const watchedPhone = useWatch({ control, name: "phone" });
  const watchedName = useWatch({ control, name: "name" });
  const phoneForApi =
    watchedPhone && isPhoneValidForCurrency(watchedPhone, phoneCurrency)
      ? normalizePhoneForApi(watchedPhone, phoneCurrency)
      : null;
  const { members: family } = useFamilyOnNumber(phoneForApi);

  const onSubmit = async (values: QuickPatientValues) => {
    if (!isPhoneValidForCurrency(values.phone, phoneCurrency)) {
      setError("phone", {
        type: "manual",
        message: "Enter a valid phone number",
      });
      return;
    }
    const familyProblem = familyDecisionError(family, familyDecision);
    if (familyProblem) {
      setFamilyError(familyProblem);
      return;
    }

    try {
      const patient = await createPatient({
        fullName: values.name.trim(),
        phone: normalizePhoneForApi(values.phone, phoneCurrency),
        ...(family.length > 0
          ? {
              registerAsFamilyMember: true,
              familyRelation: familyDecision.familyRelation,
            }
          : {}),
        gender: values.gender.trim() || undefined,
        dateOfBirth: values.dateOfBirth || undefined,
        email: values.email?.trim() || undefined,
      });
      toast.success(`Patient registered — ${patient.patientNumber}`);
      onOpenChange(false);
      onCreated({
        id: patient.id,
        fullName: patient.name,
        patientNumber: patient.patientNumber,
        phone: patient.phone || null,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to register patient";
      mapServerError(message, setError);
      toast.error(message);
    }
  };

  return (
    <>
      <form
        id="quick-add-patient-form"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
      >
        <QuickField label="Full name" required error={errors.name?.message}>
          <Input placeholder="e.g. Meera Nair" {...register("name")} />
        </QuickField>

        <div className="flex gap-2.5">
          <QuickField label="Phone" required error={errors.phone?.message}>
            <Controller
              control={control}
              name="phone"
              render={({ field }) => (
                <Input
                  inputMode="tel"
                  placeholder="98110 xxxxx"
                  value={field.value}
                  // The current value goes in too, so a key past the tenth
                  // digit is ignored instead of shifting the number along.
                  onChange={(event) =>
                    field.onChange(
                      formatPhoneForInput(
                        event.target.value,
                        phoneCurrency,
                        field.value,
                      ),
                    )
                  }
                  onBlur={field.onBlur}
                />
              )}
            />
          </QuickField>
          <QuickField label="Gender" required error={errors.gender?.message}>
            <Controller
              control={control}
              name="gender"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent hideSearch className={POPPINS_SCOPE}>
                    {GENDERS.map((gender) => (
                      <SelectItem key={gender} value={gender}>
                        {gender}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </QuickField>
        </div>

        <div className="flex gap-2.5">
          <QuickField
            label="Date of birth"
            required
            error={errors.dateOfBirth?.message}
          >
            <Input
              type="date"
              max={getTodayIsoDate()}
              {...register("dateOfBirth")}
            />
          </QuickField>
          <QuickField label="Email (optional)" error={errors.email?.message}>
            <Input
              type="email"
              placeholder="patient@email.com"
              {...register("email")}
            />
          </QuickField>
        </div>

        <FamilyOnNumberPanel
          members={family}
          newMemberName={watchedName ?? ""}
          decision={familyDecision}
          onDecisionChange={(next) => {
            setFamilyDecision(next);
            setFamilyError(null);
          }}
          onUseExisting={(member) => {
            toast.success(`Selected ${member.fullName} — ${member.patientNumber}`);
            onOpenChange(false);
            onCreated({
              id: member.id,
              fullName: member.fullName,
              patientNumber: member.patientNumber,
              phone: phoneForApi,
            });
          }}
          error={familyError}
        />
      </form>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form="quick-add-patient-form"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : null}
          Save &amp; continue
        </Button>
      </DialogFooter>
    </>
  );
}

function QuickField({
  label,
  required = false,
  error,
  children,
}: {
  label: string;
  /**
   * Marks the field the schema refuses to save without. The dialog said so
   * only after a failed save, as a red message under each field; the mark says
   * it before reception starts typing, as every other form here does.
   */
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex-1">
      <label className="mb-1 block text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
        {required ? (
          <>
            <span aria-hidden="true" className="ml-0.5 text-destructive">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        ) : null}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[0.6875rem] text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
