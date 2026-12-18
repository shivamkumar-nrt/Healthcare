"use client";

import { useEffect, useState } from "react";
import { Controller, useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, RotateCcw, Save } from "lucide-react";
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
import { branchesService, type BranchOption } from "@/services/branches.service";
import { bloodBankBanksService } from "@/services/blood-bank-banks.service";
import {
  BloodBankErrorBanner,
  BloodBankFormSection,
  RequiredMark,
} from "./blood-bank-ui";
import { mapServerErrorToField } from "./blood-bank.helpers";
import {
  BANKS_TAB_PATH,
  bankFormSchema,
  bankPath,
  bankToFormValues,
  emptyBankFormValues,
  toBankPayload,
  type BankFormValues,
} from "./banks.validation";

const NO_BRANCH = "__none__";
const SERVER_FIELDS = ["name", "email", "licenseNumber"] as const;

function focusFirstInvalid(errors: FieldErrors<BankFormValues>) {
  const first = Object.keys(errors)[0];
  if (first) document.getElementById(`bank-${first}`)?.focus();
}

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p className="mt-1 text-xs text-red-500">{message}</p>
  ) : null;
}

export function BloodBankBankFormPage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEdit = Boolean(id);
  const [loading, setLoading] = useState(isEdit);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [rootError, setRootError] = useState<string | null>(null);
  const [bankCode, setBankCode] = useState("");

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<BankFormValues>({
    resolver: zodResolver(bankFormSchema),
    defaultValues: emptyBankFormValues,
  });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [branchOptions, bank] = await Promise.all([
          branchesService.getBranchOptions().catch(() => [] as BranchOption[]),
          id ? bloodBankBanksService.get(id) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setBranches(branchOptions);
        if (bank) {
          setBankCode(bank.code);
          reset(bankToFormValues(bank));
        }
      } catch (error) {
        if (cancelled) return;
        toast.error(
          error instanceof Error ? error.message : "Failed to load blood bank",
        );
        navigateTo(BANKS_TAB_PATH, { replace: true });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, navigateTo, reset]);

  const onSubmit = async (values: BankFormValues) => {
    setRootError(null);
    const payload = toBankPayload(values);
    try {
      const saved =
        isEdit && id
          ? await bloodBankBanksService.update(id, payload)
          : await bloodBankBanksService.create(payload);
      toast.success(`${saved.name} ${isEdit ? "updated" : "created"}`);
      navigateTo(bankPath(saved.id), { replace: true });
    } catch (error) {
      const mapped = mapServerErrorToField(error, SERVER_FIELDS);
      if (mapped.field === "root") setRootError(mapped.message);
      else setError(mapped.field, { type: "server", message: mapped.message });
      toast.error(mapped.message);
    }
  };

  const submit = handleSubmit(onSubmit, focusFirstInvalid);

  if (loading) {
    return (
      <div className="space-y-4 px-4 pt-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={isEdit ? "Edit Blood Bank" : "Add Blood Bank"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Settings", onClick: () => navigateTo("/blood-bank/settings") },
          { label: "Blood Banks", onClick: () => navigateTo(BANKS_TAB_PATH) },
          { label: isEdit ? "Edit" : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: () => reset(),
            variant: "outline",
            disabled: isSubmitting,
          },
          {
            label: isEdit ? "Save Changes" : "Create Blood Bank",
            icon: isSubmitting ? Loader2 : Save,
            onClick: () => void submit(),
            variant: "primary",
            disabled: isSubmitting,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pb-4 pt-4">
        <form
          onSubmit={(event) => void submit(event)}
          noValidate
          className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
        >
          <BloodBankFormSection
            title="Identity"
            description={
              isEdit
                ? `Code ${bankCode} identifies this bank in reports and cannot be changed.`
                : "A code is generated automatically when you save."
            }
          >
            {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label htmlFor="bank-name" className="mb-2 block text-xs font-medium">
                  Name <RequiredMark />
                </Label>
                <Input
                  id="bank-name"
                  {...register("name")}
                  maxLength={160}
                  aria-invalid={Boolean(errors.name)}
                />
                <FieldError message={errors.name?.message} />
              </div>
              <div>
                <Label htmlFor="bank-branchId" className="mb-2 block text-xs font-medium">
                  Branch
                </Label>
                <Controller
                  control={control}
                  name="branchId"
                  render={({ field }) => (
                    <Select
                      value={field.value || NO_BRANCH}
                      onValueChange={(value) =>
                        field.onChange(value === NO_BRANCH ? "" : value)
                      }
                    >
                      <SelectTrigger id="bank-branchId">
                        <SelectValue placeholder="No branch" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_BRANCH}>No branch</SelectItem>
                        {branches
                          .filter((branch) => branch.isActive || branch.id === field.value)
                          .map((branch) => (
                            <SelectItem key={branch.id} value={branch.id}>
                              {branch.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div>
                <Label htmlFor="bank-licenseNumber" className="mb-2 block text-xs font-medium">
                  Licence number
                </Label>
                <Input
                  id="bank-licenseNumber"
                  {...register("licenseNumber")}
                  maxLength={120}
                />
                <FieldError message={errors.licenseNumber?.message} />
              </div>
            </div>
          </BloodBankFormSection>

          <BloodBankFormSection
            title="Location"
            description="Where donors and hospitals can find this blood bank."
          >
            <div>
              <Label htmlFor="bank-address" className="mb-2 block text-xs font-medium">
                Address
              </Label>
              <Textarea id="bank-address" rows={2} maxLength={1000} {...register("address")} />
              <FieldError message={errors.address?.message} />
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {(
                [
                  ["city", "City"],
                  ["state", "State"],
                  ["country", "Country"],
                ] as const
              ).map(([name, label]) => (
                <div key={name}>
                  <Label htmlFor={`bank-${name}`} className="mb-2 block text-xs font-medium">
                    {label}
                  </Label>
                  <Input id={`bank-${name}`} maxLength={100} {...register(name)} />
                  <FieldError message={errors[name]?.message} />
                </div>
              ))}
            </div>
          </BloodBankFormSection>

          <BloodBankFormSection
            title="Contact & operations"
            description="Shown to staff when coordinating transfers and requests."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label htmlFor="bank-contactNumber" className="mb-2 block text-xs font-medium">
                  Contact number
                </Label>
                <Input id="bank-contactNumber" maxLength={30} {...register("contactNumber")} />
                <FieldError message={errors.contactNumber?.message} />
              </div>
              <div>
                <Label htmlFor="bank-email" className="mb-2 block text-xs font-medium">
                  Email
                </Label>
                <Input
                  id="bank-email"
                  type="email"
                  maxLength={160}
                  {...register("email")}
                  aria-invalid={Boolean(errors.email)}
                />
                <FieldError message={errors.email?.message} />
              </div>
              <div>
                <Label htmlFor="bank-operatingHours" className="mb-2 block text-xs font-medium">
                  Operating hours
                </Label>
                <Input
                  id="bank-operatingHours"
                  maxLength={255}
                  placeholder="e.g. 24x7, or Mon-Sat 8am-8pm"
                  {...register("operatingHours")}
                />
                <FieldError message={errors.operatingHours?.message} />
              </div>
              <div>
                <Label htmlFor="bank-responsibleOfficer" className="mb-2 block text-xs font-medium">
                  Responsible officer
                </Label>
                <Input
                  id="bank-responsibleOfficer"
                  maxLength={160}
                  {...register("responsibleOfficer")}
                />
                <FieldError message={errors.responsibleOfficer?.message} />
              </div>
            </div>
          </BloodBankFormSection>

          <div className="flex justify-end gap-2 border-t border-gray-200 px-4 py-3 dark:border-zinc-800 md:px-6">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => navigateTo(BANKS_TAB_PATH)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {isEdit ? "Save Changes" : "Create Blood Bank"}
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}
