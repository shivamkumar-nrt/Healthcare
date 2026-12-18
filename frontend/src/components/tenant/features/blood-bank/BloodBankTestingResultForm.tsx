"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { bloodBankTestingService } from "@/services/blood-bank-testing.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { humanizeStatus } from "./blood-bank.helpers";
import {
  RECORDABLE_RESULT_STATUSES,
  testResultFormSchema,
  type TestResultFormValues,
} from "./testing.validation";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";

interface Props {
  unitId: string;
  presetTestType?: string;
  onRecorded: () => void;
}

const EMPTY: TestResultFormValues = {
  testType: "",
  result: "",
  resultStatus: "ACCEPTABLE",
  remarks: "",
  labReference: "",
};

export function BloodBankTestingResultForm({ unitId, presetTestType, onRecorded }: Props) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<TestResultFormValues>({
    resolver: zodResolver(testResultFormSchema),
    defaultValues: EMPTY,
  });

  useEffect(() => {
    if (presetTestType) setValue("testType", presetTestType);
  }, [presetTestType, setValue]);

  const onSubmit = handleSubmit(
    async (values) => {
      setServerError(null);
      try {
        await bloodBankTestingService.record({
          unitId,
          testType: values.testType,
          result: values.result,
          resultStatus: values.resultStatus,
          ...(values.remarks ? { remarks: values.remarks } : {}),
          ...(values.labReference ? { labReference: values.labReference } : {}),
        });
        toast.success("Test result recorded");
        reset(EMPTY);
        onRecorded();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to record result";
        setServerError(message);
        toast.error(message);
      }
    },
    (formErrors) => {
      const first = (["testType", "result", "resultStatus", "remarks", "labReference"] as const).find(
        (field) => formErrors[field],
      );
      if (first) setFocus(first);
    },
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="tr-testType" className="text-xs">
            Test <RequiredMark />
          </Label>
          <Controller
            control={control}
            name="testType"
            render={({ field }) => (
              <BloodBankMasterSelect
                id="tr-testType"
                type="TEST_TYPE"
                value={field.value}
                onChange={(code) => field.onChange(code)}
                placeholder="Select test"
              />
            )}
          />
          {errors.testType ? <p className="text-xs text-red-600">{errors.testType.message}</p> : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-status" className="text-xs">
            Outcome <RequiredMark />
          </Label>
          <Controller
            control={control}
            name="resultStatus"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="tr-status" className="h-9 text-sm w-full">
                  <SelectValue placeholder="Select outcome" />
                </SelectTrigger>
                <SelectContent>
                  {RECORDABLE_RESULT_STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeStatus(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          {errors.resultStatus ? <p className="text-xs text-red-600">{errors.resultStatus.message}</p> : null}
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="tr-result" className="text-xs">
            Result <RequiredMark />
          </Label>
          <Input
            id="tr-result"
            className="h-9 text-sm"
            maxLength={2000}
            aria-invalid={Boolean(errors.result)}
            {...register("result")}
          />
          {errors.result ? <p className="text-xs text-red-600">{errors.result.message}</p> : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-lab" className="text-xs">
            Lab reference
          </Label>
          <Input
            id="tr-lab"
            className="h-9 text-sm"
            maxLength={80}
            aria-invalid={Boolean(errors.labReference)}
            {...register("labReference")}
          />
          {errors.labReference ? <p className="text-xs text-red-600">{errors.labReference.message}</p> : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-remarks" className="text-xs">
            Remarks
          </Label>
          <Textarea
            id="tr-remarks"
            rows={2}
            maxLength={2000}
            aria-invalid={Boolean(errors.remarks)}
            {...register("remarks")}
          />
          {errors.remarks ? <p className="text-xs text-red-600">{errors.remarks.message}</p> : null}
        </div>
      </div>
      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
        A reactive or rejected result rejects the unit immediately.
      </p>
      {serverError ? <BloodBankErrorBanner message={serverError} /> : null}
      <Button type="submit" size="sm" disabled={isSubmitting} className="gap-1.5">
        {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        Record result
      </Button>
    </form>
  );
}
